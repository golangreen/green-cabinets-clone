// Price my plans: AI plan reading.
//
// POST { action: "status" } -> { reading: boolean, free?: true }   free: on Google's free plan
// POST { action: "triage", pages: [{ index, image, width, height, text? }] }       up to 80 small pages
//   -> { pages: PlanPage[], failed?: number[] }
// POST { action: "read", pages: [{ index, image, width, height, text? }], context? } up to 8 large pages
//   -> PlanRead
// POST { action: "refine", page: { index, image, width, height, text? }, area }    one close-up crop
//   -> { area: Area }
//
// image is base64 JPEG/PNG/WebP without a data: prefix. Boxes in the answer are
// [ymin, xmin, ymax, xmax] 0..1000 on each page image.
// Long model calls answer as a stream that starts with spaces (keeps the
// connection alive); the JSON follows. Errors after that point come back as
// { error, status, code } in a 200 body, so clients must check for `error`.
// Every error carries `code` (model.ts ErrorCode): "off" (the owner's switch is off), "busy"
// (model quota used up or our daily cap reached: ask for typed sizes, still take the plans),
// "limit" (this visitor, this hour), "too-big", "invalid", "timeout", "failed".
//
// Cost guard rails: each model request makes at most 2 calls (model.ts). A 429 from Google stops at
// once; on the free plan it goes to the next model, which has its own daily share. One connection
// (IP) gets a few requests an hour and a day, and everyone together gets a few units a day (a read,
// a refine, or one triage batch of 20 pages, 40 on the free plan): numbers in
// _shared/plans-server/readLimits.ts (READ_CAPS; reads 8 per connection and 40 for everyone a day,
// triage 15 units a day), counted with plan_hit when the work starts, so failed attempts count
// too. The owner's switch (plan_settings read_mode) and the daily units hold for our own eval
// runs too. Browsers may call this only from our own site (_shared/plans-server/http.ts).

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";
import { BUSY_MESSAGE, FriendlyError, generateJson, pool, type ErrorCode, type Part, type Usage } from "./model.ts";
import { itemToRaw, normArea, normPages, normRead, withCount } from "./normalize.ts";
import { FREE_TRIAGE_BATCH, ipOf, OFF_MESSAGE, readMode, type ReadMode, statusOf, TRIAGE_BATCH, units } from "./limits.ts";
import { corsGate, corsHeadersFor } from "../_shared/plans-server/http.ts";
import { readGate } from "../_shared/plans-server/readLimits.ts";
import { KIND_ITEMS, READ_PROMPT, READ_SCHEMA, REFINE_PROMPT, TRIAGE_PROMPT, TRIAGE_SCHEMA } from "./prompts.ts";
import type { Area, PlanPage, PlanRead } from "../_shared/plans/types.ts";

/** CORS: only our own site (allow-list in _shared/plans-server/http.ts); added to every answer in Deno.serve below. */
const METHODS = "POST, OPTIONS";

const MAX_BODY = 24 * 1024 * 1024;
const MAX_TRIAGE_PAGES = 80;
const MAX_READ_PAGES = 8;

// Measured 2026-11-27 (scripts/plans/eval-read.mjs). The key is on Gemini's Free Tier: Pro models
// have no quota there, gemini-3.8-flash is often overloaded (503, minutes per answer), and each flash
// model allows about 20 requests a day (new day at midnight Pacific time). With billing on, set PLAN_READ_MODEL (comma list) to try Pro.
const READ_MODELS = (Deno.env.get("PLAN_READ_MODEL") || "gemini-3.5-flash,gemini-3.8-flash").split(",").map((s) => s.trim()).filter(Boolean);
const TRIAGE_MODELS = (Deno.env.get("PLAN_TRIAGE_MODEL") || "gemini-3.5-flash,gemini-3.8-flash").split(",").map((s) => s.trim()).filter(Boolean);

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
}

const fail = (message: string, status: number, code: ErrorCode) => json({ error: message, status, code }, status);

// ---------------------------------------------------------------- request checks

