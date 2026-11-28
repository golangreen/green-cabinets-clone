// Plan reader cost guard rails: at most 2 model calls per request, nothing more after a 429,
// the visitor IP that can not be forged, the daily caps, and the owner's switch, which our own
// eval runs can not get around either.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BUSY_MESSAGE, FriendlyError, generateJson } from "../../../../supabase/functions/plan-read/model.ts";
import { DAILY_GLOBAL, OFF_MESSAGE, admit, dailyCaps, ipOf, units, type GateAsk } from "../../../../supabase/functions/plan-read/limits.ts";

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
  });

  it("has daily caps for everyone that a secret can change", () => {
    expect(DAILY_GLOBAL).toEqual({ read: 300, triage: 100, refine: 150 });
    expect(dailyCaps("read=50, triage=x,refine=7,other=3,triage=")).toEqual({ read: 50, triage: 100, refine: 7 });
    expect(dailyCaps("")).toEqual(DAILY_GLOBAL);
  });
});

describe("the gate before any model work", () => {
  /** A switch and an event counter like plan_rate_hit: counts each granted hit per kind. */
  function deps(on: boolean, used: Record<string, number> = {}) {
    const counted: Record<string, number> = { ...used };
    const calls: string[] = [];
    return {
      counted,
      calls,
      readingOn: async () => on,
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

