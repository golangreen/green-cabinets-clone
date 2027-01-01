// Price my plans: crisp plan and elevation drawings for one area, rebuilt from the spec.
// Dark drawings on screen, light ones on paper. SVG goes through <img> so drawing
// text can never run as markup on these private pages.
//
// Customers get plain words on the drawings (Sink, Drawers, Tall cabinet); the owner's
// review page asks for shop codes (SB33, DB24, TP242490) with labels="shop".
import { useMemo, useState } from "react";
import { Maximize2 } from "lucide-react";
import type { Area, ProjectSpec } from "@plans/types.ts";
import { layoutArea } from "@plans/layout.ts";
import { resolveMaterials } from "@plans/catalog.ts";
import { elevationSvg, planSvg, runTitle, svgSize } from "@/lib/plans/drawings";
import { DrawingViewer } from "./DrawingViewer";
import { useMedia } from "./ui";
import { useColumnWidth } from "./useColumnWidth";
import { roomName } from "./words";

export type DrawingLabels = "plain" | "shop";

const svgSrc = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

/**
 * Paper scale. Drawing text keeps its size (9 units at the smallest) and the drawing scales
 * to fit its width, so every drawing prints at the same scale: PRINT_DRAWING_WIDTH units
 * across the full text width of a letter page (7.4 in, 533 pt). The smallest text then
 * prints at 9 x 533 / 660 = 7.3 pt, never under 7 pt, whatever width a drawing is drawn at.
 */
export const PRINT_DRAWING_WIDTH = 660;
export const PRINT_IN_PER_UNIT = 7.4 / PRINT_DRAWING_WIDTH;
/**
 * The tallest a drawing prints, so two drawing cards share a page (the letter text area is
 * 9.95 in tall; each card adds a caption and a gap). A taller drawing is drawn narrower
 * instead of being shrunk, so its text stays 7.3 pt.
 */
export const PRINT_MAX_HEIGHT_IN = 4.4;
const PRINT_WIDTHS = [660, 600, 540, 490, 450, 410, 380, 350, 320];

/** The widest paper width (in drawing units) at which a drawing fits PRINT_MAX_HEIGHT_IN. */
export function fitPrintWidth(draw: (width: number) => string): { svg: string; width: number } {
  let last = { svg: "", width: PRINT_WIDTHS[PRINT_WIDTHS.length - 1] };
  for (const width of PRINT_WIDTHS) {
    const svg = draw(width);
    last = { svg, width };
    if (svgSize(svg).h * PRINT_IN_PER_UNIT <= PRINT_MAX_HEIGHT_IN) break;
  }
  return last;
}

interface Drawing {
  key: string;
  title: string;
  dark: string;
  /** Drawn narrower so the text stays readable on a phone. */
  narrow: string;
  /** Light, for paper. */
  light: string;
  /** Printed width in inches (the light drawing's width x PRINT_IN_PER_UNIT). */
  printIn: number;
  kind: "plan" | "elevation";
  /** Dark, drawn for a width on screen (its words keep their size). */
  make: (width: number) => string;
}

export function useAreaDrawings(spec: ProjectSpec, area: Area, labels: DrawingLabels = "plain"): Drawing[] {
  return useMemo(() => {
    try {
      const layout = layoutArea(area);
      const materials = resolveMaterials(spec, area);
      const out: Drawing[] = [];
      const paper = (draw: (width: number) => string) => {
        const fit = fitPrintWidth(draw);
        return { light: svgSrc(fit.svg), printIn: Math.round(fit.width * PRINT_IN_PER_UNIT * 100) / 100 };
      };
      if (area.kind !== "paneling" && layout.runs.length) {
        const make = (width: number) => planSvg(layout, { theme: "dark", width, area, title: false, labels });
        out.push({
          key: "plan",
          title: labels === "plain" ? "From above" : "Plan, seen from above",
          kind: "plan",
          make,
          dark: svgSrc(make(1000)),
          narrow: svgSrc(make(620)),
          ...paper((width) => planSvg(layout, { theme: "light", width, area, title: false, labels })),
        });
      }
      layout.runs.forEach((_, i) => {
        const make = (width: number) => elevationSvg(layout, i, { theme: "dark", materials, width, area, title: false, labels });
        out.push({
          key: `elev-${i}`,
          title: runTitle(layout, i),
          kind: "elevation",
          make,
          dark: svgSrc(make(1000)),
          narrow: svgSrc(make(620)),
          ...paper((width) => elevationSvg(layout, i, { theme: "light", materials, width, area, title: false, labels })),
        });
      });
      return out;
    } catch {
      return [];
    }
  }, [spec, area, labels]);
}

/** Before its column is measured. */
const FIRST_WIDTH = 360;

/**
 * The customer's drawings: each drawn for the width it has on screen, so its words can be read,
 * and a tap opens it on the whole screen. A phone shows the view from above and names the walls,
 * one tap away. Paper gets all of them, as AreaDrawings prints them.
 */
