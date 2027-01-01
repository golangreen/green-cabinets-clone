// Price my plans: the pages a browser sends, checked, and how the model gets them. Pure TypeScript.

import type { Part } from "./model.ts";

export interface InPage {
  index: number;
  image: string;
  mime: string;
  width: number;
  height: number;
  text?: string;
  /** Parts of this page drawn larger, for small print on big sheets. */
  closeUps?: CloseUp[];
}

/** One part of a page: `box` is [ymin, xmin, ymax, xmax] 0..1000 on the whole page. */
interface CloseUp {
  box: [number, number, number, number];
  image: string;
  mime: string;
}

/** Most close-ups in one request, all pages together. */
export const MAX_CLOSE_UPS = 12;

const B64 = /^[A-Za-z0-9+/]+={0,2}$/;

function mimeOf(b64: string): string | undefined {
  if (b64.startsWith("/9j/")) return "image/jpeg";
  if (b64.startsWith("iVBORw0KGgo")) return "image/png";
  if (b64.startsWith("UklGR")) return "image/webp";
  return undefined;
}

/** A picture as sent: base64 with or without a data: prefix. Returns a string error for the customer, or the picture. */
function checkPicture(o: Record<string, unknown>): { image: string; mime: string; width: number; height: number } | string {
  let image = typeof o.image === "string" ? o.image : "";
  const comma = image.startsWith("data:") ? image.indexOf(",") : -1;
  if (comma >= 0) image = image.slice(comma + 1);
  image = image.replace(/\s+/g, "");
  if (image.length < 200 || !B64.test(image)) return "A page image could not be read.";
  const mime = mimeOf(image);
  if (!mime) return "Pages must be JPEG, PNG or WebP images.";
  const { width, height } = o;
  if (typeof width !== "number" || typeof height !== "number" || !(width > 0 && width <= 12000 && height > 0 && height <= 12000)) return "A page size is not valid.";
  return { image, mime, width: Math.round(width), height: Math.round(height) };
}

/** Validates one page. Returns a string error for the customer, or the page. A close-up that is no good is left out. */
export function checkPage(p: unknown): InPage | string {
  if (!p || typeof p !== "object") return "A page is missing.";
  const o = p as Record<string, unknown>;
  const index = o.index;
  if (typeof index !== "number" || !Number.isInteger(index) || index < 0 || index > 999) return "A page number is not valid.";
  const picture = checkPicture(o);
  if (typeof picture === "string") return picture;
  const out: InPage = { index, ...picture };
  if (typeof o.text === "string" && o.text.trim()) out.text = o.text.replace(/[\u0000-\u0008\u000b-\u001f]/g, " ").slice(0, 6000);
  const parts = (Array.isArray(o.closeUps) ? o.closeUps.slice(0, 4) : []).flatMap((c): CloseUp[] => {
    const part = c && typeof c === "object" ? (c as Record<string, unknown>) : {};
    const box = Array.isArray(part.box) ? part.box.map(Number) : [];
    const pic = checkPicture(part);
    if (typeof pic === "string" || box.length !== 4 || !box.every((v) => v >= 0 && v <= 1000) || box[2] - box[0] < 50 || box[3] - box[1] < 50) return [];
    return [{ box: box as CloseUp["box"], image: pic.image, mime: pic.mime }];
  });
  if (parts.length) out.closeUps = parts;
  return out;
}

/** Several pages, at most `max`, with at most `closeUps` close-ups together (the first pages keep theirs). */
export function checkPages(v: unknown, max: number, closeUps = 0): InPage[] | string {
  if (!Array.isArray(v) || v.length === 0) return "Please add at least one page.";
  if (v.length > max) return `Please send at most ${max} pages at a time.`;
  const out: InPage[] = [];
  const seen = new Set<number>();
  let left = closeUps;
  for (const p of v) {
    const r = checkPage(p);
    if (typeof r === "string") return r;
    if (seen.has(r.index)) return "Two pages have the same number.";
    seen.add(r.index);
    if (r.closeUps && r.closeUps.length > left) delete r.closeUps;
    left -= r.closeUps?.length ?? 0;
    out.push(r);
  }
  return out;
}

/** "top left", "bottom", "right": where a part is on its page. */
function partName(b: CloseUp["box"]): string {
  const where = (from: number, to: number, a: string, z: string) => ((from + to) / 2 < 450 ? a : (from + to) / 2 > 550 ? z : "");
  return [where(b[0], b[2], "top", "bottom"), where(b[1], b[3], "left", "right")].filter(Boolean).join(" ") || "middle";
}

/** What the model gets: every page after its label, then its close-ups. */
export function pageParts(pages: InPage[], withText: boolean, textMax: number): Part[] {
  const parts: Part[] = [];
  for (const p of pages) {
    let label = `Page ${p.index}`;
    if (withText && p.text) label += `\nText found in this page's PDF (partial, unordered): ${p.text.slice(0, textMax)}`;
    parts.push({ text: label });
    parts.push({ inline_data: { mime_type: p.mime, data: p.image } });
    for (const c of p.closeUps || []) {
      parts.push({ text: `Close-up of Page ${p.index}, its ${partName(c.box)} part` });
      parts.push({ inline_data: { mime_type: c.mime, data: c.image } });
    }
  }
  return parts;
}
