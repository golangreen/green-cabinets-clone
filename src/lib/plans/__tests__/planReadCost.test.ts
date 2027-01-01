// Plan reader cost guard rails: at most 2 model calls per request, nothing more after a 429,
// the visitor IP that can not be forged, the daily caps, and the owner's switch, which our own
// eval runs can not get around either.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BUSY_MESSAGE, FriendlyError, generateJson } from "../../../../supabase/functions/plan-read/model.ts";
import { DAILY_GLOBAL, OFF_MESSAGE, admit, dailyCaps, ipOf, modeFor, readMode, statusOf, units, type GateAsk } from "../../../../supabase/functions/plan-read/limits.ts";

const ok = (text = '{"a":1}') =>
  new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1, totalTokenCount: 2 } }), { status: 200 });
const err = (status: number, message = "x") => new Response(JSON.stringify({ error: { code: status, message } }), { status });

type Reply = Response | ((init: RequestInit) => Promise<Response>);

/** fetch that answers per model, in order, and records which model each call went to. */
function google(replies: Record<string, Reply[]>) {
  const calls: string[] = [];
  const fn = vi.fn(async (url: string, init: RequestInit) => {
    const model = decodeURIComponent(String(url).split("/models/")[1].split(":")[0]);
    calls.push(model);
    const r = replies[model]?.shift();
    if (!r) throw new Error(`no reply for ${model}`);
    return typeof r === "function" ? r(init) : r;
  });
  vi.stubGlobal("fetch", fn);
  return calls;
}

