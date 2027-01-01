// Price my plans: reads the customer's plan pages with the plan-read function.
//
// Up to 8 pages are read in one go. Bigger sets are first sorted page by page
// ("triage", small images) and then the most useful pages are read: cabinet
// plans, interior elevations, millwork details and schedules.
// Progress messages are honest: they say what is really happening, and the
// result says which pages were left out or could not be read (PlanRead
// skippedPages, failedPages, partial, source with `skipped`), and whether the
// plans are for a home or a business (projectType).
//
// Runtime imports stay relative (no "@/" alias) so the eval harness
// (scripts/plans/eval-read.mjs) can run this exact file under Node.

import type { Area, PlanPage, PlanRead, ProjectSpec } from "@plans/types.ts";
import type { PlanPageImage, PlanPart } from "./pdf";
import { areaLength, finalizeAreas, mergeAreas, normPages, normRead, projectTypeOf } from "../../../supabase/functions/plan-read/normalize.ts";

export const MAX_READ_PAGES = 8;
export const TRIAGE_BATCH = 40;
export const TRIAGE_LONG_SIDE = 768;
export const READ_LONG_SIDE = 2200;
/**
 * A read of up to this many pages also gets close-ups of each big sheet: the four quarters, a
 * little over half the page each way, at twice the sharpness. Small print and the order of the
 * pieces are readable then, and it is still one request.
 */
export const CLOSE_UP_PAGES = 3;
export const QUARTERS: PlanPart[] = [
  [0, 0, 550, 550],
  [0, 450, 550, 1000],
  [450, 0, 1000, 550],
  [450, 450, 1000, 1000],
];
/** No more close-ups once the pictures of a request are this long (base64): the request must stay under the function's limit. */
const MAX_PICTURES = 15_000_000;

export type ReadStage = "triage" | "reading" | "done";
export interface ReadProgress {
  stage: ReadStage;
  message: string;
  /** 0..1 for the whole job. */
  fraction: number;
}

export interface ReadPlansOptions {
  /** Function URL. Default: `${VITE_SUPABASE_URL}/functions/v1/plan-read`. */
  endpoint?: string;
  /** Publishable (anon) key sent as apikey and bearer. Default: VITE_SUPABASE_PUBLISHABLE_KEY. */
  apiKey?: string;
  /** Extra headers (the eval harness uses this). */
  headers?: Record<string, string>;
  /** Extra body fields (the eval harness uses this to pick models). */
  extra?: Record<string, unknown>;
  /** At most this many read calls for a big set (default 3). */
  maxReads?: number;
  signal?: AbortSignal;
  fetch?: typeof fetch;
}

/**
 * Why a read failed. From the function: "busy" (the reader's quota is used up or our daily cap is
 * reached: ask the customer to type sizes and still send the plans), "limit" (this visitor read a
 * lot this hour), "too-big", "invalid", "timeout", "failed". From the browser: "offline" (could not
 * reach the function), "stopped" (cancelled), "empty" (no pages).
 */
export type PlanReadErrorCode = "busy" | "off" | "limit" | "too-big" | "invalid" | "timeout" | "failed" | "offline" | "stopped" | "empty";

const CODES: PlanReadErrorCode[] = ["busy", "off", "limit", "too-big", "invalid", "timeout", "failed"];

/** An error with a message that can be shown to the customer as is. */
export class PlanReadError extends Error {
  status: number;
  code: PlanReadErrorCode;
  /** True when the function itself answered with this error (it already retried; we do not). */
  fromServer: boolean;
  /** Set by readPlans: ready for ProjectSpec.source ({ pages, files, read: "failed" }). */
  source?: NonNullable<ProjectSpec["source"]>;
  constructor(message: string, status = 0, code?: PlanReadErrorCode, fromServer = false) {
    super(message);
    this.name = "PlanReadError";
    this.status = status;
    this.code = code || codeFor(status);
    this.fromServer = fromServer;
  }
}

function codeFor(status: number): PlanReadErrorCode {
  if (status === 0) return "offline";
  if (status === 413) return "too-big";
  if (status === 429) return "limit";
  if (status === 400) return "invalid";
  if (status === 504 || status === 524) return "timeout";
  return "failed";
}

