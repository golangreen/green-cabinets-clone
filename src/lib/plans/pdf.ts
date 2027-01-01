// Price my plans: turns uploaded plans (PDF, JPG, PNG, WebP) into page images.
//
// pdf.js is loaded only when a PDF is opened (dynamic import), so it never
// weighs on the main bundle. Pages render by their LONG side, so a 24x36 sheet
// and a letter page both come out readable at the same pixel size.

export interface PlanImage {
  blob: Blob;
  /** Base64 of the blob, no data: prefix. */
  base64: string;
  width: number;
  height: number;
}

export interface PlanPageImage {
  /** 0-based position across every uploaded file. */
  index: number;
  fileName: string;
  /** 1-based page number inside its file. */
  pageNo: number;
  /** Native size: PDF points for PDFs (rotation applied), pixels for images. Only the ratio matters for boxes. */
  width: number;
  height: number;
  /** Renders the page with its long side at `longSide` px (images are never enlarged). */
  getImage(longSide: number, type?: "image/jpeg" | "image/png"): Promise<PlanImage>;
  /**
   * One part of the page, `box` [ymin, xmin, ymax, xmax] 0..1000, drawn with its long side at
   * `longSide` px. Only on big pages, where a picture of the whole page is too small for the print.
   */
  getPart?(box: PlanPart, longSide: number): Promise<PlanImage>;
  /** Text inside a vector PDF page (sheet titles, dimension strings). Empty for photos and scans. */
  getText?(): Promise<string>;
}

export type PlanPart = [number, number, number, number];

/** A sheet longer than this (points, 20 in), and a photo longer than this (pixels), is worth close-ups. */
const BIG_SHEET = 1440;
const BIG_PHOTO = 3000;

export interface LoadProgress {
  /** 0..1 */
  fraction: number;
  message: string;
}

/** A problem with an uploaded file, with words that can be shown to the customer as is. */
export class PlanFileError extends Error {
  code: "type" | "heic" | "too-big" | "too-many-pages" | "password" | "broken" | "empty";
  fileName: string;
  constructor(code: PlanFileError["code"], message: string, fileName = "") {
    super(message);
    this.name = "PlanFileError";
    this.code = code;
    this.fileName = fileName;
  }
}

export const MAX_PAGES = 200;
export const MAX_PDF_BYTES = 200 * 1024 * 1024;
export const MAX_IMAGE_BYTES = 40 * 1024 * 1024;
/** Canvas pixel cap that is safe on phones (iOS Safari limit is about 16.7M). */
const MAX_CANVAS_PIXELS = 16_000_000;
const JPEG_QUALITY = 0.85;

type Kind = "pdf" | "image" | "heic" | "other";

function kindOf(f: File): Kind {
  const name = f.name.toLowerCase();
  const type = (f.type || "").toLowerCase();
  if (type === "application/pdf" || name.endsWith(".pdf")) return "pdf";
  if (type.includes("heic") || type.includes("heif") || /\.(heic|heif)$/.test(name)) return "heic";
  if (/^image\/(jpeg|jpg|png|webp)$/.test(type) || /\.(jpe?g|png|webp)$/.test(name)) return "image";
  return "other";
}

// ---------------------------------------------------------------- helpers

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => {
      const s = String(r.result || "");
      resolve(s.slice(s.indexOf(",") + 1));
    };
    r.onerror = () => reject(r.error || new Error("read failed"));
    r.readAsDataURL(blob);
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("toBlob failed"))), type, quality);
  });
}

/** Fits w x h so the long side is `longSide` and the canvas stays under the pixel cap. */
export function fitSize(w: number, h: number, longSide: number, allowUpscale: boolean): { width: number; height: number; scale: number } {
  let scale = longSide / Math.max(w, h);
  if (!allowUpscale) scale = Math.min(1, scale);
  if (w * scale * h * scale > MAX_CANVAS_PIXELS) scale = Math.sqrt(MAX_CANVAS_PIXELS / (w * h));
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)), scale };
}