/** A call that never answers until it is cancelled. */
const hang = (init: RequestInit) =>
  new Promise<Response>((_, reject) => init.signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" }))));

const job = (models: string[], extra: Record<string, unknown> = {}) =>
  generateJson({ models, system: "s", schema: {}, parts: [{ text: "p" }], timeoutMs: 20_000, ...extra });

describe("model call budget", () => {
  beforeEach(() => {
    vi.stubGlobal("Deno", { env: { get: (k: string) => (k === "GEMINI_API_KEY" ? "test" : undefined) } });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("stops at the first 429: no retry, no other model, code busy", async () => {
    const calls = google({ a: [err(429, "quota")], b: [ok()] });
    const e = await job(["a", "b"]).catch((x) => x);
    expect(e).toBeInstanceOf(FriendlyError);
    expect(e.code).toBe("busy");
    expect(e.message).toBe(BUSY_MESSAGE);
    expect(calls).toEqual(["a"]);
  });

  it("hands a failed model over to the next one, and stops after two calls", async () => {
    const calls = google({ a: [err(503)], b: [err(503), ok()] });
    const e = await job(["a", "b"]).catch((x) => x);
    expect(calls).toEqual(["a", "b"]);
    expect(e.code).toBe("busy"); // overloaded everywhere
  });

  it("retries the last model once, never twice", async () => {
    const calls = google({ a: [err(500), err(500), ok()] });
    const e = await job(["a"]).catch((x) => x);
    expect(calls).toEqual(["a", "a"]);
    expect(e.code).toBe("failed");
    const calls2 = google({ a: [ok("not json"), ok()] });
    const r = await job(["a"]);
    expect(calls2).toEqual(["a", "a"]);
    expect(r.json).toEqual({ a: 1 });
  });

  it("does not count calls Google refused before doing any work", async () => {
    const calls = google({ a: [err(404)], b: [err(500), ok()] });
    const r = await job(["a", "b"]);
    expect(calls).toEqual(["a", "b", "b"]);
    expect(r.model).toBe("b");
  });

  it("hedges a slow model with the next one, within the budget", async () => {
    const calls = google({ a: [hang], b: [ok()], c: [ok()] });
    const r = await job(["a", "b", "c"], { hedgeAfterMs: 30 });
    expect(r.model).toBe("b");
    expect(calls).toEqual(["a", "b"]);
  });

  it("does not hedge after a 429", async () => {
    const calls = google({ a: [err(429)], b: [ok()] });
    await expect(job(["a", "b"], { hedgeAfterMs: 1 })).rejects.toMatchObject({ code: "busy" });
    await new Promise((r) => setTimeout(r, 20));
    expect(calls).toEqual(["a"]);
  });
});

describe("Google's free plan", () => {
  beforeEach(() => {
    vi.stubGlobal("Deno", { env: { get: (k: string) => (k === "GEMINI_API_KEY" ? "test" : undefined) } });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  const free = { onQuota: "next" };

  it("goes to the next model at once when one is used up, and the refusal is not one of the two calls", async () => {
    const calls = google({ a: [err(429)], b: [err(503)], c: [ok()] });
    const t0 = Date.now();
    const r = await job(["a", "b", "c"], free);
    expect(r.model).toBe("c");
    expect(calls).toEqual(["a", "b", "c"]);
    expect(Date.now() - t0).toBeLessThan(500);
  });

  it("asks each used up model once, then says busy right away", async () => {
    const calls = google({ a: [err(429)], b: [err(429)] });
    const t0 = Date.now();
    const e = await job(["a", "b"], free).catch((x) => x);
    expect(calls).toEqual(["a", "b"]);
    expect(e).toMatchObject({ code: "busy", status: 503, message: BUSY_MESSAGE });
    expect(Date.now() - t0).toBeLessThan(500);
  });

  it("still makes two real calls at most", async () => {
    const calls = google({ a: [err(500)], b: [err(500), ok()], c: [ok()] });
    await job(["a", "b", "c"], free).catch((x) => x);
    expect(calls).toEqual(["a", "b"]);
  });
});

describe("the owner's switch", () => {
  it("lets plans be read for on (paid) and free, and for nothing else", () => {
    expect(readMode("on")).toBe("on");
    expect(readMode("free")).toBe("free");
    for (const v of ["off", "", "ON", "paid", true, 1, null, undefined, { free: true }]) expect(readMode(v)).toBe("off");
  });

  it("tells the page whether plans are read, and when it is the free plan", () => {
    expect(statusOf("on")).toEqual({ reading: true });
    expect(statusOf("free")).toEqual({ reading: true, free: true });
    expect(statusOf("off")).toEqual({ reading: false });
  });

  it("the free plan is only for a page that tells people first: the iPhone app in the store does not, so for it reading is off", () => {
    expect(modeFor("free", true)).toBe("free");
    for (const told of [undefined, false, "true", 1]) expect(modeFor("free", told)).toBe("off");
    expect(modeFor("on", undefined)).toBe("on");
    expect(modeFor("off", true)).toBe("off");
  });
});

describe("limits", () => {
  it("uses cf-connecting-ip, then the last forwarded hop, never the first", () => {
    expect(ipOf(new Headers({ "cf-connecting-ip": "203.0.113.9", "x-forwarded-for": "1.1.1.1, 203.0.113.9" }))).toBe("203.0.113.9");
    expect(ipOf(new Headers({ "x-forwarded-for": "6.6.6.6, 198.51.100.4" }))).toBe("198.51.100.4");
    expect(ipOf(new Headers({ "x-forwarded-for": " 198.51.100.4 " }))).toBe("198.51.100.4");
    expect(ipOf(new Headers({ "x-real-ip": "6.6.6.6" }))).toBe("unknown");
  });

  it("counts a triage request by its 20-page batches", () => {
    expect(units("triage", 1)).toBe(1);
    expect(units("triage", 41)).toBe(3);
    expect(units("triage", 80)).toBe(4);
    expect(units("read", 8)).toBe(1);
    // the free plan looks at 40 small pages in one call
    expect(units("triage", 40, true)).toBe(1);
    expect(units("triage", 41, true)).toBe(2);
    expect(units("read", 8, true)).toBe(1);
  });

  it("has daily caps for everyone that a secret can change", () => {
    expect(DAILY_GLOBAL).toEqual({ read: 300, triage: 100, refine: 150 });
    expect(dailyCaps("read=50, triage=x,refine=7,other=3,triage=")).toEqual({ read: 50, triage: 100, refine: 7 });
    expect(dailyCaps("")).toEqual(DAILY_GLOBAL);
  });
});

describe("the gate before any model work", () => {
  /** A switch and an event counter like plan_rate_hit: counts each granted hit per kind. */
  function deps(on: boolean | string, used: Record<string, number> = {}) {
    const counted: Record<string, number> = { ...used };
    const calls: string[] = [];
    return {
      counted,
      calls,
      readingOn: async () => (typeof on === "string" ? readMode(on) !== "off" : on),
      hit: async (_ip: string, kind: string, max: number) => {
        calls.push(kind);
        if ((counted[kind] || 0) >= max) return false;
        counted[kind] = (counted[kind] || 0) + 1;
        return true;
      },
    };
  }
  const ask = (extra: Partial<GateAsk> = {}): GateAsk => ({ ip: "203.0.113.9", action: "read", units: 1, evalRun: false, daily: { read: 2, triage: 3, refine: 1 }, ...extra });

  it("refuses everyone while the owner's switch is off, eval runs included, and counts nothing", async () => {
    for (const evalRun of [false, true]) {
      const d = deps(false);
      expect(await admit(d, ask({ evalRun }))).toEqual({ message: OFF_MESSAGE, status: 503, code: "off" });
      expect(d.calls).toEqual([]);
    }
  });

  it("lets both plans through, paid and free", async () => {
    expect(await admit(deps("on"), ask())).toBeNull();
    expect(await admit(deps("free"), ask())).toBeNull();
    expect(await admit(deps("off"), ask())).toMatchObject({ code: "off" });
  });

  it("counts an eval run against the daily units and stops it at the cap", async () => {
    const d = deps(true);
    expect(await admit(d, ask({ evalRun: true }))).toBeNull();
    expect(await admit(d, ask({ evalRun: true }))).toBeNull();
    expect(await admit(d, ask({ evalRun: true }))).toEqual({ message: BUSY_MESSAGE, status: 503, code: "busy" });
    // Eval runs skip only the per-visitor hour.
    expect(d.calls.every((k) => k === "plan-read:day:read")).toBe(true);
    expect(d.counted["plan-read:day:read"]).toBe(2);
  });

  it("checks a visitor's hour before the day, so one visitor can not use up everyone's units", async () => {
    const d = deps(true, { "plan-read:read": 10 });
    const r = await admit(d, ask());
    expect(r).toMatchObject({ status: 429, code: "limit" });
    expect(r!.message).toMatch(/read a lot of plans in the last hour/);
    expect(d.counted["plan-read:day:read"]).toBeUndefined();
  });

  it("counts a triage request by its batches and refuses when the day runs out part way", async () => {
    const d = deps(true);
    expect(await admit(d, ask({ action: "triage", units: 2 }))).toBeNull();
    expect(d.counted["plan-read:day:triage"]).toBe(2);
    expect(await admit(d, ask({ action: "triage", units: 2 }))).toMatchObject({ code: "busy" });
  });
});