async function readBody(req: Request): Promise<string | undefined> {
  const len = Number(req.headers.get("content-length") || 0);
  if (len > MAX_BODY) return undefined;
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY) {
      await reader.cancel().catch(() => {});
      return undefined;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.byteLength;
  }
  return new TextDecoder().decode(all);
}

interface InPage {
  index: number;
  image: string;
  mime: string;
  width: number;
  height: number;
  text?: string;
}

const B64 = /^[A-Za-z0-9+/]+={0,2}$/;

function mimeOf(b64: string): string | undefined {
  if (b64.startsWith("/9j/")) return "image/jpeg";
  if (b64.startsWith("iVBORw0KGgo")) return "image/png";
  if (b64.startsWith("UklGR")) return "image/webp";
  return undefined;
}

/** Validates one page. Returns a string error for the customer, or the page. */
function checkPage(p: unknown): InPage | string {
  if (!p || typeof p !== "object") return "A page is missing.";
  const o = p as Record<string, unknown>;
  const index = o.index;
  if (typeof index !== "number" || !Number.isInteger(index) || index < 0 || index > 999) return "A page number is not valid.";
  let image = typeof o.image === "string" ? o.image : "";
  const comma = image.startsWith("data:") ? image.indexOf(",") : -1;
  if (comma >= 0) image = image.slice(comma + 1);
  image = image.replace(/\s+/g, "");
  if (image.length < 200 || !B64.test(image)) return "A page image could not be read.";
  const mime = mimeOf(image);
  if (!mime) return "Pages must be JPEG, PNG or WebP images.";
  const width = o.width;
  const height = o.height;
  if (typeof width !== "number" || typeof height !== "number" || !(width > 0 && width <= 12000 && height > 0 && height <= 12000)) return "A page size is not valid.";
  const out: InPage = { index, image, mime, width: Math.round(width), height: Math.round(height) };
  if (typeof o.text === "string" && o.text.trim()) out.text = o.text.replace(/[\u0000-\u0008\u000b-\u001f]/g, " ").slice(0, 6000);
  return out;
}

function checkPages(v: unknown, max: number): InPage[] | string {
  if (!Array.isArray(v) || v.length === 0) return "Please add at least one page.";
  if (v.length > max) return `Please send at most ${max} pages at a time.`;
  const out: InPage[] = [];
  const seen = new Set<number>();
  for (const p of v) {
    const r = checkPage(p);
    if (typeof r === "string") return r;
    if (seen.has(r.index)) return "Two pages have the same number.";
    seen.add(r.index);
    out.push(r);
  }
  return out;
}

// ---------------------------------------------------------------- rate limits

/**
 * The owner's switch for AI reading (table plan_settings, key "read_mode", value "on", "free" or
 * "off": limits.ts ReadMode). Missing or unreadable means OFF: plans only go to the AI once the
 * owner has turned it on. "on" is Google's paid plan (billing enabled on the Gemini key, plans are
 * not used to train models). "free" is Google's free plan: few calls a day, and Google may use what
 * is sent, so the page tells people first. Cached for a minute per instance.
 */
let modeCache: { mode: ReadMode; at: number } | null = null;
async function readingMode(): Promise<ReadMode> {
  if (modeCache && Date.now() - modeCache.at < 60_000) return modeCache.mode;
  let mode: ReadMode = "off";
  try {
    const client = db();
    if (client) {
      const { data } = await client.from("plan_settings").select("value").eq("key", "read_mode").maybeSingle();
      mode = readMode((data as { value?: unknown } | null)?.value);
    }
  } catch {
    mode = "off";
  }
  modeCache = { mode, at: Date.now() };
  return mode;
}

let dbClient: ReturnType<typeof createClient> | null | undefined;
function db() {
  if (dbClient === undefined) {
    const url = Deno.env.get("SUPABASE_URL");
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    dbClient = url && service ? createClient(url, service, { auth: { persistSession: false } }) : null;
  }
  return dbClient;
}

