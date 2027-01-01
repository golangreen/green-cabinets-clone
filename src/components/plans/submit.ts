// Price my plans: send the design. Pictures of every room, drawings, the
// marked plan pages and the original plans go up with the design itself.
import type { Area, ProjectSpec } from "@plans/types.ts";
import { handover, needsDeliveryCheck } from "@plans/area.ts";
import { resolveMaterials } from "@plans/catalog.ts";
import { layoutArea } from "@plans/layout.ts";
import type { OwnSizes } from "@/lib/plans/areas";
import { isHandOnly, safeStorage, usePlanFiles, type ContactDraft } from "@/lib/plans/store";
import { TIMING_WORDS } from "@/lib/plans/timing";
import { createQuote, finalizeQuote, render3dName, uploadFile, type CreateResult, type FileKind, type UploadRequest } from "@/lib/plans/api";
import { elevationSvg, markPage, planSvg, svgToPng } from "@/lib/plans/drawings";
import { roomShots } from "./captures";
import { outsideArea } from "./contact";
import { areaTags } from "./describe";
import { SAMPLE_CHECK, sampleLeads, sampleSizes } from "./ownSizes";
import { canvasToBlob, pageBitmap, useReading } from "./reading";

export type SendStage = "views" | "drawings" | "pages" | "upload" | "finish";
export interface SendProgress {
  stage: SendStage;
  /** 0..1 for the whole send. */
  fraction: number;
  /** Plain words: "Sending 4 of 12". */
  detail?: string;
}

interface Item {
  name: string;
  kind: FileKind;
  blob: Blob;
}

export const MAX_UPLOAD_MB = 25;
const MAX_ITEMS = 40;

// The words live in a React-free module the iPhone app's engine shares.
export { TIMING_WORDS };

/** "11222" or "123 Main St, Brooklyn, NY 11222" -> address and zip fields. */
export function splitAddress(text: string): { address?: string; zip?: string } {
  const t = text.trim();
  if (!t) return {};
  if (/^\d{5}(-\d{4})?$/.test(t)) return { zip: t.slice(0, 10) };
  const m = t.match(/\b(\d{5})(?:-\d{4})?\s*$/);
  return { address: t.slice(0, 240), zip: m ? m[1] : undefined };
}

/** Where it goes, as the server keeps it: a ZIP alone outside the city, else the address. */
export function placeFields(c: ContactDraft): { address?: string; zip?: string } {
  return c.place === "away" ? { zip: c.zip.trim() } : splitAddress(c.address);
}

/** Delivery only, outside our four boroughs: the shop checks the distance before any delivery price. */
export const isAway = (spec: ProjectSpec, c: ContactDraft): boolean => c.place === "away" && needsDeliveryCheck(spec, c.zip);

/**
 * The notes the shop reads, first in the lead email and on the review page. What the
 * shop must know comes first, in our words, so the length limit can only ever cut the
 * end of the customer's own note.
 */
export function leadNotes(spec: ProjectSpec, c: ContactDraft, skippedFiles: string[] = []): string {
  const lines: string[] = [];
  const { zip } = placeFields(c);
  if (handover(spec) === "pickup") lines.push("PICK UP: they pick it up, no delivery and no installation. Tell them the day and where to come.");
  else if (isAway(spec, c)) lines.push(`OUTSIDE NEW YORK CITY, ZIP ${zip}: delivery only. Check the distance and tell them the delivery price before they pay anything.`);
  else if (c.place === "away") lines.push(`Delivery only, as they asked. The ZIP ${zip} is in our area.`);
  else if (outsideArea(c.address)) lines.push(`OUTSIDE OUR 4 BOROUGHS: the address is not in Brooklyn, Manhattan, Queens or Staten Island${spec.install === false ? " (delivery only)" : ", and they asked us to install"}. Check if we can.`);
  if (isHandOnly({ spec })) lines.push("They only sent plans. Rooms and sizes: not given. Materials: not chosen.");
  lines.push(...sampleLeads(spec.areas));
  if (!c.role) lines.push("They did not say if they are a homeowner, a designer or a contractor.");
  if (skippedFiles.length) lines.push(`Plan files too big to attach: ${skippedFiles.join(", ")}`);
  const own = c.notes.trim();
  if (!lines.length) return own.slice(0, 2000);
  return [lines.join("\n"), own && `Their note: ${own}`].filter(Boolean).join("\n\n").slice(0, 2000);
}

