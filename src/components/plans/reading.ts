// Price my plans: open the files, read the plans, keep page pictures in memory.
import { create } from "zustand";
import type { AreaKind, PlanRead } from "@plans/types.ts";
import { planPageTotal, usePlanFiles, usePlanFlow, type PlanPageImage } from "@/lib/plans/store";
import { loadFiles as loadStoredFiles } from "@/lib/plans/fileStore";

export interface ReadingState {
  status: "idle" | "opening" | "reading" | "error";
  message: string;
  /** 0..1, real progress reported by the reader. */
  fraction: number;
  /** Kind words for the person when something went wrong. */
  error: string | null;
  /** The reader is busy right now (it says so at once): a different heading. */
  busy: boolean;
  /** When this read started (ms), for "taking a while" offers. */
  startedAt: number;
  /** The person is typing sizes while we keep reading. */
  background: boolean;
  /** A read that finished after the person typed rooms: waits for their choice. */
  pendingRead: PlanRead | null;
  /** Reading in the background stopped with this message (typed rooms are fine). */
  backgroundError: string | null;
  /** The raw plan read (memory only), sent with the design for the owner. */
  lastRead: PlanRead | null;
  /** The room to open in the size editor (after "Type your sizes" or "Add something we missed"). */
  editAreaId: string | null;
  setEditArea: (id: string | null) => void;
  /**
   * Is AI plan reading switched on (the owner turns it on with billing)? When off, people add
   * their plans and type their rooms; the plans still come with the request.
   */
  readerOn: boolean;
  /** The reader answered (or could not be asked): readerOn is known, not the default. */
  readerKnown: boolean;
  /**
   * The reader runs on Google's free plan: Google may keep the plans and people there may see them.
   * The reader says so itself; no clear answer counts as free (never promise privacy we are not sure of).
   */
  free: boolean;
}

export const useReading = create<ReadingState>()((set) => ({
  status: "idle",
  message: "",
  fraction: 0,
  error: null,
  busy: false,
  startedAt: 0,
  background: false,
  pendingRead: null,
  backgroundError: null,
  lastRead: null,
  editAreaId: null,
  setEditArea: (editAreaId) => set({ editAreaId }),
  readerOn: true,
  readerKnown: false,
  free: true,
}));