async function finish(canvas: HTMLCanvasElement, type: "image/jpeg" | "image/png"): Promise<PlanImage> {
  try {
    const blob = await canvasToBlob(canvas, type, JPEG_QUALITY);
    return { blob, base64: await blobToBase64(blob), width: canvas.width, height: canvas.height };
  } finally {
    // Free the canvas memory right away (matters on phones).
    canvas.width = 0;
    canvas.height = 0;
  }
}

function whiteCanvas(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { alpha: false }) as CanvasRenderingContext2D | null;
  if (!ctx) throw new PlanFileError("broken", "Your browser could not draw this page. Please try another browser.");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);
  return { canvas, ctx };
}

/** Runs page renders one at a time per file (pdf.js and phones both prefer that). */
function serial() {
  let last: Promise<unknown> = Promise.resolve();
  return <T>(job: () => Promise<T>): Promise<T> => {
    const next = last.then(job, job);
    last = next.catch(() => undefined);
    return next;
  };
}

// ---------------------------------------------------------------- pdf.js (lazy)

// Minimal shapes of the pdf.js objects we use (keeps pdf.js types out of the main bundle).
interface PdfViewport {
  width: number;
  height: number;
}
interface PdfPage {
  getViewport(o: { scale: number; offsetX?: number; offsetY?: number }): PdfViewport;
  render(o: { canvasContext: CanvasRenderingContext2D; canvas: HTMLCanvasElement; viewport: PdfViewport; background?: string }): { promise: Promise<void> };
  getTextContent(): Promise<{ items: Array<{ str?: string }> }>;
  cleanup(): void;
}
interface PdfDoc {
  numPages: number;
  getPage(n: number): Promise<PdfPage>;
}
interface PdfLib {
  getDocument(o: Record<string, unknown>): { promise: Promise<PdfDoc> };
  GlobalWorkerOptions: { workerSrc: string };
}

let pdfLib: Promise<PdfLib> | undefined;

/** Loads pdf.js on first use. The legacy build also runs on older phones. */
function loadPdfLib(): Promise<PdfLib> {
  if (!pdfLib) {
    pdfLib = Promise.all([import("pdfjs-dist/legacy/build/pdf.mjs"), import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url")]).then(([lib, worker]) => {
      const l = lib as unknown as PdfLib;
      l.GlobalWorkerOptions.workerSrc = (worker as { default: string }).default;
      return l;
    });
    pdfLib.catch(() => {
      pdfLib = undefined;
    });
  }
  return pdfLib;
}

async function openPdf(file: File): Promise<PdfDoc> {
  const lib = await loadPdfLib().catch(() => {
    throw new PlanFileError("broken", "We could not load the PDF reader. Please check your connection and try again.", file.name);
  });
  const data = new Uint8Array(await file.arrayBuffer());
  try {
    return await lib.getDocument({ data, isEvalSupported: false, useSystemFonts: true }).promise;
  } catch (e) {
    const name = (e as { name?: string })?.name || "";
    if (name === "PasswordException") {
      throw new PlanFileError("password", `"${file.name}" is locked with a password. Please send a copy without a password.`, file.name);
    }
    throw new PlanFileError("broken", `We could not open "${file.name}". Please check the file, or send it as a different PDF or as photos.`, file.name);
  }
}

