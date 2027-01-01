import { limitKeyFor } from "../_shared/plans-server/ipkey.ts";
// Price my plans: who is calling, and how much plan reading the site allows.
// Pure TypeScript (no Deno APIs) so the browser tests can check it too.

import { BUSY_MESSAGE } from "./model.ts";

export type Action = "triage" | "read" | "refine";

/**
 * The owner's switch (plan_settings read_mode):
 *   "off"   no plan goes to the AI.
 *   "on"    plans are read on Google's PAID plan.
 *   "free"  plans are read on Google's FREE plan: about 20 requests a day for each model, for the
 *           whole site, and Google may use what is sent. So as few calls as possible (model.ts
 *           onQuota "next", no hedging, 40 small pages in one call).
 */
export type ReadMode = "off" | "on" | "free";

/** The switch as stored. Anything we do not know is off. */
export function readMode(value: unknown): ReadMode {
  return value === "on" || value === "free" ? value : "off";
}

/**
 * The switch as it holds for one caller. Google's free plan may keep what is sent, so it is only
 * for a page that says so before the tap ("told": true in the body). The iPhone app in the store
 * promises that only we see the plans, and old open pages may too: for them reading is off.
 */
export function modeFor(mode: ReadMode, told: unknown): ReadMode {
  return mode === "free" && told !== true ? "off" : mode;
}

/** What the page is told (action "status"). */
export function statusOf(mode: ReadMode): { reading: boolean; free?: true } {
  return mode === "free" ? { reading: true, free: true } : { reading: mode === "on" };
}

/** Pages per triage model call. */
export const TRIAGE_BATCH = 20;
/** On the free plan a call is worth more than a little sharpness: one call looks at all the pages a browser sends at once. */
export const FREE_TRIAGE_BATCH = 40;

/** Requests per visitor (IP) per hour. */
export const HOURLY_PER_IP: Record<Action, number> = { triage: 10, read: 10, refine: 30 };

/**
 * Units per rolling 24 hours across ALL visitors together: a read or a refine is 1, a triage
 * request is 1 per 20-page batch. Each unit can cost up to 2 model calls (model.ts maxCalls).
 * The PLAN_READ_DAILY secret overrides them, e.g. "read=300,triage=100,refine=150".
 */
export const DAILY_GLOBAL: Record<Action, number> = { read: 300, triage: 100, refine: 150 };

/** plan_events.ip for the everyone-together counters. */
export const EVERYONE = "*";

/** The daily caps with an override string ("read=300,triage=100") applied. Bad parts are ignored. */
export function dailyCaps(override = ""): Record<Action, number> {
  const out = { ...DAILY_GLOBAL };
  for (const part of override.split(",")) {
    const [k, v] = part.split("=").map((x) => x.trim());
    const n = Number(v);
    if ((k === "read" || k === "triage" || k === "refine") && v !== "" && Number.isInteger(n) && n >= 0 && n <= 100_000) out[k] = n;
  }
  return out;
}

/** Daily units one request uses. */
export function units(action: Action, pages: number, free = false): number {
  return action === "triage" ? Math.max(1, Math.ceil(pages / (free ? FREE_TRIAGE_BATCH : TRIAGE_BATCH))) : 1;
}

/**
 * The visitor's IP. cf-connecting-ip is set by Cloudflare in front of Supabase and can not be
 * forged through it. Otherwise the LAST x-forwarded-for hop (added by the nearest proxy): the
 * first hop is whatever the client wrote, so it is never used.
 */
export function ipOf(headers: Headers): string {
  const cf = headers.get("cf-connecting-ip")?.trim();
  const hops = (headers.get("x-forwarded-for") || "")
    .split(",")
    .map((h) => h.trim())
    .filter(Boolean);
  return limitKeyFor(cf || hops[hops.length - 1] || "unknown");
}

/** Customer words while the owner's switch (plan_settings read_mode) is off. */
export const OFF_MESSAGE = "We read plans by hand right now. Add your rooms and sizes, and send your plans with them.";

/** What the gate needs from the function: the owner's switch and the shared event counter. */
export interface GateDeps {
  /** True for "on" and for "free" (readMode). */
  readingOn(): Promise<boolean>;
  /** Counts one event and says whether it was under `max` in the window (plan_rate_hit). */
  hit(ip: string, kind: string, max: number, windowSeconds: number): Promise<boolean>;
}

export interface GateAsk {
  ip: string;
  action: Action;
  /** Daily units this request uses (units()). */
  units: number;
  /** Our own evaluation run (x-plan-eval matched PLAN_READ_EVAL_KEY). */
  evalRun: boolean;
  daily: Record<Action, number>;
}

export interface Refusal {
  message: string;
  status: number;
  code: "off" | "limit" | "busy";
}

/**
 * The gate before any model work. In order: the owner's switch, for everyone, eval runs
 * included (plans only go to the AI once the owner turns it on); this visitor's hour (eval runs
 * skip only this one, they come from one machine); then the daily units for everyone, eval runs
 * included, counted when granted so attempts that fail later count too. Returns a refusal, or
 * null to go ahead.
 */
export async function admit(deps: GateDeps, ask: GateAsk): Promise<Refusal | null> {
  if (!(await deps.readingOn())) return { message: OFF_MESSAGE, status: 503, code: "off" };
  if (!ask.evalRun && !(await deps.hit(ask.ip, `plan-read:${ask.action}`, HOURLY_PER_IP[ask.action], 60 * 60))) {
    const what = ask.action === "triage" ? "sent a lot of plans" : "read a lot of plans";
    return { message: `You have ${what} in the last hour. Please try again a little later, or type your sizes and send your plans with them.`, status: 429, code: "limit" };
  }
  for (let i = 0; i < ask.units; i++) {
    if (!(await deps.hit(EVERYONE, `plan-read:day:${ask.action}`, ask.daily[ask.action], 24 * 60 * 60))) {
      return { message: BUSY_MESSAGE, status: 503, code: "busy" };
    }
  }
  return null;
}