function env(name: string): string | undefined {
  try {
    return (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.[name];
  } catch {
    return undefined;
  }
}

// ---------------------------------------------------------------- calling the function

export const BUSY_WORDS = "Our plan reader is busy right now. Please type your sizes and send your plans with them. We will read the plans for you.";

function friendlyStatus(status: number): string {
  if (status === 413) return "These pages are too big to send at once. Please send fewer pages.";
  if (status === 429) return "You have read a lot of plans in the last hour. Please try again a little later, or type your sizes and send your plans with them.";
  if (status === 504 || status === 524) return "Reading took too long. Please try again with fewer pages.";
  return "We could not read your plans right now. Please try again in a minute.";
}

async function callOnce(body: Record<string, unknown>, opts: ReadPlansOptions, timeoutMs: number): Promise<Record<string, unknown>> {
  const url = opts.endpoint || `${env("VITE_SUPABASE_URL") || ""}/functions/v1/plan-read`;
  const key = opts.apiKey ?? env("VITE_SUPABASE_PUBLISHABLE_KEY") ?? "";
  const headers: Record<string, string> = { "Content-Type": "application/json", ...(opts.headers || {}) };
  if (key) {
    headers.apikey = key;
    headers.Authorization = `Bearer ${key}`;
  }
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, timeoutMs);
  const onAbort = () => ctrl.abort();
  opts.signal?.addEventListener("abort", onAbort);
  let res: Response;
  let text: string;
  try {
    res = await (opts.fetch || fetch)(url, { method: "POST", headers, body: JSON.stringify({ ...body, ...(opts.extra || {}) }), signal: ctrl.signal });
    text = await res.text();
  } catch {
    if (opts.signal?.aborted) throw new PlanReadError("Stopped.", 0, "stopped");
    if (timedOut) throw new PlanReadError("Reading took too long. Please try again with fewer pages.", 504, "timeout");
    throw new PlanReadError("We could not reach our plan reader. Please check your connection and try again.", 0, "offline");
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener("abort", onAbort);
  }
  let data: Record<string, unknown> | undefined;
  try {
    data = JSON.parse(text);
  } catch {
    data = undefined;
  }
  if (!res.ok || !data || typeof data.error === "string") {
    const status = !res.ok ? res.status : Number(data?.status) || 502;
    const code = CODES.find((c) => c === data?.code);
    const message = code === "busy" ? (typeof data?.error === "string" ? data.error : BUSY_WORDS) : typeof data?.error === "string" ? data.error : friendlyStatus(status);
    throw new PlanReadError(message, status, code, !!code);
  }
  return data;
}

/**
 * One call. Retried once only when the function never answered with its own error: a dropped
 * connection or a gateway error. The function already retries the model (within its call budget),
 * so its own errors (busy, limit, timeout, failed ...) are never repeated from here.
 */
async function call(body: Record<string, unknown>, opts: ReadPlansOptions, timeoutMs: number) {
  try {
    return await callOnce(body, opts, timeoutMs);
  } catch (e) {
    const err = e as PlanReadError;
    const retry = !opts.signal?.aborted && !err.fromServer && (err.code === "offline" || (err.code === "failed" && err.status >= 500));
    if (!retry) throw e;
    await new Promise((r) => setTimeout(r, 1500));
    return callOnce(body, opts, timeoutMs);
  }
}

function asReadError(e: unknown): PlanReadError {
  if (e instanceof PlanReadError) return e;
  return new PlanReadError("We could not read your plans right now. Please try again in a minute.", 0, "failed");
}

// ---------------------------------------------------------------- picking pages

const KIND_RANK: Record<PlanPage["kind"], number> = {
  "cabinet-plan": 5,
  elevation: 4,
  detail: 3,
  schedule: 2,
  "floor-plan": 1,
  cover: 0,
  other: 0,
};

/** The useful pages of a triaged set, best first, split into reads of up to `perRead` pages (kept in page order). */
export function pickPages(pages: PlanPage[], perRead = MAX_READ_PAGES, maxReads = 3): number[][] {
  return planReads(pages, perRead, maxReads).groups;
}

/**
 * pickPages plus the useful pages that did not fit in `maxReads` reads (`skipped`, in page
 * order), so the customer can be told instead of losing them silently.
 */
