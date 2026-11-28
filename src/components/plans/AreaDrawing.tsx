// A small live plan drawing of one room, from the drawing module. Customer
// words only (never shop codes), drawn at the size it is shown so its words
// keep a readable size.
import { memo, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Area } from "@plans/types.ts";
import { layoutArea } from "@plans/layout.ts";
import { planSvg, type PlanOptions } from "@/lib/plans/drawings";
import { cn } from "@/lib/utils";

/** Customer drawings: plain words ("Sink", "Drawers 21 in"), never codes like SB36. */
export const CUSTOMER_LABELS = { labels: "plain" } as const;

/** The short word a drawing uses when "Dishwasher" does not fit. */
export function hasShortWords(svg: string): boolean {
  return />DW</.test(svg);
}

/** A drawing whose text is at its own size inside a box (text keeps its size, the drawing scales). */
export function fitPlanSvg(area: Area, box: { w: number; h: number } | null): string {
  const layout = layoutArea(area);
  const opts = { theme: "dark", area, title: false, legend: false, ...CUSTOMER_LABELS } as PlanOptions;
  if (!box || box.w < 1) return planSvg(layout, { ...opts, width: 640 });
  const w = Math.max(200, Math.round(box.w));
  const svg = planSvg(layout, { ...opts, width: w });
  const vb = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg);
  if (!vb || box.h < 1) return svg;
  const sw = Number(vb[1]);
  const sh = Number(vb[2]);
  if (!(sh > box.h * 1.02)) return svg;
  // Too tall for the box: draw it narrower, so it fits with its words still full size.
  const w2 = Math.max(200, Math.round((sw * box.h) / sh));
  return w2 < w ? planSvg(layout, { ...opts, width: w2 }) : svg;
}

/** Room kept under the drawing for "DW is the dishwasher", so showing it never resizes the drawing. */
const CAPTION_PX = 18;

function AreaDrawingInner({ area, className, label }: { area: Area; className?: string; label?: string }) {
  // The outer box has a fixed size (its className); the drawing fits it, less the caption line.
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => {
      const r = el.getBoundingClientRect();
      if (r.width < 1) return;
      setBox((b) => (b && Math.abs(b.w - r.width) < 4 && Math.abs(b.h - r.height) < 4 ? b : { w: r.width, h: r.height }));
    };
    read();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const svg = useMemo(() => {
    try {
      return fitPlanSvg(area, box ? { w: box.w, h: Math.max(0, box.h - CAPTION_PX) } : null);
    } catch {
      return "";
    }
  }, [area, box]);
  const short = svg ? hasShortWords(svg) : false;
  return (
    <div ref={ref} className={cn("flex flex-col", className)}>
      <div
        role="img"
        aria-label={label || `Plan drawing of the ${area.name.toLowerCase()}`}
        className="plan-svg min-h-0 w-full flex-1"
        // The SVG comes from our own drawing code, built from numbers only.
        dangerouslySetInnerHTML={{ __html: svg }}
      />
      {short && <p className="mt-1 text-center font-display text-[0.75rem] text-stone">DW is the dishwasher</p>}
    </div>
  );
}

export const AreaDrawing = memo(AreaDrawingInner);
export default AreaDrawing;
