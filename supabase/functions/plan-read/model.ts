// Price my plans: native Gemini generateContent calls that must answer in JSON.
// Never logs image data, prompts or keys.

const API = "https://generativelanguage.googleapis.com/v1beta/models";

export type Part = { text: string } | { inline_data: { mime_type: string; data: string } };

export interface JsonCall {
  /** Models to try in order (the first that answers wins). */
  models: string[];
  system: string;
  schema: unknown;
  parts: Part[];
  mediaResolution?: "low" | "medium" | "high";
  thinking?: "low" | "high";
  maxOutputTokens?: number;
  /** Total time budget for the call, all models included. */
  timeoutMs: number;
  /** If the current model is still working after this long, start the next model alongside and take the first good answer. */
  hedgeAfterMs?: number;
  /**
   * Most model calls this request may make, retries, hand-overs and hedges included (default 2:
   * the first try plus one more). Calls Google refuses before doing any work (400 unsupported
   * option, 403, 404 unknown model) do not count.
   */
  maxCalls?: number;
  /**
   * What a 429 means. "stop" (default, the paid plan): we ask too much, nothing new starts.
   * "next" (the free plan): every model has its own small share a day, so the next model is asked
   * at once. Google did no work, so it is not one of maxCalls.
   */
  onQuota?: "stop" | "next";
}

export interface Usage {
  prompt: number;
  output: number;
  thoughts: number;
  total: number;
}

export interface JsonResult {
  json: unknown;
  model: string;
  usage: Usage;
  ms: number;
}

/**
 * What went wrong, for the screens (sent as `code` next to `error`):
 * off = the owner's switch for AI reading is off: ask for typed sizes and still take the plans;
 * busy = the model quota is used up or the reader is overloaded (or our daily cap is reached):
 *        ask for typed sizes and still take the plans;
 * limit = this visitor asked too often this hour; too-big = request too large;
 * invalid = the request itself is wrong; timeout = took too long; failed = anything else.
 */
export type ErrorCode = "off" | "busy" | "limit" | "too-big" | "invalid" | "timeout" | "failed";

function codeFor(status: number): ErrorCode {
  if (status === 429) return "limit";
  if (status === 413) return "too-big";
  if (status === 400 || status === 405) return "invalid";
  if (status === 504) return "timeout";
  return "failed";
}

/** An error whose message is safe to show to customers. */
export class FriendlyError extends Error {
  status: number;
  code: ErrorCode;
  /** What the model API said last (no keys, no images), for eval runs only. */
  detail?: string;
  constructor(message: string, status = 502, detail?: string, code?: ErrorCode) {
    super(message);
    this.status = status;
    this.detail = detail;
    this.code = code || codeFor(status);
  }
}

/** Customer words when the model can not take more work right now. */
export const BUSY_MESSAGE = "Our plan reader is busy right now. Please type your sizes and send your plans with them. We will read the plans for you.";