async function sha256(s: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Our own evaluation runs (scripts/plans/eval-read.mjs): no per-visitor hourly limit, may pick
 * the model, get token counts back. The owner's switch and the daily units still hold (admit).
 * Only when the PLAN_READ_EVAL_KEY secret is set (32+ characters) and the x-plan-eval header
 * matches it. Unset = no eval runs.
 */
async function isEval(req: Request): Promise<boolean> {
  const secret = Deno.env.get("PLAN_READ_EVAL_KEY") || "";
  if (secret.length < 32) return false;
  const got = req.headers.get("x-plan-eval") || "";
  if (got.length < 32 || got.length > 200) return false;
  return (await sha256(got)) === (await sha256(secret));
}

// ---------------------------------------------------------------- work

interface Options {
  models?: string[];
  triageModels?: string[];
  media?: "low" | "medium" | "high";
  thinking?: "low" | "high";
  text?: boolean;
  /** Google's free plan: as few calls as possible. */
  free?: boolean;
}

/**
 * How one answer may be asked for. Paid: a slow model gets company after `hedgeAfterMs`, a 429
 * stops. Free: no company (it burns a second call), and a used up model hands over to the next.
 */
function effort(opt: Options, hedgeAfterMs: number) {
  return opt.free ? { maxCalls: 2, onQuota: "next" as const } : { maxCalls: 2, hedgeAfterMs };
}

function pageParts(pages: InPage[], withText: boolean, textMax: number): Part[] {
  const parts: Part[] = [];
  for (const p of pages) {
    let label = `Page ${p.index}`;
    if (withText && p.text) label += `\nText found in this page's PDF (partial, unordered): ${p.text.slice(0, textMax)}`;
    parts.push({ text: label });
    parts.push({ inline_data: { mime_type: p.mime, data: p.image } });
  }
  return parts;
}

function addUsage(a: Usage, b: Usage): Usage {
  return { prompt: a.prompt + b.prompt, output: a.output + b.output, thoughts: a.thoughts + b.thoughts, total: a.total + b.total };
}

async function triage(pages: InPage[], opt: Options) {
  const batches: InPage[][] = [];
  // 20 small pages per model call: few calls matter while the key has a small daily quota.
  const size = opt.free ? FREE_TRIAGE_BATCH : TRIAGE_BATCH;
  for (let i = 0; i < pages.length; i += size) batches.push(pages.slice(i, i + size));
  let usage: Usage = { prompt: 0, output: 0, thoughts: 0, total: 0 };
  const failed: number[] = [];
  let model = "";
  let detail = "";
  let busy = false;
  let code = "failed" as ErrorCode;
  const results = await pool(batches, 4, async (batch) => {
    const idx = batch.map((p) => p.index);
    const skip = () => {
      failed.push(...idx);
      return idx.map((i) => ({ index: i, kind: "other", millwork: false }) as PlanPage);
    };
    // The quota is used up: the other batches would only fail the same way.
    if (busy) return skip();
    try {
      const r = await generateJson({
        models: opt.triageModels || TRIAGE_MODELS,
        system: TRIAGE_PROMPT,
        schema: TRIAGE_SCHEMA,
        parts: [...pageParts(batch, opt.text !== false, 1500), { text: `Sort these ${batch.length} pages: ${idx.join(", ")}.` }],
        mediaResolution: opt.media || "medium",
        thinking: opt.thinking || "low",
        maxOutputTokens: 12288,
        timeoutMs: 120_000,
        ...effort(opt, 40_000),
      });
      usage = addUsage(usage, r.usage);
      model = r.model;
      return normPages((r.json as Record<string, unknown>)?.pages, idx);
    } catch (e) {
      const fe = e instanceof FriendlyError ? e : undefined;
      detail = fe?.detail || detail;
      if (fe?.code === "busy") busy = true;
      if (fe) code = fe.code;
      return skip();
    }
  });
  if (failed.length === pages.length) {
    if (busy) throw new FriendlyError(BUSY_MESSAGE, 503, detail, "busy");
    if (code === "timeout") throw new FriendlyError("Looking through these pages took too long. Please try again with fewer pages.", 504, detail, "timeout");
    throw new FriendlyError("We could not look through these pages right now. Please try again in a minute.", 502, detail, "failed");
  }
  const out: { pages: PlanPage[]; failed?: number[]; code?: ErrorCode; usage: Usage; model: string } = { pages: results.flat(), usage, model };
  if (failed.length) {
    out.failed = failed.sort((a, b) => a - b);
    out.code = busy ? "busy" : code;
  }
  return out;
}

async function read(pages: InPage[], context: string, opt: Options): Promise<{ read: PlanRead; usage: Usage; ms: number }> {
  const parts = pageParts(pages, opt.text !== false, 6000);
  if (context) parts.push({ text: `Notes about this plan set (may help, may be wrong): ${context}` });
  parts.push({ text: `List every millwork area on these ${pages.length} page(s) as JSON.` });
  const r = await generateJson({
    models: opt.models || READ_MODELS,
    system: READ_PROMPT,
    schema: READ_SCHEMA,
    parts,
    mediaResolution: opt.media || "high",
    thinking: opt.thinking || "high",
    maxOutputTokens: 32768,
    timeoutMs: 280_000,
    ...effort(opt, 75_000),
  });
  return { read: normRead(r.json, pages.map((p) => p.index), r.model), usage: r.usage, ms: r.ms };
}

async function refine(page: InPage, area: Area, opt: Options): Promise<{ area: Area; usage: Usage }> {
  const spec = area[area.kind] as unknown as Record<string, unknown>;
  const r = await generateJson({
    models: opt.models || READ_MODELS,
    system: REFINE_PROMPT,
    schema: KIND_ITEMS[area.kind].schema,
    parts: [
      ...pageParts([page], opt.text !== false, 4000),
      { text: `The ${area.kind} as read so far (sizes in inches): ${JSON.stringify({ name: area.name, ...spec })}` },
    ],
    mediaResolution: opt.media || "high",
    thinking: opt.thinking || "high",
    maxOutputTokens: 16384,
    timeoutMs: 120_000,
    ...effort(opt, 45_000),
  });
  const raw = itemToRaw(area.kind, { ...(r.json as Record<string, unknown>), sources: [] });
  const fixed = raw && normArea(raw, new Set([page.index]));
  if (!fixed) throw new FriendlyError("We could not read this close-up. Please check the sizes by hand.", 422);
  // Keep the identity, the count and where it was found; take the new sizes, confidence and check.
  const out: Area = { ...area, [area.kind]: fixed[area.kind], confidence: fixed.confidence };
  const check = withCount(fixed.check, area.count ?? 1);
  if (check) out.check = check;
  else delete out.check;
  if (fixed.notes) out.notes = fixed.notes;
  return { area: out, usage: r.usage };
}

/**
 * Streams spaces while the model works, then the JSON. Keeps slow reads from hitting idle
 * timeouts. A watchdog makes sure the stream always ends with JSON, even if a call hangs.
 */
function slow(work: () => Promise<unknown>, evalRun = false, limitMs = 290_000): Response {
  const enc = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(ctrl) {
      ctrl.enqueue(enc.encode(" "));
      const beat = setInterval(() => {
        try {
          ctrl.enqueue(enc.encode(" "));
        } catch {
          clearInterval(beat);
        }
      }, 5000);
      let out: unknown;
      let dog: ReturnType<typeof setTimeout> | undefined;
      const watchdog = new Promise<never>((_, reject) => {
        dog = setTimeout(() => reject(new FriendlyError("Reading took too long. Please try again with fewer pages.", 504, "watchdog")), limitMs);
      });
      try {
        out = await Promise.race([work(), watchdog]);
      } catch (e) {
        const fe = e instanceof FriendlyError ? e : new FriendlyError("Something went wrong reading the plans. Please try again.", 500);
        if (!(e instanceof FriendlyError)) console.error("plan-read: unexpected", (e as Error)?.message?.slice(0, 200));
        out = { error: fe.message, status: fe.status, code: fe.code, ...(evalRun && fe.detail ? { _debug: { detail: fe.detail } } : {}) };
      }
      clearInterval(beat);
      clearTimeout(dog);
      try {
        ctrl.enqueue(enc.encode(JSON.stringify(out)));
        ctrl.close();
      } catch {
        // client went away
      }
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" },
  });
}

