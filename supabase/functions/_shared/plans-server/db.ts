// Price my plans (server only): database access with the service role.
// plan_quotes has RLS on and no policies, so only these functions can read it.

import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.57.2";
import { HttpError } from "./http.ts";
import { tokenMatches } from "./tokens.ts";

export const BUCKET = "plan-quotes";

let client: SupabaseClient | null = null;

export function db(): SupabaseClient {
  if (client) return client;
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw new Error("Supabase service role is not configured");
  client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return client;
}

export type QuoteStatus = "draft" | "new" | "sent" | "won" | "lost";
export type Role = "homeowner" | "designer" | "contractor";

export interface QuoteRow {
  id: string;
  created_at: string;
  updated_at: string;
  status: QuoteStatus;
  role: Role;
  customer: Record<string, string | undefined>;
  spec: Record<string, unknown>;
  read: unknown;
  pricing: Record<string, unknown> | null;
  customer_price: Record<string, unknown> | null;
  submitted_price: Record<string, unknown> | null;
  final: Record<string, unknown> | null;
  files: Record<string, unknown>;
  renders: Record<string, unknown>;
  emails: Record<string, Record<string, unknown>>;
  view_token: string | null;
  view_token_hash: string;
  admin_token_hash: string;
  /** Admin links stop working after this (90 days from when the owner email went out). */
  admin_token_expires_at: string | null;
  /** The customer's page link stops working after this (400 days, renewed when a final price goes out). */
  view_expires_at: string | null;
  /** The owner's edits since the customer last got a price: shown on the review page only, promoted by send-final. */
  draft_spec: Record<string, unknown> | null;
  draft_pricing: Record<string, unknown> | null;
  ip: string | null;
  user_agent?: string | null;
  /** One key per person (paywall.ts emailKey): finds a returning customer. */
  email_key?: string | null;
  /** Paying for a second design (paywall.ts Payment). */
  payment?: Record<string, unknown> | null;
  /** Where the design was sent from: the website ("web", the default) or the iPhone app ("app"). */
  channel?: "web" | "app";
}

/** How long an owner review link works. */
export const ADMIN_LINK_DAYS = 90;
/** How long a customer's page link works (from create, and again from each final price sent). */
export const VIEW_LINK_DAYS = 400;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(id: unknown): id is string {
  return typeof id === "string" && UUID_RE.test(id);
}

const NOT_FOUND = "We could not find that design. Please check the link.";

/**
 * Load a quote and check the link token. Same answer for a wrong id and a wrong
 * token; an expired link with the right token says it expired (410, code "expired"):
 * review links after 90 days, customer links after 400.
 */
export async function loadQuote(id: unknown, token: unknown, which: "view" | "admin"): Promise<QuoteRow> {
  if (!isUuid(id)) throw new HttpError(404, NOT_FOUND);
  const { data, error } = await db().from("plan_quotes").select("*").eq("id", id).maybeSingle();
  if (error) throw new Error(`load quote: ${error.message}`);
  const row = data as QuoteRow | null;
  const ok = await tokenMatches(token, row ? (which === "view" ? row.view_token_hash : row.admin_token_hash) : "");
  if (!row || !ok) throw new HttpError(404, NOT_FOUND);
  if (which === "admin") {
    const until = Date.parse(String(row.admin_token_expires_at || ""));
    // The caller proved the token, so it is safe to say the link is simply too old.
    if (!(until > Date.now())) throw new HttpError(410, "This review link has expired. Review links work for 90 days.", { code: "expired" });
  } else {
    const until = Date.parse(String(row.view_expires_at || "")) || Date.parse(row.created_at) + VIEW_LINK_DAYS * 86400 * 1000;
    if (!(until > Date.now())) {
      throw new HttpError(410, "This link has expired. Please write to us at orders@greencabinetsny.com and we will help.", { code: "expired" });
    }
  }
  return row;
}

/**
 * One limit to check before an event: how many events of this kind may exist in
 * the window, counted per IP, per design, per design and detail (a room and view),
 * per detail (a hashed email address) or across everyone (global).
 */
export interface Limit {
  scope: "ip" | "global" | "quote" | "quote-detail" | "detail";
  max: number;
  seconds: number;
  /** Returned instead of the scope when this limit is hit (e.g. "ip-hour" next to "ip-day"). */
  name?: string;
}

/** "Lifetime" of a design for per-design limits (plan_events are kept 30 days). */
export const FOREVER = 10 * 365 * 24 * 3600;

/**
 * Check every limit and, when all pass, record one event (atomic per kind, across
 * function instances). Returns null when allowed, or the name (else the scope) of
 * the first limit hit.
 */
export async function limit(
  kind: string,
  ip: string,
  limits: Limit[],
  quoteId: string | null = null,
  detail: string | null = null,
): Promise<string | null> {
  const { data, error } = await db().rpc("plan_hit", {
    p_kind: kind,
    p_ip: ip,
    p_quote: quoteId,
    p_detail: detail,
    p_limits: limits,
  });
  if (error) throw new Error(`rate limit: ${error.message}`);
  return typeof data === "string" && data ? data : null;
}

/** Shared rate limit across function instances. Returns false when over the limit. */
export async function rateHit(
  ip: string,
  kind: string,
  max: number,
  windowSeconds: number,
  quoteId: string | null = null,
  detail: string | null = null,
): Promise<boolean> {
  const { data, error } = await db().rpc("plan_rate_hit", {
    p_ip: ip,
    p_kind: kind,
    p_max: max,
    p_window_seconds: windowSeconds,
    p_quote: quoteId,
    p_detail: detail,
  });
  if (error) throw new Error(`rate limit: ${error.message}`);
  return data === true;
}

/** Count events of one kind for a quote (optionally one detail). */
export async function countQuoteEvents(quoteId: string, kind: string, detail?: string): Promise<number> {
  let q = db().from("plan_events").select("id", { count: "exact", head: true }).eq("quote_id", quoteId).eq("kind", kind);
  if (detail) q = q.eq("detail", detail);
  const { count, error } = await q;
  if (error) throw new Error(`count events: ${error.message}`);
  return count || 0;
}

/** Merge one key into the renders or emails column (atomic). */
export async function putJson(id: string, col: "renders" | "emails", key: string, value: unknown): Promise<void> {
  const { error } = await db().rpc("plan_quote_put", { p_id: id, p_col: col, p_key: key, p_value: value });
  if (error) throw new Error(`put ${col}: ${error.message}`);
}

/** Claim one email so exactly one caller sends it. */
export async function claimEmail(id: string, key: string, staleSeconds = 120): Promise<boolean> {
  const { data, error } = await db().rpc("plan_quote_claim_email", { p_id: id, p_key: key, p_stale_seconds: staleSeconds });
  if (error) throw new Error(`claim email: ${error.message}`);
  return data === true;
}

export async function updateQuote(id: string, patch: Record<string, unknown>): Promise<QuoteRow> {
  const { data, error } = await db().from("plan_quotes").update(patch).eq("id", id).select("*").single();
  if (error) throw new Error(`update quote: ${error.message}`);
  return data as QuoteRow;
}