function pdfPages(file: File, doc: PdfDoc, startIndex: number, sizes: PdfViewport[]): PlanPageImage[] {
  const queue = serial();
  return sizes.map((vp, i) => {
    const pageNo = i + 1;
    let text: Promise<string> | undefined;
    const draw = async ([y0, x0, y1, x1]: PlanPart, longSide: number, type: "image/jpeg" | "image/png"): Promise<PlanImage> => {
      const page = await doc.getPage(pageNo);
      const base = page.getViewport({ scale: 1 });
      const fit = fitSize((base.width * (x1 - x0)) / 1000, (base.height * (y1 - y0)) / 1000, longSide, true);
      const full = page.getViewport({ scale: fit.scale });
      const viewport = page.getViewport({ scale: fit.scale, offsetX: (-full.width * x0) / 1000, offsetY: (-full.height * y0) / 1000 });
      const { canvas, ctx } = whiteCanvas(Math.round((full.width * (x1 - x0)) / 1000), Math.round((full.height * (y1 - y0)) / 1000));
      try {
        await page.render({ canvasContext: ctx, canvas, viewport, background: "#ffffff" }).promise;
      } catch {
        canvas.width = 0;
        throw new PlanFileError("broken", `We could not draw page ${pageNo} of "${file.name}".`, file.name);
      } finally {
        page.cleanup();
      }
      return finish(canvas, type);
    };
    return {
      index: startIndex + i,
      fileName: file.name,
      pageNo,
      width: Math.round(vp.width),
      height: Math.round(vp.height),
      getImage: (longSide: number, type: "image/jpeg" | "image/png" = "image/jpeg") => queue(() => draw([0, 0, 1000, 1000], longSide, type)),
      ...(Math.max(vp.width, vp.height) > BIG_SHEET ? { getPart: (box: PlanPart, longSide: number) => queue(() => draw(box, longSide, "image/jpeg")) } : {}),
      getText: () => {
        if (!text) {
          text = queue(async () => {
            const page = await doc.getPage(pageNo);
            const tc = await page.getTextContent();
            return tc.items
              .map((it) => it.str || "")
              .join(" ")
              .replace(/\s+/g, " ")
              .trim()
              .slice(0, 8000);
          }).catch(() => "");
        }
        return text;
      },
    };
  });
}

// ---------------------------------------------------------------- photos and images

interface Decoded {
  source: CanvasImageSource;
  width: number;
  height: number;
  close(): void;
}

async function decodeImage(file: Blob): Promise<Decoded> {
  if (typeof createImageBitmap === "function") {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: "from-image" } as ImageBitmapOptions);
      return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
    } catch {
      // fall through to <img>
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => undefined };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function imagePage(file: File, index: number, width: number, height: number): PlanPageImage {
  const queue = serial();
  return {
    index,
    fileName: file.name,
    pageNo: 1,
    width,
    height,
    getImage: (longSide: number, type: "image/jpeg" | "image/png" = "image/jpeg") =>
      queue(async () => {
        const img = await decodeImage(file);
        try {
          const fit = fitSize(img.width, img.height, longSide, false);
          // Big downscales in halves look much sharper than one jump.
          let src: CanvasImageSource = img.source;
          let sw = img.width;
          let sh = img.height;
          const temps: HTMLCanvasElement[] = [];
          while (sw / 2 >= fit.width * 1.1 && sh / 2 >= fit.height * 1.1) {
            const step = whiteCanvas(Math.round(sw / 2), Math.round(sh / 2));
            step.ctx.imageSmoothingQuality = "high";
            step.ctx.drawImage(src, 0, 0, step.canvas.width, step.canvas.height);
            temps.push(step.canvas);
            src = step.canvas;
            sw = step.canvas.width;
            sh = step.canvas.height;
          }
          const { canvas, ctx } = whiteCanvas(fit.width, fit.height);
          ctx.imageSmoothingQuality = "high";
          ctx.drawImage(src, 0, 0, fit.width, fit.height);
          for (const t of temps) {
            t.width = 0;
            t.height = 0;
          }
          return finish(canvas, type);
        } finally {
          img.close();
        }
      }),
    ...(Math.max(width, height) >= BIG_PHOTO
      ? {
          getPart: ([y0, x0, y1, x1]: PlanPart, longSide: number) =>
            queue(async () => {
              const img = await decodeImage(file);
              try {
                const sw = (img.width * (x1 - x0)) / 1000;
                const sh = (img.height * (y1 - y0)) / 1000;
                const fit = fitSize(sw, sh, longSide, false);
                const { canvas, ctx } = whiteCanvas(fit.width, fit.height);
                ctx.imageSmoothingQuality = "high";
                ctx.drawImage(img.source, (img.width * x0) / 1000, (img.height * y0) / 1000, sw, sh, 0, 0, fit.width, fit.height);
                return finish(canvas, "image/jpeg");
              } finally {
                img.close();
              }
            }),
        }
      : {}),
    getText: async () => "",
  };
}