export function CustomerDrawings({ spec, area }: { spec: ProjectSpec; area: Area }) {
  const drawings = useAreaDrawings(spec, area, "plain");
  const phone = useMedia("(max-width: 639.98px)");
  const [ref, column] = useColumnWidth<HTMLDivElement>();
  const [big, setBig] = useState<string | null>(null);
  const width = column ? Math.max(260, Math.round((column - 24) / 10) * 10) : FIRST_WIDTH;
  const shown = useMemo(() => drawings.map((d, i) => (phone && i > 0 ? "" : svgSrc(d.make(width)))), [drawings, phone, width]);
  const items = useMemo(() => drawings.map((d) => ({ key: d.key, label: d.title, make: d.make })), [drawings]);
  if (!drawings.length) return null;
  return (
    <>
      <p className="mt-1 font-display text-[0.95rem] text-muted-foreground print:hidden">Tap a drawing to see it bigger.</p>
      <div ref={ref} className={`mt-4 grid grid-cols-1 items-start gap-3 sm:grid-cols-2 sm:gap-5 book:!grid-cols-1 print:mt-3 print:block ${drawings.length === 3 ? "lg:grid-cols-3" : ""}`}>
        {drawings.map((d, i) => (
          <figure key={d.key} className="pp-avoid pp-drawing overflow-hidden rounded-xl border border-border print:overflow-visible print:rounded-md">
            <button type="button" onClick={() => setBig(d.key)} aria-label={`${d.title}: see it bigger`} className="plan-press group block w-full p-3 text-left print:hidden">
              {shown[i] && <img src={shown[i]} alt={`${d.title} drawing`} className="mb-2 block h-auto w-full" decoding="async" />}
              <span className={`flex items-center justify-between gap-2 font-display text-[0.95rem] text-foreground ${shown[i] ? "" : "min-h-[24px]"}`}>
                {d.title}
                <Maximize2 className="h-4 w-4 shrink-0 text-muted-foreground group-hover:text-foreground" aria-hidden="true" />
              </span>
            </button>
            <PaperDrawing d={d} />
            <figcaption className="hidden border-t border-border px-2 py-1 font-display text-[7.5pt] uppercase tracking-[0.18em] text-muted-foreground print:block">{d.title}</figcaption>
          </figure>
        ))}
      </div>
      <DrawingViewer open={big !== null} onClose={() => setBig(null)} room={roomName(area)} items={items} start={big} picture />
    </>
  );
}

/** Exact paper size, so the drawing text prints at 7.3 pt (see PRINT_IN_PER_UNIT). */
const PaperDrawing = ({ d }: { d: Drawing }) => <img src={d.light} alt="" aria-hidden="true" className="pp-print-drawing hidden h-auto print:block" style={{ width: `${d.printIn}in` }} />;

/**
 * On screen: a plan with one elevation side by side, bigger rooms with the plan across the
 * top. On paper: one drawing per row at the paper scale, two drawing cards to a page.
 */
export function AreaDrawings({ spec, area, compact = false, labels = "plain" }: { spec: ProjectSpec; area: Area; compact?: boolean; labels?: DrawingLabels }) {
  const drawings = useAreaDrawings(spec, area, labels);
  if (!drawings.length) return null;
  const plan = drawings.find((d) => d.kind === "plan");
  const elevations = drawings.filter((d) => d.kind === "elevation");
  if (drawings.length <= 2) {
    return (
      <div className="grid gap-4 sm:gap-5 md:grid-cols-2 print:block">
        {drawings.map((d) => (
          <DrawingFigure key={d.key} d={d} compact={compact} />
        ))}
      </div>
    );
  }
  return (
    <div className="grid gap-4 sm:gap-5 print:block">
      {plan && <DrawingFigure d={plan} compact={compact} />}
      <div className="grid gap-4 sm:gap-5 md:grid-cols-2 print:block">
        {elevations.map((d) => (
          <DrawingFigure key={d.key} d={d} compact={compact} />
        ))}
      </div>
    </div>
  );
}

function DrawingFigure({ d, compact }: { d: Drawing; compact: boolean }) {
  return (
    <figure className={`pp-avoid pp-drawing overflow-hidden rounded-xl border border-border print:overflow-visible print:rounded-md ${d.kind === "plan" ? "pp-drawing-plan" : "pp-drawing-elev"}`}>
      <picture className="print:hidden">
        <source media="(max-width: 640px)" srcSet={d.narrow} />
        <img src={d.dark} alt={`${d.title} drawing`} className={`mx-auto block h-auto w-full object-contain ${compact ? "max-h-[340px]" : "max-h-[640px]"}`} loading="lazy" decoding="async" />
      </picture>
      <PaperDrawing d={d} />
      <figcaption className="border-t border-border px-4 py-2.5 font-display text-xs uppercase tracking-[0.18em] text-muted-foreground print:px-2 print:py-1 print:text-[7.5pt]">
        {d.title}
      </figcaption>
    </figure>
  );
}
