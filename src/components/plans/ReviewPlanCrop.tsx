// Price my plans (owner review): the part of the customer's plan where a room was found,
// shown next to its size editor so sizes can be checked against the drawing.
import { useEffect, useState } from "react";
import { ExternalLink } from "lucide-react";
import type { Area } from "@plans/types.ts";

/** [ymin, xmin, ymax, xmax], 0..1000 of the page (the plan reader's boxes). */
export type PlanBox = [number, number, number, number];

export interface PlanCropSource {
  url: string;
  /** Where the room is on that picture. None: the picture is already a crop of the room. */
  box?: PlanBox;
}

interface FileLike {
  name: string;
  url: string;
}

/** Same file-name slug the flow uses when it uploads the marked pages (submit.ts). */
function slug(s: string): string {
  return s.replace(/[^A-Za-z0-9_-]+/g, "-").replace(/-{2,}/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "file";
}

/**
 * The marked page for a plan page index. Pages are numbered across the uploaded files in
 * order: a picture is one page, a PDF as many as it has. The marked page of page N of a
 * file is named page-<N>-<file slug>.jpg. A PDF in the middle of several files makes the
 * numbering unknowable; then only a single marked page is a safe answer.
 */
export function markedPageFor(pageIndex: number, plans: FileLike[], marked: FileLike[]): FileLike | undefined {
  const pages = marked.filter((m) => /^page-\d+[-.]/.test(m.name));
  let offset = 0;
  for (const [i, f] of plans.entries()) {
    const base = slug(f.name.replace(/\.[a-z0-9]+$/i, ""));
    const pdf = /\.pdf$/i.test(f.name);
    if (!pdf) {
      if (pageIndex === offset) return pages.find((m) => m.name.startsWith(`page-1-${base}.`));
      offset += 1;
      continue;
    }
    if (i === plans.length - 1) return pages.find((m) => m.name.startsWith(`page-${pageIndex - offset + 1}-${base}.`));
    break;
  }
  return pages.length === 1 ? pages[0] : undefined;
}

/** The best plan picture for a room: its own saved crop, else its marked page and box. */
export function planCropFor(area: Area, files: { plans: FileLike[]; marked: Array<{ name?: string; url: string }> }, roomCrop?: string): PlanCropSource | undefined {
  if (roomCrop) return { url: roomCrop };
  const src = area.sources?.[0];
  if (!src) return undefined;
  const marked = files.marked.map((m) => ({ name: m.name || "", url: m.url }));
  const page = markedPageFor(src.page, files.plans, marked);
  return page ? { url: page.url, box: src.box } : undefined;
}

/**
 * Height of the plan page inside a marked picture: markPage() adds a legend strip under the
 * page, round(max(13, round(side * 0.017)) * 2.6) px tall, where side is the page's long side.
 */
export function pageHeight(w: number, h: number): number {
  const strip = (side: number) => Math.round(Math.max(13, Math.round(side * 0.017)) * 2.6);
  if (h - strip(w) > 0 && h - strip(w) <= w) return h - strip(w);
  for (let ph = h - 1; ph >= Math.floor(h * 0.9); ph--) if (ph > w && ph + strip(ph) === h) return ph;
  return h;
}

/** The crop rectangle in picture pixels, padded, never smaller than a readable part of the page. */
export function cropRect(box: PlanBox, w: number, pageH: number): { x: number; y: number; w: number; h: number } {
  const [y0, x0, y1, x1] = box.map((v) => Math.min(1000, Math.max(0, v)) / 1000) as PlanBox;
  let bx0 = x0 * w;
  let bx1 = x1 * w;
  let by0 = y0 * pageH;
  let by1 = y1 * pageH;
  const pad = Math.max(bx1 - bx0, by1 - by0) * 0.1 + Math.min(w, pageH) * 0.02;
  const minSpan = Math.min(w, pageH) * 0.18;
  const grow = (a: number, b: number, limit: number): [number, number] => {
    let lo = a - pad;
    let hi = b + pad;
    if (hi - lo < minSpan) {
      const c = (lo + hi) / 2;
      lo = c - minSpan / 2;
      hi = c + minSpan / 2;
    }
    if (lo < 0) [lo, hi] = [0, Math.min(limit, hi - lo)];
    if (hi > limit) [lo, hi] = [Math.max(0, lo - (hi - limit)), limit];
    return [lo, hi];
  };
  [bx0, bx1] = grow(bx0, bx1, w);
  [by0, by1] = grow(by0, by1, pageH);
  return { x: bx0, y: by0, w: Math.max(1, bx1 - bx0), h: Math.max(1, by1 - by0) };
}

export function ReviewPlanCrop({ source, name, className = "" }: { source: PlanCropSource; name: string; className?: string }) {
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!source.box) return;
    let alive = true;
    setSize(null);
    setFailed(false);
    const img = new Image();
    img.onload = () => alive && setSize({ w: img.naturalWidth, h: img.naturalHeight });
    img.onerror = () => alive && setFailed(true);
    img.src = source.url;
    return () => {
      alive = false;
    };
  }, [source.url, source.box]);

  if (failed) return null;
  const frame = `relative block overflow-hidden rounded-xl border border-border bg-white ${className}`;
  const open = (
    <span className="pointer-events-none absolute right-2 top-2 flex h-8 w-8 items-center justify-center rounded-full bg-black/55 text-white">
      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
    </span>
  );

  if (!source.box) {
    return (
      <a href={source.url} target="_blank" rel="noreferrer noopener" className={frame}>
        <img src={source.url} alt={`Plan with ${name} highlighted`} className="block max-h-[420px] w-full object-contain" loading="lazy" />
        {open}
      </a>
    );
  }
  if (!size) return <div className={`${frame} aspect-[4/3] animate-pulse bg-white/80`} aria-hidden="true" />;

  const r = cropRect(source.box, size.w, pageHeight(size.w, size.h));
  return (
    // A tall crop gets narrower instead of taller than 460 px, so the frame keeps the crop's shape.
    <a
      href={source.url}
      target="_blank"
      rel="noreferrer noopener"
      className={`${frame} mx-auto`}
      style={{ aspectRatio: `${r.w} / ${r.h}`, width: `min(100%, ${Math.round((460 * r.w) / r.h)}px)` }}
      aria-label={`Plan with ${name} highlighted. Opens the whole page.`}
    >
      <img
        src={source.url}
        alt=""
        className="absolute max-w-none"
        style={{ width: `${(size.w / r.w) * 100}%`, left: `${(-r.x / r.w) * 100}%`, top: `${(-r.y / r.h) * 100}%` }}
        loading="lazy"
      />
      {open}
    </a>
  );
}