export function planReads(pages: PlanPage[], perRead = MAX_READ_PAGES, maxReads = 3): { groups: number[][]; skipped: number[] } {
  const scored = pages
    .map((p) => ({ p, s: p.score ?? (p.millwork ? 0.7 : 0.2) }))
    .filter(({ p, s }) => (p.millwork && s >= 0.4) || s >= 0.6)
    .sort((a, b) => b.s - a.s || KIND_RANK[b.p.kind] - KIND_RANK[a.p.kind] || a.p.index - b.p.index);
  let chosen = scored.slice(0, perRead * maxReads).map(({ p }) => p);
  const skipped = scored
    .slice(perRead * maxReads)
    .map(({ p }) => p.index)
    .sort((a, b) => a - b);
  if (!chosen.length) {
    // Nothing clearly millwork: still look at the few best pages so the customer gets an honest answer.
    chosen = [...pages]
      .filter((p) => p.kind !== "cover")
      .sort((a, b) => (b.score ?? 0) - (a.score ?? 0) || KIND_RANK[b.kind] - KIND_RANK[a.kind])
      .filter((p) => (p.score ?? 0) >= 0.3 || p.kind === "floor-plan" || p.kind === "cabinet-plan")
      .slice(0, Math.min(4, perRead));
  }
  if (!chosen.length) return { groups: [], skipped };
  // Keep pages about the same rooms together: group by their first area name, then fill reads.
  const groups = new Map<string, PlanPage[]>();
  for (const p of chosen) {
    const k = (p.areas?.[0] || p.title || "").toLowerCase().replace(/[^a-z]+/g, " ").trim() || `p${p.index}`;
    const g = groups.get(k);
    if (g) g.push(p);
    else groups.set(k, [p]);
  }
  const reads: PlanPage[][] = [];
  for (const g of [...groups.values()].sort((a, b) => b.length - a.length)) {
    for (const p of g) {
      let target = reads.find((r) => r.length < perRead && r.some((q) => g.includes(q)));
      if (!target) target = reads.find((r) => r.length < perRead);
      if (!target) {
        target = [];
        reads.push(target);
      }
      target.push(p);
    }
  }
  return { groups: reads.map((r) => r.map((p) => p.index).sort((a, b) => a - b)), skipped };
}

// ---------------------------------------------------------------- putting reads together

/**
 * Merges one or more reads (and the triage of every page) into one PlanRead with final ids and
 * names. The project is a business when any read says so (one read may only see the bathrooms).
 */
export function combineReads(reads: PlanRead[], triaged?: PlanPage[]): PlanRead {
  const byIndex = new Map<number, PlanPage>();
  for (const p of triaged || []) byIndex.set(p.index, p);
  for (const r of reads)
    for (const p of r.pages) {
      const t = byIndex.get(p.index);
      if (!t) byIndex.set(p.index, p);
      else if (p.kind !== "other" || p.title || p.millwork) {
        // The read saw the page large: trust its kind, keep the triage score and room names.
        byIndex.set(p.index, { ...t, kind: p.kind, millwork: p.millwork || t.millwork, title: p.title || t.title, scale: p.scale || t.scale });
      }
    }
  const pages = [...byIndex.values()].sort((a, b) => a.index - b.index);
  // Reads arrive already normalized; normalize again defensively (cheap, and keeps the browser honest).
  const normed = reads.map((r) => normRead({ ...r, pages: r.pages }, pages.map((p) => p.index), r.model));
  const areas = finalizeAreas(
    mergeAreas(
      normed.map((r) => r.areas),
      pages,
    ),
    pages,
  );
  const notes = [...new Set(reads.flatMap((r) => r.notes || []))].slice(0, 20);
  const model = [...new Set(reads.map((r) => r.model).filter(Boolean))].join(", ");
  const out: PlanRead = { pages, areas, notes, model };
  if (normed.length) out.projectType = projectTypeOf(normed.some((r) => r.projectType === "business") ? "business" : "home", [], areas);
  return out;
}

/** Short words for the next read: what was already found, so names stay the same. */
export function contextFrom(areas: Area[], customer?: string): string {
  const parts: string[] = [];
  if (customer) parts.push(customer);
  if (areas.length) {
    const list = areas.map((a) => `${a.name} (${a.kind}, about ${Math.round(areaLength(a))} in${(a.count ?? 1) > 1 ? `, ${a.count} of them` : ""})`).join("; ");
    parts.push(`Already found on other pages of this set: ${list}. If one of these shows up again, use exactly the same name. Do not repeat items that are not on these pages.`);
  }
  return parts.join("\n").slice(0, 2000);
}

// ---------------------------------------------------------------- main

type CloseUp = { box: PlanPart; image: string; width: number; height: number };
type Img = { index: number; image: string; width: number; height: number; text?: string; closeUps?: CloseUp[] };

async function pageText(p: PlanPageImage, max: number): Promise<string | undefined> {
  const get = (p as PlanPageImage & { getText?: () => Promise<string> }).getText;
  if (!get) return undefined;
  try {
    const t = (await get.call(p)).replace(/\s+/g, " ").trim();
    return t ? t.slice(0, max) : undefined;
  } catch {
    return undefined;
  }
}