function key(): string {
  // Read through globalThis so the browser tests can load this file too.
  const k = (globalThis as unknown as { Deno?: { env: { get(name: string): string | undefined } } }).Deno?.env.get("GEMINI_API_KEY");
  if (!k) throw new FriendlyError("Plan reading is not set up right now. Please try again later.", 503);
  return k;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Pulls the JSON object out of the model's text (tolerates code fences and stray text). */
export function parseJsonText(text: string): unknown {
  const t = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  try {
    return JSON.parse(t);
  } catch {
    const a = t.indexOf("{");
    const b = t.lastIndexOf("}");
    if (a >= 0 && b > a) return JSON.parse(t.slice(a, b + 1));
    throw new Error("no json");
  }
}

interface Attempt {
  model: string;
  media: boolean;
  thinking: boolean;
}

async function once(call: JsonCall, a: Attempt, timeoutMs: number, stop: AbortSignal): Promise<{ status: number; body: Record<string, unknown> | undefined; text: string }> {
  const generationConfig: Record<string, unknown> = {
    responseMimeType: "application/json",
    responseSchema: call.schema,
    maxOutputTokens: call.maxOutputTokens ?? 32768,
  };
  if (a.media && call.mediaResolution) generationConfig.mediaResolution = `MEDIA_RESOLUTION_${call.mediaResolution.toUpperCase()}`;
  if (a.thinking && call.thinking) generationConfig.thinkingConfig = { thinkingLevel: call.thinking };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), Math.max(1000, timeoutMs));
  const onStop = () => ctrl.abort();
  stop.addEventListener("abort", onStop);
  try {
    const res = await fetch(`${API}/${encodeURIComponent(a.model)}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key() },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: call.system }] },
        contents: [{ role: "user", parts: call.parts }],
        generationConfig,
      }),
      signal: ctrl.signal,
    });
    const text = await res.text();
    let body: Record<string, unknown> | undefined;
    try {
      body = JSON.parse(text);
    } catch {
      body = undefined;
    }
    return { status: res.status, body, text: res.ok ? "" : text.slice(0, 1200) };
  } catch (e) {
    const aborted = (e as Error)?.name === "AbortError";
    return { status: aborted ? 504 : 599, body: undefined, text: aborted ? "timeout" : "network" };
  } finally {
    clearTimeout(timer);
    stop.removeEventListener("abort", onStop);
  }
}

interface Failure {
  status: number;
  detail: string;
}

/** Shared by every model a request tries: how many calls are left, and whether Google said the quota is used up. */
interface Budget {
  left: number;
  quota: boolean;
}

/** Google refused before doing any work: no tokens, does not count against the call budget. */
const FREE = new Set([400, 403, 404]);

/**
 * One model. Retries only when it is the last model to try and the budget allows (a failed model
 * otherwise hands over to the next one). A 429 (quota or rate) stops everything at once, or with
 * onQuota "next" only this model.
 */
async function runModel(call: JsonCall, model: string, last: () => boolean, started: number, deadline: number, stop: AbortSignal, budget: Budget): Promise<JsonResult | Failure> {
  const attempt: Attempt = { model, media: true, thinking: true };
  let fail: Failure = { status: 0, detail: "" };
  let retried = false;
  for (let tries = 0; tries < 4; tries++) {
    const left = deadline - Date.now();
    if (left < 3000 || stop.aborted || budget.quota || budget.left <= 0) break;
    budget.left--;
    const r = await once(call, attempt, left, stop);
    if (FREE.has(r.status)) budget.left++;
    if (stop.aborted) break;
    if (r.status !== 200) fail = { status: r.status, detail: `${model} ${r.status}: ${r.text.replace(/\s+/g, " ").slice(0, 900)}` };
    if (r.status === 200 && r.body) {
      const cand = (r.body.candidates as Array<Record<string, unknown>> | undefined)?.[0];
      const parts = ((cand?.content as Record<string, unknown> | undefined)?.parts as Array<Record<string, unknown>> | undefined) || [];
      const text = parts
        .filter((p) => typeof p.text === "string" && !p.thought)
        .map((p) => p.text as string)
        .join("");
      const um = (r.body.usageMetadata || {}) as Record<string, number>;
      const usage: Usage = {
        prompt: um.promptTokenCount || 0,
        output: um.candidatesTokenCount || 0,
        thoughts: um.thoughtsTokenCount || 0,
        total: um.totalTokenCount || 0,
      };
      try {
        return { json: parseJsonText(text), model, usage, ms: Date.now() - started };
      } catch {
        const finish = String(cand?.finishReason || "?");
        console.warn(`plan-read: ${model} returned no usable JSON (finish ${finish})`);
        fail = { status: 502, detail: `${model}: no usable JSON (finish ${finish})` };
        if (!retried && last() && budget.left > 0) {
          retried = true;
          continue;
        }
        break;
      }
    }
    const low = r.text.toLowerCase();
    if (r.status === 400 && attempt.media && low.includes("media")) {
      attempt.media = false;
      continue;
    }
    if (r.status === 400 && attempt.thinking && low.includes("think")) {
      attempt.thinking = false;
      continue;
    }
    console.warn(`plan-read: ${model} answered ${r.status}`);
    if (r.status === 429 && call.onQuota === "next") {
      budget.left++;
      break;
    }
    if (r.status === 429) {
      // Quota or rate limit: more calls (here or on another model) would only spend more of it.
      budget.quota = true;
      break;
    }
    if (r.status === 404 || r.status === 400 || r.status === 403 || r.status === 504) break; // missing, refused or out of time: next model
    if ((r.status >= 500 || r.status === 599) && !retried && last() && budget.left > 0) {
      retried = true;
      await sleep(1500);
      continue;
    }
    break;
  }
  return fail;
}

/** The customer-safe error for a request where no model answered. */
export function failureError(fails: Failure[], quota: boolean): FriendlyError {
  const last = fails[fails.length - 1] || { status: 0, detail: "" };
  const detail = fails.map((f) => f.detail).join(" | ").slice(0, 1500);
  const overloaded = fails.length > 0 && fails.some((f) => f.status === 503) && fails.every((f) => f.status === 503 || f.status === 429 || f.status === 404);
  if (quota || fails.some((f) => f.status === 429) || overloaded) return new FriendlyError(BUSY_MESSAGE, 503, detail, "busy");
  if (last.status === 504) return new FriendlyError("Reading took too long. Please try again with fewer pages.", 504, detail, "timeout");
  return new FriendlyError("We could not read these plans right now. Please try again in a minute.", 502, detail, "failed");
}

/**
 * Asks the models in order until one returns valid JSON, within a small call budget
 * (maxCalls, default 2). With hedgeAfterMs, a slow model gets company: the next model starts
 * alongside and the first good answer wins (the other call is cancelled). After a 429 nothing
 * new starts, unless onQuota is "next". Throws FriendlyError (code "busy" for quota) when no model answers.
 */
export function generateJson(call: JsonCall): Promise<JsonResult> {
  const started = Date.now();
  const deadline = started + call.timeoutMs;
  const stop = new AbortController();
  const budget: Budget = { left: Math.max(1, Math.floor(call.maxCalls ?? 2)), quota: false };
  const fails: Failure[] = [];
  let next = 0;
  let active = 0;
  let done = false;
  let hedge: ReturnType<typeof setTimeout> | undefined;
  const canStart = () => !done && !budget.quota && budget.left > 0 && next < call.models.length && deadline - Date.now() > 3000;
  return new Promise<JsonResult>((resolve, reject) => {
    const finish = () => {
      if (done || active > 0) return;
      done = true;
      clearTimeout(hedge);
      reject(failureError(fails, budget.quota));
    };
    const launch = () => {
      if (!canStart()) return false;
      const model = call.models[next++];
      active++;
      runModel(call, model, () => next >= call.models.length, started, deadline, stop.signal, budget).then((r) => {
        active--;
        if (done) return;
        if ("json" in r) {
          done = true;
          clearTimeout(hedge);
          stop.abort();
          resolve(r);
          return;
        }
        fails.push(r);
        if (active > 0) return; // a hedged call is still working: wait for it
        if (!launch()) finish(); // a failed model hands over at once, budget allowing
      });
      clearTimeout(hedge);
      if (call.hedgeAfterMs && next < call.models.length) hedge = setTimeout(launch, call.hedgeAfterMs);
      return true;
    };
    if (!launch()) reject(new FriendlyError("We could not read these plans right now. Please try again in a minute.", 502, "no model to try", "failed"));
  });
}

/** Runs async jobs with a concurrency limit, keeping order. */
export async function pool<T, R>(items: T[], limit: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return out;
}
