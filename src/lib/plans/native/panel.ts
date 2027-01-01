// Price my plans: the iPhone app's 3D panel, and the few picture jobs that need a canvas.
//
// scripts/build-ios-plans.mjs bundles this file with the website's own 3D renderer (render3d), the
// room layout and the drawing painters into plans-panel.js, loaded by plans-panel.html. The app shows
// the page in a WKWebView from gcplans://app/plans-panel.html, so the 3D is exactly the website's,
// with the same supplier photos: swatchUrl's relative /swatch?... becomes gcplans://app/swatch?...,
// which the app fetches from the website and keeps on the phone.
//
//   gcPanel.show(area, materials)               the room, as the website draws it (JSON text or objects)
//   gcPanel.setView("angle" | "front" | "top")
//   gcPanel.capture({ width, height, view })    -> base64 PNG of the room shown
//   gcPanel.svgToPng(svg, width)                -> base64 PNG
//   gcPanel.markPage(jpegBase64, marks, opts)   -> base64 JPEG (markup.ts markPage; opts.quality, default 0.88)
//   gcPanel.cropArea(jpegBase64, box, opts)     -> base64 JPEG (markup.ts cropArea; opts.quality, default 0.88)
//   gcPanel.setQuality("high" | "auto")         "high": the website's capture scene for the pictures a design
//                                               sends (captures.ts); "auto": the live, turnable view. The
//                                               scene in use goes at once; the next show makes the new one.
//   gcPanel.reset()                             the scene goes; the next show makes it afresh (same quality),
//                                               for a picture a lost WebGL context spoiled
//   gcPanel.info()                              { quality, shown, contextLost, ambientOcclusion, sources }
//
// The page speaks to the app through webkit.messageHandlers.gc: { type: "ready" } once gcPanel is
// there, { type: "error", message } for a failure outside a call. The 3D scene is made on the first
// show and never before (drawings and plan pages need no WebGL).

import type { Area, Materials } from "@plans/types.ts";
import { layoutArea } from "@plans/layout.ts";
import { createPlanScene, type PlanScene, type View } from "../render3d";
import { svgToPng as drawingToPng } from "../drawings";
import { cropArea as cropCanvas, markPage as markCanvas, type CropOptions, type Mark, type MarkPageOptions, type NormBox } from "../drawings/markup";

type Message = { type: "ready" } | { type: "error"; message: string };

interface PanelApi {
  show(area: Area | string, materials: Materials | string): Promise<true>;
  setView(view: View): true;
  capture(opts: { width: number; height: number; view: View }): Promise<string>;
  svgToPng(svg: string, width: number): Promise<string>;
  markPage(jpegBase64: string, marks: Mark[], opts?: MarkPageOptions & { quality?: number }): Promise<string>;
  cropArea(jpegBase64: string, box: NormBox, opts?: CropOptions & { quality?: number }): Promise<string>;
  setQuality(quality: Quality): true;
  reset(): true;
  info(): { quality: Quality; shown: boolean; contextLost: boolean; ambientOcclusion: boolean; sources: Record<string, string> };
}

type Quality = "auto" | "high";

type PanelWindow = Window & {
  gcPanel?: PanelApi;
  webkit?: { messageHandlers?: { gc?: { postMessage(message: Message): void } } };
};

const VIEWS: readonly View[] = ["angle", "front", "top"];
/** The website's canvasToUrl quality for plan pages. */
const JPEG_QUALITY = 0.88;

const win = window as PanelWindow;

function tell(message: Message) {
  try {
    win.webkit?.messageHandlers?.gc?.postMessage(message);
  } catch {
    /* not in the app (a browser or a test) */
  }
}

function words(e: unknown): string {
  if (e instanceof Error) return e.message || e.name;
  return typeof e === "string" ? e : "Something went wrong in the 3D view";
}

// ---------------------------------------------------------------- the 3D scene

let scene: PlanScene | null = null;
let host: HTMLElement | null = null;
let watching = false;
let view: View = "angle";
let shown = false;
let sceneQuality: Quality = "auto";
/** The scene in use lost its WebGL context (its pictures are spoiled until it is made again). */
let contextLost = false;
/** The shape (width / height) the room was last framed for. */
let framedFor = 0;

function shape(): number {
  const w = host?.clientWidth || 0;
  const h = host?.clientHeight || 0;
  return w > 0 && h > 0 ? w / h : 0;
}

/**
 * The app moves the one panel between screens of other shapes (a step's panel, full screen, pictures made
 * out of sight): the room is framed again for the new shape, as the website frames it for a panel of that
 * shape. A change of a hair (or no size, while hidden) keeps the customer's own turn of the model.
 */
function refit() {
  if (!scene || !shown) return;
  const now = shape();
  // (a room shown while the panel had no size is framed as soon as it has one)
  if (!now || (framedFor && Math.abs(now - framedFor) / framedFor < 0.02)) return;
  framedFor = now;
  scene.setView(view);
}