function env(name: string): string | undefined {
  try {
    return (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.[name];
  } catch {
    return undefined;
  }
}

let readerAsked: Promise<boolean> | null = null;

/** Ask the plan reader if it is on, and on which Google plan. Any trouble counts as on (the read itself then says what happened). */
export function checkReader(fetchImpl?: typeof fetch): Promise<boolean> {
  if (readerAsked && !fetchImpl) return readerAsked;
  const job = (async () => {
    const url = `${env("VITE_SUPABASE_URL") || ""}/functions/v1/plan-read`;
    const key = env("VITE_SUPABASE_PUBLISHABLE_KEY") || "";
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (key) {
      headers.apikey = key;
      headers.Authorization = `Bearer ${key}`;
    }
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = setTimeout(() => ctrl?.abort(), 6000);
    try {
      const res = await (fetchImpl || fetch)(url, { method: "POST", headers, body: JSON.stringify({ action: "status", told: true }), signal: ctrl?.signal });
      const data = (await res.json().catch(() => null)) as { reading?: unknown; free?: unknown } | null;
      const on = !(data && data.reading === false);
      useReading.setState({ readerOn: on, readerKnown: true, free: data?.reading !== true || data.free === true });
      return on;
    } catch {
      useReading.setState({ readerOn: true, readerKnown: true, free: true });
      return true;
    } finally {
      clearTimeout(timer);
    }
  })();
  if (!fetchImpl) readerAsked = job;
  return job;
}

/** Ask again next time (tests, or after the owner switches reading on). */
export function forgetReaderCheck(): void {
  readerAsked = null;
}

export { planPageTotal };

/** The reader says it is switched off (code "off"; older readers pass only its words). */
export function isReaderOff(e: unknown): boolean {
  const x = e as { code?: unknown; message?: unknown } | null;
  if (!x) return false;
  return x.code === "off" || (typeof x.message === "string" && /read plans by hand right now/i.test(x.message));
}

/** Reading is off: the plans stay with the request and the person types the rooms. */
export function readerIsOff(): void {
  const flow = usePlanFlow.getState();
  useReading.setState({ readerOn: false, readerKnown: true, status: "idle", error: null, busy: false, background: false, message: "", fraction: 0 });
  flow.setReadStatus("none");
  flow.setReadError(null);
  flow.setSource("typed");
  flow.setPlanSource("typed", { pages: planPageTotal() || undefined });
}

let runId = 0;
let abort: AbortController | null = null;

const pdfModule = () => import("@/lib/plans/pdf");
const readerModule = () => import("@/lib/plans/readPlans");

export function isPdf(f: File): boolean {
  return /pdf/i.test(f.type) || /\.pdf$/i.test(f.name);
}

/** Open files only to count their pages (for the file list and the big-set rule). */
export async function countPages(file: File): Promise<void> {
  const { setPageCount } = usePlanFiles.getState();
  try {
    const { loadPlanFiles } = await pdfModule();
    const pages = await loadPlanFiles([file]);
    setPageCount(file.name, pages.length);
  } catch {
    setPageCount(file.name, "error");
  }
}

export const MAX_FILES = 12;
export const MAX_FILE_MB = 150;
export const ACCEPT = "application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png";
/** After this long, offer to type sizes while we keep reading. */
export const OFFER_TYPING_AFTER_MS = 20_000;

export function isPlanFile(f: File): boolean {
  return /pdf|jpe?g|png/i.test(f.type) || /\.(pdf|jpe?g|png)$/i.test(f.name);
}

export const BUSY_WORDS = "Our plan reader is busy right now. You can type your sizes, or send your plans as they are and we price them by hand.";

/** The reader's quick "busy" answer (out of reading for now), by code or status. */
export function isBusyError(e: unknown): boolean {
  if (!e || typeof e !== "object") return false;
  const x = e as { code?: unknown; status?: unknown; message?: unknown };
  if (x.code === "busy") return true;
  // The reader names its errors; any other name is not "busy".
  if (typeof x.code === "string") return false;
  return x.status === 503 || (typeof x.message === "string" && /\bbusy\b/i.test(x.message));
}

/** Customer words for a read that went wrong. */
export function readErrorWords(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e ?? "");
  // The reader's busy words (readPlans BUSY_WORDS) come on the error itself.
  if (isBusyError(e)) return e instanceof Error && e.name === "PlanReadError" && msg ? msg : BUSY_WORDS;
  // The reader's and the file opener's own errors are written for customers already.
  if (e instanceof Error && (e.name === "PlanReadError" || e.name === "PlanFileError") && msg && msg !== "Stopped.") return msg;
  if (/no pages|password|encrypt/i.test(msg)) return "We could not open these files. If the PDF has a password, please send a copy without one.";
  if (/network|fetch|failed to fetch|timeout|abort/i.test(msg)) return "The connection dropped while we were reading. Your files are still here.";
  return "We could not read these plans this time. That happens with some scans and very large sets.";
}

/**
 * Read the uploaded plans. Moves to the Check step at once and reports real progress there.
 * The only way a page goes to Google: called by a tap ("Read my plans", "Try again", "Read again"), never by itself.
 */
export async function startReading(): Promise<void> {
  const id = ++runId;
  abort?.abort();
  abort = new AbortController();
  const signal = abort.signal;
  const files = usePlanFiles.getState().files;
  const flow = usePlanFlow.getState();
  // Rooms the person typed are never replaced by a read: we ask first.
  const typedBefore = flow.spec.areas.length > 0 && flow.source === "typed";
  flow.setReadStatus("reading");
  flow.setReadError(null);
  flow.goTo("check");
  useReading.setState({
    status: "opening",
    message: "Opening your plans",
    fraction: 0.02,
    error: null,
    busy: false,
    startedAt: Date.now(),
    background: false,
    pendingRead: null,
    backgroundError: null,
  });
  let pageCount = 0;
  try {
    const { loadPlanFiles } = await pdfModule();
    const pages: PlanPageImage[] = await loadPlanFiles(files, (p) => {
      if (id !== runId) return;
      useReading.setState({ fraction: Math.min(0.12, 0.02 + Math.max(0, Math.min(1, p.fraction)) * 0.1), message: p.message || "Opening your plans" });
    });
    if (id !== runId) return;
    usePlanFiles.getState().setPages(pages);
    clearPageCache();
    if (!pages.length) throw new Error("no pages");
    pageCount = pages.length;
    useReading.setState({
      status: "reading",
      message: pages.length === 1 ? "Reading your plan" : `Looking through ${pages.length} pages`,
      fraction: 0.12,
    });
    const { readPlans } = await readerModule();
    if (id !== runId) return;
    // From here the pages go to Google: Send tells the truth about it, also after a reload.
    const free = useReading.getState().free;
    usePlanFlow.getState().setReaderSaw(free ? "free" : "paid");
    const read: PlanRead = await readPlans(
      pages,
      (p) => {
        if (id !== runId) return;
        useReading.setState({ message: p.message, fraction: 0.12 + Math.max(0, Math.min(1, p.fraction)) * 0.86 });
      },
      // Google's free plan gives the whole site a few reads a day: one for each set of plans.
      // told: the note about the free plan was on the page. Without it the reader keeps the free plan off.
      { signal, maxReads: free ? 1 : 3, extra: { told: free } },
    );
    if (id !== runId) return;
    finishRead(read, pageCount, typedBefore);
  } catch (e) {
    if (id !== runId) return;
    failRead(e);
  }
}