const HEIC_MESSAGE =
  "This photo is in HEIC format, which we can't open here. Please send it as a JPG or a PDF. (On iPhone, sharing or emailing the photo usually turns it into a JPG.)";

// ---------------------------------------------------------------- main

/**
 * Opens every file and lists its pages. Throws PlanFileError (customer-ready words) for
 * files we can't use. Pages are drawn later, on demand, through getImage().
 */
export async function loadPlanFiles(files: File[], onProgress?: (p: LoadProgress) => void): Promise<PlanPageImage[]> {
  const say = (fraction: number, message: string) => onProgress?.({ fraction: Math.max(0, Math.min(1, fraction)), message });
  if (!files.length) throw new PlanFileError("empty", "Please add your plans first.");
  const pages: PlanPageImage[] = [];
  for (const [fi, file] of files.entries()) {
    const kind = kindOf(file);
    const label = files.length > 1 ? `Opening file ${fi + 1} of ${files.length}` : "Opening your plans";
    say(fi / files.length, label);
    if (kind === "other") {
      throw new PlanFileError("type", `We can't open "${file.name}". Please send a PDF, JPG, PNG or WebP file.`, file.name);
    }
    if (file.size === 0) throw new PlanFileError("empty", `"${file.name}" is empty.`, file.name);
    if (kind === "pdf") {
      if (file.size > MAX_PDF_BYTES) throw new PlanFileError("too-big", `"${file.name}" is over 200 MB. Please send the plan pages with cabinets and millwork only.`, file.name);
      const doc = await openPdf(file);
      if (pages.length + doc.numPages > MAX_PAGES) {
        throw new PlanFileError("too-many-pages", `That is more than ${MAX_PAGES} pages. Please send the pages with kitchens, baths, closets and millwork.`, file.name);
      }
      const sizes: PdfViewport[] = [];
      for (let n = 1; n <= doc.numPages; n++) {
        const page = await doc.getPage(n);
        const vp = page.getViewport({ scale: 1 });
        sizes.push({ width: vp.width, height: vp.height });
        page.cleanup();
        if (n % 10 === 0 || n === doc.numPages) say((fi + n / doc.numPages) / files.length, `${label}: page ${n} of ${doc.numPages}`);
      }
      pages.push(...pdfPages(file, doc, pages.length, sizes));
      continue;
    }
    if (file.size > MAX_IMAGE_BYTES) throw new PlanFileError("too-big", `"${file.name}" is over 40 MB. Please send a smaller photo.`, file.name);
    if (pages.length + 1 > MAX_PAGES) {
      throw new PlanFileError("too-many-pages", `That is more than ${MAX_PAGES} pages. Please send the pages with kitchens, baths, closets and millwork.`, file.name);
    }
    let img: Decoded;
    try {
      img = await decodeImage(file);
    } catch {
      if (kind === "heic") throw new PlanFileError("heic", HEIC_MESSAGE, file.name);
      throw new PlanFileError("broken", `We could not open "${file.name}". Please send it as a JPG or a PDF.`, file.name);
    }
    const { width, height } = img;
    img.close();
    if (!width || !height) throw new PlanFileError("broken", `We could not open "${file.name}". Please send it as a JPG or a PDF.`, file.name);
    pages.push(imagePage(file, pages.length, width, height));
  }
  say(1, pages.length === 1 ? "1 page ready" : `${pages.length} pages ready`);
  return pages;
}