function stage(): PlanScene {
  if (scene) return scene;
  host = document.getElementById("stage");
  if (!host) {
    host = document.createElement("div");
    host.id = "stage";
    document.body.appendChild(host);
  }
  const onContextLost = () => {
    contextLost = true;
    tell({ type: "error", message: "The 3D view lost its graphics" });
  };
  // "high" is the website's scene for the pictures it sends (captures.ts: not turnable, ambient occlusion,
  // full-size textures); "auto" is the live view, light on a phone as the website's own panel is
  contextLost = false;
  scene = createPlanScene(host, sceneQuality === "high" ? { interactive: false, quality: "high", firstLooks: false, onContextLost } : { interactive: true, firstLooks: false, onContextLost });
  // after the scene's own resize (it observes the same element first); one watcher for every scene
  if (!watching && typeof ResizeObserver !== "undefined") {
    watching = true;
    new ResizeObserver(() => requestAnimationFrame(refit)).observe(host);
  }
  // a view picked before the first room: the room comes in already framed for it
  if (view !== "angle") scene.setView(view);
  return scene;
}

/** The scene goes (and its GPU memory); the next show makes a new one. */
function drop() {
  scene?.dispose();
  scene = null;
  shown = false;
  framedFor = 0;
  contextLost = false;
}

function parsed<T>(value: T | string, what: string): T {
  const v = typeof value === "string" ? JSON.parse(value) : value;
  if (!v || typeof v !== "object") throw new Error(`No ${what}`);
  return v as T;
}

function checkView(v: unknown): View {
  if (!VIEWS.includes(v as View)) throw new Error(`Unknown view: ${String(v)}`);
  return v as View;
}

function size(n: unknown, what: string): number {
  const v = Number(n);
  if (!Number.isFinite(v) || v < 1) throw new Error(`Bad ${what}: ${String(n)}`);
  return Math.round(v);
}

// ---------------------------------------------------------------- pictures in and out

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result || "");
      resolve(url.slice(url.indexOf(",") + 1));
    };
    reader.onerror = () => reject(reader.error || new Error("Could not read the picture"));
    reader.readAsDataURL(blob);
  });
}

function canvasToBase64(canvas: HTMLCanvasElement, type: string, quality: number): Promise<string> {
  return new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not make the picture"))), type, quality))
    .then(blobToBase64)
    .finally(() => {
      // free the canvas memory right away (matters on phones)
      canvas.width = 0;
      canvas.height = 0;
    });
}

/** A JPEG (or PNG) sent by the app as base64, decoded into an image. */
function imageFrom(b64: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => (img.naturalWidth > 0 ? resolve(img) : reject(new Error("The picture is empty")));
    img.onerror = () => reject(new Error("Could not read the picture"));
    const type = b64.startsWith("iVBOR") ? "image/png" : "image/jpeg";
    img.src = b64.startsWith("data:") ? b64 : `data:${type};base64,${b64}`;
  });
}

function quality(q: unknown): number {
  const v = Number(q);
  return Number.isFinite(v) && v > 0 && v <= 1 ? v : JPEG_QUALITY;
}

// ---------------------------------------------------------------- what the app calls

const api: PanelApi = {
  async show(areaIn, materialsIn) {
    const area = parsed<Area>(areaIn, "room");
    const materials = parsed<Materials>(materialsIn, "materials");
    // the layout first: a room that cannot be laid out never makes a scene
    const layout = layoutArea(area);
    await stage().show(layout, materials);
    shown = true;
    framedFor = shape();
    return true;
  },

  setView(v) {
    view = checkView(v);
    if (scene) {
      scene.setView(view);
      framedFor = shape();
    }
    return true;
  },

  async capture(opts) {
    if (!scene || !shown) throw new Error("No room is shown yet");
    const width = size(opts?.width, "width");
    const height = size(opts?.height, "height");
    const blob = await scene.capture({ width, height, view: checkView(opts?.view), type: "image/png" });
    return blobToBase64(blob);
  },

  async svgToPng(svg, width) {
    if (typeof svg !== "string" || !svg.includes("<svg")) throw new Error("Not a drawing");
    return blobToBase64(await drawingToPng(svg, size(width, "width")));
  },

  async markPage(jpegBase64, marks, opts = {}) {
    const { quality: q, ...options } = opts;
    const img = await imageFrom(jpegBase64);
    return canvasToBase64(markCanvas(img, Array.isArray(marks) ? marks : [], options), "image/jpeg", quality(q));
  },

  setQuality(q) {
    if (q !== "auto" && q !== "high") throw new Error(`Unknown quality: ${String(q)}`);
    if (q === sceneQuality) return true;
    sceneQuality = q;
    // never two scenes at once (GPU memory on a phone): the one in use goes now, the next show makes the new one
    drop();
    return true;
  },

  reset() {
    drop();
    return true;
  },

  info() {
    const debug = (scene as unknown as { __debug?: { gtao?: unknown } } | null)?.__debug;
    return { quality: sceneQuality, shown, contextLost, ambientOcclusion: Boolean(debug?.gtao), sources: { ...(scene?.stats.sources || {}) } };
  },

  async cropArea(jpegBase64, box, opts = {}) {
    const { quality: q, ...options } = opts;
    if (!Array.isArray(box) || box.length !== 4) throw new Error("A box is [ymin, xmin, ymax, xmax]");
    const img = await imageFrom(jpegBase64);
    return canvasToBase64(cropCanvas(img, box, options), "image/jpeg", quality(q));
  },
};

win.gcPanel = api;

window.addEventListener("error", (e) => tell({ type: "error", message: e.message || words(e.error) }));
window.addEventListener("unhandledrejection", (e) => tell({ type: "error", message: words(e.reason) }));

tell({ type: "ready" });
