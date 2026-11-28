// Price my plans (server only): data retention, so the Privacy page is true without a cron job.
//
// - Drafts (designs never sent) older than 7 days go, with all their files.
// - Files whose design no longer exists go (orphans older than a day).
// - plan_events (rate-limit records, with IP addresses) older than 30 days go.
// - Designs older than 30 days lose their IP address and browser (plan_quotes.ip, user_agent).
// Sent designs (new, sent, won, lost) are never deleted.
//
// It runs at most once a day: plan-quote starts it in the background after a create or a
// finalize (cleanupIfDue), and the optional daily cron job calls the "cleanup" action.
// The last run is kept in plan_settings ("last_cleanup").

import { db } from "./db.ts";
import { redact } from "./http.ts";
import { removeMany } from "./storage.ts";

export const DRAFT_KEEP_DAYS = 7;
export const EVENT_KEEP_DAYS = 30;
export const IP_KEEP_DAYS = 30;
const EVERY_SECONDS = 24 * 3600;
/** One instance asks the database at most this often whether a run is due. */
const ASK_EVERY_MS = 30 * 60 * 1000;

export interface CleanupResult {
  ok: true;
  drafts: number;
  files: number;
  events: number;
  scrubbed: number;
}

/** Do the cleanup now (the caller decides whether it is due). */
export async function runCleanup(): Promise<CleanupResult> {
  const { data, error } = await db().rpc("plan_cleanup_rows", {
    p_draft_days: DRAFT_KEEP_DAYS,
    p_event_days: EVENT_KEEP_DAYS,
    p_ip_days: IP_KEEP_DAYS,
    p_max: 500,
  });
  if (error) throw new Error(`cleanup rows: ${error.message}`);
  const out = (data || {}) as { drafts?: string[]; events?: number; scrubbed?: number };
  const drafts = Array.isArray(out.drafts) ? out.drafts : [];

  const names = new Set<string>();
  if (drafts.length) {
    const { data: files, error: namesError } = await db().rpc("plan_object_names", { p_ids: drafts });
    if (namesError) throw new Error(`cleanup names: ${namesError.message}`);
    for (const n of (files || []) as string[]) names.add(n);
  }
  const { data: orphans, error: orphanError } = await db().rpc("plan_orphan_objects", { p_limit: 1000 });
  if (orphanError) throw new Error(`cleanup orphans: ${orphanError.message}`);
  for (const n of (orphans || []) as string[]) names.add(n);
  const files = await removeMany(Array.from(names));

  return { ok: true, drafts: drafts.length, files, events: Number(out.events) || 0, scrubbed: Number(out.scrubbed) || 0 };
}

/** Stamp a run now and do it (the cron path: always runs). */
export async function cleanupNow(): Promise<CleanupResult> {
  await claim(0);
  return runCleanup();
}

let askedAt = 0;

/**
 * Run the cleanup when the last one is a day old. Exactly one caller wins the day
 * (plan_cleanup_claim). If the run fails, the claim is moved back so a later request
 * tries again in about an hour.
 */
export async function cleanupIfDue(): Promise<CleanupResult | null> {
  if (Date.now() - askedAt < ASK_EVERY_MS) return null;
  askedAt = Date.now();
  if (!(await claim(EVERY_SECONDS))) return null;
  try {
    return await runCleanup();
  } catch (e) {
    await db()
      .from("plan_settings")
      .update({ updated_at: new Date(Date.now() - (EVERY_SECONDS - 3600) * 1000).toISOString() })
      .eq("key", "last_cleanup");
    throw e;
  }
}

async function claim(everySeconds: number): Promise<boolean> {
  const { data, error } = await db().rpc("plan_cleanup_claim", { p_every_seconds: everySeconds });
  if (error) throw new Error(`cleanup claim: ${error.message}`);
  return data === true;
}

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void } | undefined;

/** Run a task after the answer has gone out (Supabase keeps the function alive for it). Errors are only logged. */
export function inBackground(where: string, task: () => Promise<unknown>): void {
  const p = task().catch((e) => {
    console.error(where, redact(e instanceof Error ? `${e.name}: ${e.message}` : String(e)).slice(0, 300));
  });
  try {
    if (typeof EdgeRuntime !== "undefined" && EdgeRuntime) EdgeRuntime.waitUntil(p);
  } catch {
    // no EdgeRuntime (tests): the promise still runs
  }
}