const MODEL_RE = /^gemini-[a-z0-9.-]{1,40}$/;

function evalOptions(body: Record<string, unknown>): Options {
  const o: Options = {};
  const models = (v: unknown) =>
    (Array.isArray(v) ? v : typeof v === "string" ? v.split(",") : []).map((m) => String(m).trim()).filter((m) => MODEL_RE.test(m)).slice(0, 4);
  const m = models(body.model);
  if (m.length) o.models = o.triageModels = m;
  const opt = (body.options || {}) as Record<string, unknown>;
  if (["low", "medium", "high"].includes(String(opt.media))) o.media = opt.media as Options["media"];
  if (["low", "high"].includes(String(opt.thinking))) o.thinking = opt.thinking as Options["thinking"];
  if (opt.text === false) o.text = false;
  return o;
}

Deno.serve(async (req) => {
  // A browser on another site gets a 403, a preflight a 204; every answer carries our CORS headers.
  const early = corsGate(req, METHODS);
  if (early) return early;
  const res = await handle(req);
  for (const [k, v] of Object.entries(corsHeadersFor(req, METHODS))) res.headers.set(k, v);
  return res;
});

async function handle(req: Request): Promise<Response> {
  if (req.method !== "POST") return fail("Please use POST.", 405, "invalid");

  const raw = await readBody(req);
  if (raw === undefined) return fail("These pages are too big to send at once. Please send fewer pages or smaller images.", 413, "too-big");
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(raw);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error();
  } catch {
    return fail("We could not understand that request.", 400, "invalid");
  }

  const action = body.action;
  if (action === "status") {
    return new Response(JSON.stringify(statusOf(await readingMode())), {
      status: 200,
      headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=60" },
    });
  }
  if (action !== "triage" && action !== "read" && action !== "refine") return fail("Unknown action.", 400, "invalid");
  const evalRun = await isEval(req);
  // The owner's switch comes first, for eval runs too: no page is looked at while it is off.
  const mode = await readingMode();
  if (mode === "off") return fail(OFF_MESSAGE, 503, "off");
  const free = mode === "free";
  const opt: Options = { ...(evalRun ? evalOptions(body) : {}), free };

  let pages: InPage[];
  let area: Area | undefined;
  if (action === "refine") {
    const p = checkPage(body.page);
    if (typeof p === "string") return fail(p, 400, "invalid");
    pages = [p];
    const a = normArea(body.area, new Set([p.index]));
    if (!a) return fail("The area to check is not valid.", 400, "invalid");
    const given = body.area as Record<string, unknown>;
    area = { ...a, id: typeof given.id === "string" ? given.id.slice(0, 20) : "a1", sources: Array.isArray(given.sources) ? (given.sources as Area["sources"]) : [] };
  } else {
    const r = checkPages(body.pages, action === "triage" ? MAX_TRIAGE_PAGES : MAX_READ_PAGES);
    if (typeof r === "string") return fail(r, 400, "invalid");
    pages = r;
  }
  const context = typeof body.context === "string" ? body.context.replace(/[\u0000-\u001f]/g, " ").slice(0, 2000).trim() : "";

  const refused = await readGate(ipOf(req.headers), action, units(action, pages.length, free), { evalRun });
  if (refused) {
    if (refused.code === "busy") console.warn(`plan-read: daily ${action} cap reached`);
    return fail(refused.code === "busy" ? BUSY_MESSAGE : refused.message, refused.status, refused.code);
  }

  return slow(async () => {
    const t0 = Date.now();
    if (action === "triage") {
      const r = await triage(pages, opt);
      const out: Record<string, unknown> = { pages: r.pages };
      if (r.failed) {
        out.failed = r.failed;
        out.code = r.code;
      }
      if (evalRun) out._debug = { model: r.model, usage: r.usage, ms: Date.now() - t0 };
      return out;
    }
    if (action === "read") {
      const r = await read(pages, context, opt);
      return evalRun ? { ...r.read, _debug: { usage: r.usage, ms: r.ms } } : r.read;
    }
    const r = await refine(pages[0], area!, opt);
    return evalRun ? { area: r.area, _debug: { usage: r.usage, ms: Date.now() - t0 } } : { area: r.area };
  }, evalRun, action === "read" ? 290_000 : action === "triage" ? 170_000 : 150_000);
}
