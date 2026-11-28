// Price my plans (server only): plan-read's spend caps, counted with plan_hit (checked and
// recorded in one locked call per kind, so function instances cannot overshoot together).
//
// Per connection (IP): requests per hour and per day. For everyone together: units per day
// (a read or a refine is 1 unit, a triage request is 1 per 20-page batch). Every unit can
// cost up to 2 model calls. The PLAN_READ_DAILY secret overrides the daily units for
// everyone, e.g. "read=40,triage=15,refine=100".

import { db, type Limit } from "./db.ts";

export type ReadAction = "triage" | "read" | "refine";

export interface ReadCaps {
  /** Requests per connection per hour. */
  ipHour: number;
  /** Requests per connection per day. */
  ipDay: number;
  /** Units per day for everyone together. */
  allDay: number;
}

export const READ_CAPS: Record<ReadAction, ReadCaps> = {
  triage: { ipHour: 6, ipDay: 8, allDay: 15 },
  read: { ipHour: 8, ipDay: 8, allDay: 40 },
  refine: { ipHour: 30, ipDay: 40, allDay: 100 },
};

const HOUR = 3600;
const DAY = 24 * HOUR;
/** plan_events.ip for the everyone-together counters. */
const EVERYONE = "*";

/** The daily units for everyone with an override string ("read=40,triage=15") applied. Bad parts are ignored. */
export function readCaps(action: ReadAction, override = envOverride()): ReadCaps {
  const caps = { ...READ_CAPS[action] };
  for (const part of override.split(",")) {
    const [k, v] = part.split("=").map((x) => x.trim());
    const n = Number(v);
    if (k === action && v !== "" && Number.isInteger(n) && n >= 0 && n <= 100_000) caps.allDay = n;
  }
  return caps;
}

function envOverride(): string {
  try {
    return Deno.env.get("PLAN_READ_DAILY") || "";
  } catch {
    return "";
  }
}

export interface ReadRefusal {
  /** "limit": this connection used its share; "busy": the daily units for everyone are used up. */
  code: "limit" | "busy";
  status: 429 | 503;
  which: "ip-hour" | "ip-day" | "all-day";
  /** Plain words for the customer (for "busy", plan-read may prefer its own BUSY_MESSAGE). */
  message: string;
}

const WORDS: Record<ReadRefusal["which"], string> = {
  "ip-hour": "We have read a lot of plans from this internet connection in the last hour. Please type your sizes and send your plans with them, or try again a little later.",
  "ip-day": "We have read a lot of plans from this internet connection today. Please type your sizes and send your plans with them, or try again tomorrow.",
  "all-day": "We are reading a lot of plans today. Please type your sizes and send your plans with them, and we will read them for you.",
};

/**
 * The gate before any model work: null to go ahead, or why not. This connection's hour and
 * day first (so one visitor cannot use up everyone's day), then the units for everyone.
 * Units are counted when granted, so attempts that fail later still count. Our own eval runs
 * skip the per-connection caps but not the daily units.
 */
export async function readGate(ip: string, action: ReadAction, units: number, opts: { evalRun?: boolean; caps?: Partial<ReadCaps> } = {}): Promise<ReadRefusal | null> {
  const caps = { ...readCaps(action), ...(opts.caps || {}) };
  const refuse = (which: ReadRefusal["which"]): ReadRefusal => ({
    code: which === "all-day" ? "busy" : "limit",
    status: which === "all-day" ? 503 : 429,
    which,
    message: WORDS[which],
  });

  if (!opts.evalRun) {
    // The day first: when it is used up, "try again tomorrow" is the true answer.
    const hit = await hitOrMemory(`plan-read:${action}`, ip, [
      { scope: "ip", max: caps.ipDay, seconds: DAY, name: "ip-day" },
      { scope: "ip", max: caps.ipHour, seconds: HOUR, name: "ip-hour" },
    ]);
    if (hit) return refuse(hit === "ip-hour" ? "ip-hour" : "ip-day");
  }

  // The first unit also checks there is room for all of them, so a big triage is refused
  // whole instead of using up the last units and then failing.
  const n = Math.max(1, Math.floor(units) || 1);
  for (let i = 0; i < n; i++) {
    const max = i === 0 ? caps.allDay - (n - 1) : caps.allDay;
    const hit = await hitOrMemory(`plan-read:day:${action}`, EVERYONE, [{ scope: "global", max: Math.max(0, max), seconds: DAY, name: "all-day" }]);
    if (hit) {
      if (i === 0) return refuse("all-day");
      break; // a race with another request: the units already granted cover this one
    }
  }
  return null;
}

// ---------------------------------------------------------------- counting

/** plan_hit across instances; this instance's memory if the table cannot be reached, so a database hiccup never opens the gate. */
async function hitOrMemory(kind: string, ip: string, limits: Limit[]): Promise<string | null> {
  try {
    const { data, error } = await db().rpc("plan_hit", { p_kind: kind, p_ip: ip, p_quote: null, p_detail: null, p_limits: limits });
    if (!error) return typeof data === "string" && data ? data : null;
  } catch {
    // fall through
  }
  console.warn("plan-read: rate table unavailable, using memory");
  return memoryHit(kind, ip, limits);
}

const memory = new Map<string, number[]>();

function memoryHit(kind: string, ip: string, limits: Limit[]): string | null {
  const now = Date.now();
  const keyOf = (l: Limit) => (l.scope === "global" ? `${kind}|*` : `${kind}|${ip}`);
  for (const l of limits) {
    const hits = (memory.get(keyOf(l)) || []).filter((t) => now - t < l.seconds * 1000);
    if (hits.length >= l.max) return l.name || l.scope;
  }
  for (const key of new Set(limits.map(keyOf))) {
    const keep = Math.max(...limits.map((l) => l.seconds)) * 1000;
    memory.set(key, [...(memory.get(key) || []).filter((t) => now - t < keep), now]);
  }
  return null;
}