function finishRead(read: PlanRead, pageCount: number, typedBefore: boolean) {
  const flow = usePlanFlow.getState();
  const r = useReading.getState();
  const typed = flow.spec.areas.length > 0 && (r.background || typedBefore);
  if (typed) {
    // The person has rooms of their own: show what we found and let them choose.
    flow.setReadStatus("done");
    useReading.setState({ status: "idle", message: "", fraction: 1, error: null, background: false, lastRead: read, pendingRead: { ...read, pages: read.pages || [] } });
    pendingPages = pageCount;
    return;
  }
  flow.loadRead(read, { totalPages: pageCount });
  useReading.setState({ status: "idle", message: "", fraction: 1, error: null, background: false, lastRead: read });
}

function failRead(e: unknown) {
  if (isReaderOff(e)) return readerIsOff();
  const flow = usePlanFlow.getState();
  const words = readErrorWords(e);
  const busy = isBusyError(e);
  flow.setReadStatus("failed");
  // Kept with the saved flow, so a reload shows the same heading and words.
  flow.setReadError({ busy, words });
  // The reader says how big the set was: keep it with the design ({ pages, files, read: "failed" }).
  const src = (e as { source?: { pages?: number; files?: number; read?: string } } | null)?.source;
  if (src && typeof src === "object" && !flow.spec.areas.length)
    usePlanFlow.setState((s) => ({ spec: { ...s.spec, source: { ...(s.spec.source || {}), pages: src.pages || s.spec.source?.pages, files: src.files || s.spec.source?.files, read: "failed" } } }));
  if (useReading.getState().background && flow.spec.areas.length) {
    useReading.setState({ status: "idle", message: "", fraction: 0, background: false, backgroundError: words, busy });
    return;
  }
  useReading.setState({ status: "error", error: words, busy, message: "", fraction: 0, background: false });
}

let pendingPages = 0;

/** "Add them": the rooms we found go after the person's own. */
export function acceptPendingRead(): void {
  const read = useReading.getState().pendingRead;
  if (!read) return;
  usePlanFlow.getState().loadRead(read, { append: true, totalPages: pendingPages });
  useReading.setState({ pendingRead: null });
}

export function dismissPendingRead(): void {
  useReading.setState({ pendingRead: null, backgroundError: null });
}

/** The person types sizes while we keep reading in the background. */
export function typeWhileReading(kind: AreaKind): void {
  const flow = usePlanFlow.getState();
  const a = flow.addArea(kind);
  flow.setSource("typed");
  flow.setPlanSource("typed");
  useReading.setState({ background: true, editAreaId: a.id });
}

/** Stop reading and go back to the files. */
export function cancelReading(): void {
  runId++;
  abort?.abort();
  abort = null;
  const flow = usePlanFlow.getState();
  flow.setReadStatus(flow.spec.areas.length ? "done" : "none");
  flow.setReadError(null);
  useReading.setState({ status: "idle", message: "", fraction: 0, error: null, busy: false, background: false });
  flow.goTo("plans");
}

export function clearReadError(): void {
  useReading.setState({ status: "idle", error: null, busy: false, message: "", fraction: 0 });
}

/** The words for a read that stopped: from this visit, or kept from before a reload. */
export function readErrorNow(): { busy: boolean; words: string | null } {
  const r = useReading.getState();
  if (r.error) return { busy: r.busy, words: r.error };
  const saved = usePlanFlow.getState().readError;
  return saved ? { busy: saved.busy, words: saved.words } : { busy: false, words: null };
}

// ------------------------------------------------------------ after a reload

let restoring: Promise<void> | null = null;

