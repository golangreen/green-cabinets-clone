// Price my plans drawings: public API.
//
// planSvg / elevationSvg build clean shop-style drawings from an AreaLayout (strings,
// no DOM needed). markPage / cropArea paint the customer's own plan pages on a canvas.

import type { AreaLayout } from "@plans/types.ts";
import { elevationDrawing, type ElevationOptions } from "./elevation";
import { planDrawing, type PlanOptions } from "./plan";

export { formatFtIn, formatIn, formatSize, plainLength } from "./format";
export { markPage, cropArea, boxToRect, cropRect, placeTags, tagSize, fadeGray, fitSize, kindColor, KIND_COLORS } from "./markup";
export type { Mark, NormBox, Rect, MarkPageOptions, CropOptions } from "./markup";
export { runLetter, runTitle, drawingTitle, materialNote, codeKey } from "./words";
export { planDrawing, type PlanOptions, type Drawing } from "./plan";
export { elevationDrawing, type ElevationOptions } from "./elevation";
export type { Theme } from "./svg";

/** Top-down plan of one area as an SVG string `width` px wide (height follows the drawing). */
export function planSvg(layout: AreaLayout, opts: PlanOptions = {}): string {
  return planDrawing(layout, opts).svg;
}

/** Front view of one run of an area as an SVG string `width` px wide. */
export function elevationSvg(layout: AreaLayout, runIndex: number, opts: ElevationOptions = {}): string {
  return elevationDrawing(layout, runIndex, opts).svg;
}

/** Size an SVG string declares (width and height attributes, else its viewBox). */
export function svgSize(svg: string): { w: number; h: number } {
  const head = svg.slice(0, 600);
  const w = Number(head.match(/\swidth="([\d.]+)"/)?.[1]);
  const h = Number(head.match(/\sheight="([\d.]+)"/)?.[1]);
  if (w > 0 && h > 0) return { w, h };
  const vb = head.match(/viewBox="[\d.\s-]*?([\d.]+)\s+([\d.]+)"/);
  return { w: Number(vb?.[1]) || 800, h: Number(vb?.[2]) || 600 };
}

/** Renders an SVG string to a PNG Blob `width` px wide (keeps the aspect ratio). */
export function svgToPng(svg: string, width: number): Promise<Blob> {
  const { w, h } = svgSize(svg);
  const outW = Math.max(1, Math.round(width));
  const outH = Math.max(1, Math.round((outW * h) / w));
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = outW;
        canvas.height = outH;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("No canvas");
        ctx.drawImage(img, 0, 0, outW, outH);
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not make the picture"))), "image/png");
      } catch (e) {
        reject(e);
      }
    };
    img.onerror = () => reject(new Error("Could not read the drawing"));
    // A data URL (not a blob URL) keeps the canvas readable in every browser.
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
}