/**
 * The design as it is sent: a room that still has our sample sizes says so (the shop
 * sees it under "Please check", the customer on their design page).
 */
export function leadSpec(spec: ProjectSpec): ProjectSpec {
  return {
    ...spec,
    areas: spec.areas.map((a) => {
      const { given: _given, ...area } = a as Area & OwnSizes;
      const ours = sampleSizes(a);
      return ours && !area.check ? { ...area, check: `${SAMPLE_CHECK}: ${ours}.`.slice(0, 400) } : area;
    }),
  };
}

async function withRetry<T>(fn: () => Promise<T>, tries = 3): Promise<T> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      // The server said no on purpose (a 4xx with a reason): asking again changes nothing.
      const status = (e as { status?: unknown } | null)?.status;
      if (typeof status === "number" && status >= 400 && status < 500 && status !== 408 && status !== 429) throw e;
      await new Promise((r) => setTimeout(r, 600 * 2 ** i));
    }
  }
  throw last;
}

async function pool<T>(items: T[], n: number, fn: (t: T) => Promise<void>): Promise<void> {
  let i = 0;
  const workers = Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) {
      const t = items[i++];
      await fn(t);
    }
  });
  await Promise.all(workers);
}

function slug(s: string): string {
  return s.replace(/[^A-Za-z0-9_-]+/g, "-").replace(/-{2,}/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "file";
}

async function roomPictures(spec: ProjectSpec, onEach: (i: number) => void): Promise<Item[]> {
  const out: Item[] = [];
  for (const [i, a] of spec.areas.entries()) {
    try {
      const s = await roomShots(a, resolveMaterials(spec, a));
      out.push({ name: render3dName(a.id, "angle"), kind: "render3d", blob: s.angle });
      out.push({ name: render3dName(a.id, "front"), kind: "render3d", blob: s.front });
    } catch {
      /* A device without 3D still sends the design; we make the views ourselves. */
    }
    onEach(i + 1);
  }
  return out;
}

async function drawingPictures(spec: ProjectSpec, onEach: (i: number) => void): Promise<Item[]> {
  const out: Item[] = [];
  for (const [i, a] of spec.areas.entries()) {
    const layout = layoutArea(a);
    const m = resolveMaterials(spec, a);
    try {
      out.push({ name: `${a.id}-plan.png`, kind: "drawing", blob: await svgToPng(planSvg(layout, { theme: "light", width: 1600, area: a }), 1600) });
    } catch {
      /* skip this drawing */
    }
    for (const [r] of layout.runs.entries()) {
      try {
        out.push({ name: `${a.id}-wall-${r + 1}.png`, kind: "drawing", blob: await svgToPng(elevationSvg(layout, r, { theme: "light", materials: m, width: 1600, area: a }), 1600) });
      } catch {
        /* skip this drawing */
      }
    }
    onEach(i + 1);
  }
  return out;
}

async function markedPages(areas: Area[]): Promise<Item[]> {
  const pages = usePlanFiles.getState().pages;
  if (!pages.length) return [];
  const tags = areaTags(areas);
  const byPage = new Map<number, Array<{ tag: string; kind: Area["kind"]; box: [number, number, number, number] }>>();
  for (const a of areas) for (const s of a.sources || []) {
    if (!byPage.has(s.page)) byPage.set(s.page, []);
    byPage.get(s.page)!.push({ tag: tags[a.id], kind: a.kind, box: s.box });
  }
  const out: Item[] = [];
  for (const [index, marks] of byPage) {
    const info = pages.find((p) => p.index === index);
    const bmp = pageBitmap(index, 2400);
    if (!info || !bmp) continue;
    try {
      const canvas = markPage(await bmp, marks, { maxSide: 2400, legend: true });
      out.push({ name: `page-${info.pageNo}-${slug(info.fileName.replace(/\.[a-z0-9]+$/i, ""))}.jpg`, kind: "marked", blob: await canvasToBlob(canvas, "image/jpeg", 0.86) });
    } catch {
      /* skip this page */
    }
  }
  return out;
}

// ------------------------------------------------------------ made ahead of time

interface Prepared {
  views: Item[];
  drawings: Item[];
  marked: Item[];
}

interface Prep {
  key: string;
  job: Promise<Prepared>;
  progress: SendProgress;
  listeners: Set<(p: SendProgress) => void>;
}

let prep: Prep | null = null;

function prepKey(spec: ProjectSpec): string {
  return JSON.stringify([spec.areas, spec.materials, usePlanFiles.getState().pages.length]);
}

/**
 * The pictures, drawings and marked pages for a design. Started when the Send step opens
 * (while the person types), so pressing Send mostly just uploads. Reused while the design
 * stays the same.
 */
export function prepareDesign(spec: ProjectSpec): Promise<Prepared> {
  const key = prepKey(spec);
  if (prep && prep.key === key) return prep.job;
  const listeners = new Set<(x: SendProgress) => void>();
  const p: Prep = { key, progress: { stage: "views", fraction: 0.02 }, listeners, job: Promise.resolve({ views: [], drawings: [], marked: [] }) };
  const emit = (x: SendProgress) => {
    p.progress = x;
    for (const l of listeners) l(x);
  };
  p.job = (async () => {
    const n = Math.max(1, spec.areas.length);
    const views = await roomPictures(spec, (i) => emit({ stage: "views", fraction: 0.02 + (i / n) * 0.28 }));
    emit({ stage: "drawings", fraction: 0.3 });
    const drawings = await drawingPictures(spec, (i) => emit({ stage: "drawings", fraction: 0.3 + (i / n) * 0.12 }));
    emit({ stage: "pages", fraction: 0.42 });
    const marked = await markedPages(spec.areas);
    emit({ stage: "pages", fraction: 0.45 });
    return { views, drawings, marked };
  })();
  p.job.catch(() => {
    if (prep === p) prep = null;
  });
  prep = p;
  return p.job;
}

/** Follow the making-ahead's progress (its current stage right away). Returns a stop function. */
function followPrep(onProgress: (p: SendProgress) => void): () => void {
  const p = prep;
  if (!p) return () => {};
  onProgress(p.progress);
  p.listeners.add(onProgress);
  return () => p.listeners.delete(onProgress);
}

// ------------------------------------------------------------ limits we know about before sending

/** Designs this browser sent, and the server's last "not now" (so a refused send is said at once). */
const SEND_LOG_KEY = "gc-price-my-plans-sends";
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
/** The server takes 6 designs an hour, and 10 a day, from one internet connection. */
export const SENDS_PER_HOUR = 6;
export const SENDS_PER_DAY = 10;
/** How long a "not now" is remembered before the server decides again. */
const REFUSED_FOR_MS: Record<string, number> = { "too-many-tries": 10 * 60 * 1000, "busy-today": 30 * 60 * 1000 };

/** The words for a limit, the same as the server's, with a way to reach us now. */
export const LIMIT_WORDS = {
  hour: "We have received several designs from this internet connection in the last hour. Please try again a little later, or email your plans to orders@greencabinetsny.com. Nothing is lost.",
  day: "We have received a lot of designs from this internet connection today. Please try again tomorrow, or email your plans to orders@greencabinetsny.com. Nothing is lost.",
} as const;

interface SendLog {
  sent: number[];
  refused?: { code: string; at: number; words?: string };
}

function readLog(now: number): SendLog {
  try {
    const raw = safeStorage.getItem(SEND_LOG_KEY);
    const v = (raw ? JSON.parse(String(raw)) : {}) as Partial<SendLog>;
    const sent = Array.isArray(v.sent) ? v.sent.filter((t) => typeof t === "number" && Math.abs(now - t) < DAY_MS) : [];
    const refused = v.refused && typeof v.refused.at === "number" && typeof v.refused.code === "string" ? v.refused : undefined;
    return { sent, refused };
  } catch {
    return { sent: [] };
  }
}

function writeLog(log: SendLog) {
  try {
    safeStorage.setItem(SEND_LOG_KEY, JSON.stringify(log));
  } catch {
    /* not kept: the server still says no */
  }
}

/** A design the server took (it counts toward the hour). A fresh start clears the last "not now". */
export function noteSent(now = Date.now()) {
  writeLog({ sent: [...readLog(now).sent, now].slice(-30) });
}

/** The server said "not now" (its words are kept, so the next try says the same). */
export function noteRefused(code: string, now = Date.now(), words?: string) {
  if (!REFUSED_FOR_MS[code]) return;
  writeLog({ ...readLog(now), refused: { code, at: now, ...(words ? { words: words.slice(0, 400) } : {}) } });
}

/** A limit the server is known to say no to right now (checked before any slow work), or null. */
export function knownLimit(now = Date.now()): { code: "too-many-tries" | "busy-today"; words: string } | null {
  const log = readLog(now);
  const r = log.refused;
  if (r && now - r.at >= 0 && now - r.at < REFUSED_FOR_MS[r.code]) {
    const code = r.code as "too-many-tries" | "busy-today";
    return { code, words: r.words && /orders@greencabinetsny\.com/.test(r.words) ? withNothingLost(r.words) : code === "busy-today" ? LIMIT_WORDS.day : LIMIT_WORDS.hour };
  }
  if (log.sent.filter((t) => now - t < HOUR_MS).length >= SENDS_PER_HOUR) return { code: "too-many-tries", words: LIMIT_WORDS.hour };
  if (log.sent.length >= SENDS_PER_DAY) return { code: "too-many-tries", words: LIMIT_WORDS.day };
  return null;
}

function withNothingLost(t: string): string {
  return /nothing is lost/i.test(t) ? t : `${t.trim()} Nothing is lost.`;
}

/** Shaped like the API client's errors (code + status + safe words), so the screen says it as is. */
export class SendLimitError extends Error {
  code: string;
  status = 429;
  constructor(code: string, words: string = code === "busy-today" ? LIMIT_WORDS.day : LIMIT_WORDS.hour) {
    super(words);
    this.name = "SendLimitError";
    this.code = code;
  }
}

type Job = { u: CreateResult["uploads"][number]; item: Item; type: UploadRequest["type"] };
let pendingSend: { key: string; at: number; created: CreateResult; jobs: Job[]; skippedFiles: string[] } | null = null;

/** The customer's private design page. The key rides in the #fragment, so it never reaches a server log or a Referer header. */
export function customerPageUrl(id: string, viewToken: string): string {
  return `/price-my-plans/p/${encodeURIComponent(id)}#k=${encodeURIComponent(viewToken)}`;
}

/**
 * A second design with payments switched on: it is saved with us but waits until it is paid
 * for. The send step shows the choice ($29 this design, or the monthly plan).
 */
export class PaymentNeededError extends Error {
  constructor(
    public readonly id: string,
    public readonly viewToken: string,
    public readonly design: number,
    public readonly monthly: number,
    public readonly skippedFiles: string[],
  ) {
    super("This design waits for payment.");
    this.name = "PaymentNeededError";
  }
}

export interface SendResult {
  id: string;
  viewToken: string;
  viewUrl: string;
  /** Plan files that were too big to attach (here or at the server's design limit). */
  skippedFiles: string[];
  /** The copy to the customer was held back (this address got several today). */
  receiptLimited: boolean;
  /** Why: "recipient-limit" (this address got several today) or "daily-cap" (a busy day: we write ourselves). */
  receiptReason?: "recipient-limit" | "daily-cap";
}

/** Upload links last 60 minutes: a retry picks up only well inside that. */
const RESUME_MS = 55 * 60 * 1000;

/** Send everything. Throws an Error whose message is safe to show. */
export async function sendDesign(
  spec: ProjectSpec,
  contact: ContactDraft,
  guard: { hp: string; elapsedMs: number },
  onProgress: (p: SendProgress) => void,
  /** Internal: this is the one fresh try after the server refused an old upload link. */
  fresh = false,
): Promise<SendResult> {
  // A limit we already know about: say so now, before any slow work.
  const known = knownLimit();
  if (known) throw new SendLimitError(known.code, known.words);
  onProgress({ stage: "views", fraction: 0.02 });
  const job = prepareDesign(spec);
  const stop = followPrep(onProgress);
  let made: Prepared;
  try {
    made = await job;
  } finally {
    stop();
  }
  const { views, drawings, marked } = made;

  const limit = MAX_UPLOAD_MB * 1024 * 1024;
  const files = usePlanFiles.getState().files;
  const skippedFiles = files.filter((f) => f.size > limit).map((f) => f.name);
  const plans: Item[] = files
    .filter((f) => f.size <= limit)
    .map((f) => ({ name: f.name, kind: "plan" as const, blob: f }));

  // Most useful first, within the server's file limit.
  const items = [...views, ...marked, ...plans, ...drawings].filter((i) => i.blob.size > 0).slice(0, MAX_ITEMS);
  const typeOf = (i: Item): UploadRequest["type"] => {
    const t = i.blob.type;
    if (t === "application/pdf" || t === "image/png" || t === "image/jpeg" || t === "image/webp") return t;
    if (/\.pdf$/i.test(i.name)) return "application/pdf";
    if (/\.jpe?g$/i.test(i.name)) return "image/jpeg";
    return "image/png";
  };

  const notes = leadNotes(spec, contact, skippedFiles);

  let read = useReading.getState().lastRead || undefined;
  if (read && JSON.stringify(read).length > 380_000) read = undefined;

  // A retry after a dropped connection picks up where it stopped (same design, same contact).
  const key = JSON.stringify([spec, contact]);
  let resume = pendingSend && pendingSend.key === key && Date.now() - pendingSend.at < RESUME_MS && !fresh ? pendingSend : null;
  if (!resume) {
    onProgress({ stage: "upload", fraction: 0.46, detail: isHandOnly({ spec }) ? "Saving your plans" : "Saving your design" });
    let created: CreateResult;
    try {
      created = await createQuote({
        customer: {
          name: contact.name.trim(),
          email: contact.email.trim(),
          phone: contact.phone.trim() || undefined,
          ...placeFields(contact),
          timing: contact.timing ? TIMING_WORDS[contact.timing] : undefined,
          notes: notes || undefined,
        },
        // The server needs one: the notes say when they did not.
        role: contact.role || "homeowner",
        spec: leadSpec(spec),
        read: read || null,
        guard,
        files: items.map((i) => ({ name: i.name, type: typeOf(i), size: i.blob.size, kind: i.kind })),
      });
    } catch (e) {
      // "Not now" from the server is remembered, so the next try says so at once.
      const x = e as { code?: unknown; message?: unknown } | null;
      if (typeof x?.code === "string") noteRefused(x.code, Date.now(), typeof x.message === "string" ? x.message : undefined);
      throw e;
    }
    noteSent();
    // The server returns one signed upload per planned file, in order.
    const jobs: Job[] = created.uploads.map((u, i) => ({ u, item: items[i], type: typeOf(items[i]) })).filter((j) => j.item);
    // Files past the design's size limit are refused by the server: say which plans did not go.
    const refusedPlans = (created.skipped || []).filter((n) => plans.some((p) => p.name === n));
    resume = pendingSend = { key, at: Date.now(), created, jobs, skippedFiles: [...skippedFiles, ...refusedPlans] };
  }
  const { created, jobs } = resume;

  let done = 0;
  const report = () =>
    onProgress({ stage: "upload", fraction: 0.48 + (done / Math.max(1, jobs.length)) * 0.44, detail: jobs.length ? `Sending ${Math.min(done + 1, jobs.length)} of ${jobs.length}` : undefined });
  report();
  const failed: Job[] = [];
  let refused = false;
  await pool(jobs, 4, async (job) => {
    try {
      // uploadFile retries network errors itself.
      await uploadFile(job.u.signedUrl, job.item.blob, job.type);
    } catch (e) {
      failed.push(job);
      if ((e as { code?: string })?.code === "upload-refused") refused = true;
    }
    done++;
    report();
  });

  onProgress({ stage: "finish", fraction: 0.95 });
  // Plans and views matter most; if a drawing alone failed we still finish.
  const mustHave = failed.filter((j) => j.item.kind !== "drawing");
  if (mustHave.length) {
    if (refused) {
      // An old or used upload link: start over once with a fresh send.
      pendingSend = null;
      if (!fresh) return sendDesign(spec, contact, guard, onProgress, true);
      throw new Error("Some files could not be added to your design. Please press Try again to send it fresh. Nothing is lost.");
    }
    resume.jobs = failed;
    throw new Error("Some files did not finish sending. Please check your connection and try again. Nothing is lost.");
  }
  let fin: Awaited<ReturnType<typeof finalizeQuote>>;
  try {
    fin = await withRetry(() => finalizeQuote(created.id, created.viewToken, { skipMissing: failed.length > 0 }), 2);
  } catch (e) {
    // "Your plans did not reach us": the next try starts a fresh send with the plans.
    if ((e as { code?: unknown } | null)?.code === "no-plans") pendingSend = null;
    throw e;
  }
  pendingSend = null;
  onProgress({ stage: "finish", fraction: 1 });
  if (fin.ok === false) throw new PaymentNeededError(created.id, created.viewToken, fin.payment.design, fin.payment.monthly, resume.skippedFiles);
  return {
    id: created.id,
    viewToken: created.viewToken,
    viewUrl: customerPageUrl(created.id, created.viewToken),
    skippedFiles: resume.skippedFiles,
    receiptLimited: Boolean(fin?.receiptLimited),
    receiptReason: fin?.receiptReason,
  };
}