/** Bring back the plan files kept on this device (after a reload). Safe to call more than once. */
export function restorePlanFiles(): Promise<void> {
  if (restoring) return restoring;
  restoring = (async () => {
    const pf = usePlanFiles.getState();
    const wanted = usePlanFlow.getState().planFiles;
    if (pf.files.length || !wanted.length) {
      pf.setRestored(true);
      return;
    }
    const files = await loadStoredFiles();
    if (!usePlanFiles.getState().files.length && files.length) usePlanFiles.getState().setFiles(files, false);
    usePlanFiles.getState().setRestored(true);
    if (!files.length) return;
    // Rooms marked on the plans: open the pages again for the highlights (that counts the pages too).
    if (usePlanFlow.getState().spec.areas.some((a) => a.sources?.length)) await reopenPages();
    // Every PDF's page count again, so the file list and the big-set rule are right after a reload.
    const counts = usePlanFiles.getState().pageCounts;
    await Promise.all(files.filter((f) => isPdf(f) && typeof counts[f.name] !== "number").map((f) => countPages(f)));
  })().finally(() => {
    restoring = null;
  });
  return restoring;
}

/** Open the files again for page pictures, without reading them. */
export async function reopenPages(): Promise<void> {
  const files = usePlanFiles.getState().files;
  if (!files.length || usePlanFiles.getState().pages.length) return;
  try {
    const { loadPlanFiles } = await pdfModule();
    const pages = await loadPlanFiles(files);
    if (usePlanFiles.getState().files === files && !usePlanFiles.getState().pages.length) {
      clearPageCache();
      usePlanFiles.getState().setPages(pages);
      // The pages say how many each file has.
      const per = new Map<string, number>();
      for (const p of pages) per.set(p.fileName, (per.get(p.fileName) || 0) + 1);
      for (const [name, n] of per) usePlanFiles.getState().setPageCount(name, n);
    }
  } catch {
    /* the cards show their drawings instead */
  }
}

/** Files added again on the Check or Send step (after they were lost). */
export function addPlansAgain(list: FileList | File[] | null): number {
  if (!list) return 0;
  const incoming = Array.from(list).filter(isPlanFile).filter((f) => f.size <= MAX_FILE_MB * 1024 * 1024);
  if (!incoming.length) return 0;
  const have = usePlanFiles.getState().files;
  const names = new Set(have.map((f) => `${f.name}:${f.size}`));
  const next = [...have, ...incoming.filter((f) => !names.has(`${f.name}:${f.size}`))].slice(0, MAX_FILES);
  usePlanFiles.getState().setFiles(next);
  usePlanFiles.getState().setPages([]);
  for (const f of incoming) if (isPdf(f)) void countPages(f);
  void reopenPages();
  return incoming.length;
}

// ------------------------------------------------------------ page pictures

const bitmaps = new Map<string, Promise<ImageBitmap | HTMLImageElement>>();
const thumbs = new Map<number, Promise<string>>();

function clearPageCache() {
  bitmaps.clear();
  for (const p of thumbs.values()) p.then((u) => URL.revokeObjectURL(u)).catch(() => {});
  thumbs.clear();
}

async function blobToImage(blob: Blob): Promise<ImageBitmap | HTMLImageElement> {
  if (typeof createImageBitmap === "function") {
    try {
      return await createImageBitmap(blob);
    } catch {
      /* fall back to an <img> */
    }
  }
  const url = URL.createObjectURL(blob);
  const img = new Image();
  img.src = url;
  await img.decode();
  return img;
}

/** A page as a drawable picture (for crops and marked pages). */
export function pageBitmap(index: number, longSide = 1800): Promise<ImageBitmap | HTMLImageElement> | null {
  const page = usePlanFiles.getState().pages.find((p) => p.index === index);
  if (!page) return null;
  const key = `${index}:${longSide}`;
  let p = bitmaps.get(key);
  if (!p) {
    p = page.getImage(longSide, "image/jpeg").then((r) => blobToImage(r.blob));
    bitmaps.set(key, p);
    p.catch(() => bitmaps.delete(key));
  }
  return p;
}

/** A small picture of a page (object URL). */
export function pageThumb(index: number): Promise<string> | null {
  const page = usePlanFiles.getState().pages.find((p) => p.index === index);
  if (!page) return null;
  let p = thumbs.get(index);
  if (!p) {
    p = page.getImage(320, "image/jpeg").then((r) => URL.createObjectURL(r.blob));
    thumbs.set(index, p);
    p.catch(() => thumbs.delete(index));
  }
  return p;
}

export function canvasToUrl(c: HTMLCanvasElement, type = "image/jpeg", quality = 0.88): Promise<string> {
  return new Promise((resolve, reject) =>
    c.toBlob((b) => (b ? resolve(URL.createObjectURL(b)) : reject(new Error("canvas empty"))), type, quality),
  );
}

export function canvasToBlob(c: HTMLCanvasElement, type = "image/jpeg", quality = 0.88): Promise<Blob> {
  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error("canvas empty"))), type, quality));
}