async function render(p: PlanPageImage, longSide: number, textMax: number): Promise<Img> {
  const img = await p.getImage(longSide, "image/jpeg");
  const out: Img = { index: p.index, image: img.base64, width: img.width, height: img.height };
  const text = await pageText(p, textMax);
  if (text) out.text = text;
  return out;
}

/** Adds close-ups of the big sheets to the pages of one read. A part that cannot be drawn is left out: the whole page is there. */
async function addCloseUps(imgs: Img[], pages: Map<number, PlanPageImage>): Promise<void> {
  if (imgs.length > CLOSE_UP_PAGES) return;
  let size = imgs.reduce((t, i) => t + i.image.length, 0);
  for (const img of imgs) {
    const page = pages.get(img.index);
    if (!page?.getPart) continue;
    const parts: CloseUp[] = [];
    for (const box of QUARTERS) {
      try {
        const p = await page.getPart(box, READ_LONG_SIDE);
        size += p.base64.length;
        parts.push({ box, image: p.base64, width: p.width, height: p.height });
      } catch {
        // the whole page is enough to read it
      }
      if (size > MAX_PICTURES) return;
    }
    if (parts.length) img.closeUps = parts;
  }
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** After these, more calls would be refused the same way: stop calling and keep what we have. */
const STOP_CODES: PlanReadErrorCode[] = ["busy", "off", "limit"];

/**
 * Reads the plans. Throws PlanReadError with a customer-ready message (and `code`, `source`)
 * when nothing could be read. When only some pages could not be read or did not fit, the result
 * says so: partial, skippedPages, failedPages, failedCode, and source.read = "partial".
 * `pages` come from loadPlanFiles (src/lib/plans/pdf.ts).
 */
export async function readPlans(pages: PlanPageImage[], onProgress?: (p: ReadProgress) => void, opts: ReadPlansOptions = {}): Promise<PlanRead> {
  const say = (stage: ReadStage, message: string, fraction: number) => onProgress?.({ stage, message, fraction: Math.max(0, Math.min(1, fraction)) });
  if (!pages.length) throw new PlanReadError("Please add your plans first.", 0, "empty");
  const byIndex = new Map(pages.map((p) => [p.index, p]));
  const total = pages.length;
  const files = new Set(pages.map((p) => p.fileName)).size;
  const failed = new Set<number>();
  let skipped: number[] = [];
  let lastError: PlanReadError | undefined;
  let stopped = false;
  let triaged: PlanPage[] | undefined;
  let groups: number[][];

  /** A call failed: remember why, give up on these pages, and stop calling when more calls can not work. */
  const lost = (e: unknown, idxs: number[]) => {
    const err = asReadError(e);
    if (err.code === "stopped") throw err;
    lastError = err;
    for (const i of idxs) failed.add(i);
    if (STOP_CODES.includes(err.code)) stopped = true;
  };
  const giveUp = (): never => {
    const err = lastError || new PlanReadError("We could not read your plans right now. Please try again in a minute.", 0, "failed");
    err.source = { pages: total, files, read: "failed" };
    throw err;
  };

  // 1. Big sets: look at every page small, find the useful ones.
  const big = total > MAX_READ_PAGES;
  const readStart = big ? 0.35 : 0;
  if (big) {
    triaged = [];
    for (let at = 0; at < total; at += TRIAGE_BATCH) {
      const batch = pages.slice(at, at + TRIAGE_BATCH);
      const idx = batch.map((p) => p.index);
      const blank = (i: number): PlanPage => ({ index: i, kind: "other", millwork: false });
      if (stopped) {
        for (const i of idx) failed.add(i);
        triaged.push(...idx.map(blank));
        continue;
      }
      const imgs: Img[] = [];
      for (const p of batch) {
        const n = imgs.length + at + 1;
        say("triage", `Looking at page ${n} of ${total}`, (0.3 * (n - 0.5)) / total);
        imgs.push(await render(p, TRIAGE_LONG_SIDE, 1500));
      }
      say("triage", `Finding the cabinet pages (${Math.min(total, at + batch.length)} of ${total} pages)`, (0.3 * (at + batch.length)) / total);
      try {
        const res = await call({ action: "triage", pages: imgs }, opts, 200_000);
        triaged.push(...normPages(res.pages, idx));
        // Pages the function could not sort (one of its model calls failed).
        const bad = (Array.isArray(res.failed) ? res.failed : []).filter((i): i is number => typeof i === "number" && idx.includes(i));
        if (bad.length) {
          const code = CODES.find((c) => c === res.code) || "failed";
          lost(new PlanReadError(code === "busy" ? BUSY_WORDS : "Some pages could not be looked at.", 502, code, true), bad);
        }
      } catch (e) {
        lost(e, idx);
        triaged.push(...idx.map(blank));
      }
    }
    if (failed.size === total) giveUp();
    const plan = planReads(
      triaged.filter((p) => !failed.has(p.index)),
      MAX_READ_PAGES,
      opts.maxReads ?? 3,
    );
    groups = plan.groups;
    skipped = plan.skipped;
    if (!groups.length) {
      say("done", "We did not find cabinets or millwork in these pages", 1);
      return outcome({ pages: triaged, areas: [], notes: [], model: "" });
    }
    const n = groups.flat().length;
    say("triage", `Found ${plural(n, "page", "pages")} with cabinets or millwork`, readStart);
  } else {
    groups = [pages.map((p) => p.index)];
  }

  // 2. Read the chosen pages, one group at a time (later reads know what was found).
  const reads: PlanRead[] = [];
  const allChosen = groups.flat().length;
  let done = 0;
  const span = 1 - readStart;
  for (const [g, idxs] of groups.entries()) {
    if (stopped) {
      for (const i of idxs) failed.add(i);
      continue;
    }
    const imgs: Img[] = [];
    for (const i of idxs) {
      const p = byIndex.get(i);
      if (!p) continue;
      done++;
      say("reading", `Reading page ${done} of ${allChosen}`, readStart + span * 0.15 * (done / allChosen));
      imgs.push(await render(p, READ_LONG_SIDE, 6000));
    }
    if (!imgs.length) continue;
    await addCloseUps(imgs, byIndex);
    const found = reads.length ? combineReads(reads).areas : [];
    const msg = groups.length > 1 ? `Finding cabinets and sizes (part ${g + 1} of ${groups.length})` : `Finding cabinets and sizes on ${plural(imgs.length, "page", "pages")}`;
    // The model works for a minute or two: move the bar gently, never claim to be done.
    const from = readStart + span * (0.15 + 0.8 * (g / groups.length));
    const to = readStart + span * (0.15 + 0.8 * ((g + 1) / groups.length));
    const t0 = Date.now();
    say("reading", msg, from);
    const tick = setInterval(() => {
      const t = (Date.now() - t0) / 1000;
      say("reading", msg, from + (to - from) * (1 - Math.exp(-t / 60)) * 0.95);
    }, 1000);
    try {
      const body: Record<string, unknown> = { action: "read", pages: imgs };
      const context = contextFrom(found);
      if (context) body.context = context;
      const res = await call(body, opts, 330_000);
      reads.push(normRead(res, imgs.map((i) => i.index), typeof res.model === "string" ? res.model : ""));
    } catch (e) {
      // A part failing does not throw away what the other parts find.
      lost(
        e,
        imgs.map((i) => i.index),
      );
    } finally {
      clearInterval(tick);
    }
  }
  if (!reads.length) giveUp();

  // 3. Put it together.
  say("reading", "Checking the sizes", 0.97);
  const result = outcome(combineReads(reads, triaged));
  const missed = (result.failedPages?.length || 0) + (result.skippedPages?.length || 0);
  const found = result.areas.length ? `Found ${plural(result.areas.length, "item", "items")} to price` : "We did not find cabinets or millwork on these pages";
  say("done", missed ? `${found}. ${plural(missed, "page was", "pages were")} not read.` : found, 1);
  return result;

  /** Adds what was left out to a read, ready for the screens. */
  function outcome(read: PlanRead): PlanRead {
    const out: PlanRead = { ...read };
    const f = [...failed].sort((a, b) => a - b);
    if (f.length) {
      out.failedPages = f;
      const code = lastError?.code;
      out.failedCode = code === "busy" || code === "limit" || code === "timeout" ? code : "failed";
    }
    if (skipped.length) out.skippedPages = skipped;
    out.partial = f.length > 0 || skipped.length > 0;
    out.source = { pages: total, files, read: out.partial ? "partial" : "ai" };
    // Pages not read, for pricing: any page we did not see may hold millwork (big sets are priced by hand).
    const notRead = new Set([...f, ...skipped]).size;
    if (notRead) out.source.skipped = notRead;
    return out;
  }
}
