// Price my plans: one room of the customer's proposal.
import { useMemo, useState, type CSSProperties } from "react";
import { AlertCircle, Check, Lightbulb } from "lucide-react";
import type { Area, ProjectSpec } from "@plans/types.ts";
import { layoutArea } from "@plans/layout.ts";
import { AREA_WORDS, resolveMaterials } from "@plans/catalog.ts";
import { CLOSE_WORDS, customerChecks, exactColors, leftOutOf } from "./describe";
import { SHOT_POSITION, areaFacts, copiesOf, materialRows, pictureFor, type PictureShape, type RoomImages, type Shot } from "./ProposalFormat";
import { MaterialsList } from "./ProposalMaterials";
import { CustomerDrawings } from "./ProposalDrawings";
import { Part } from "./ProposalParts";
import { BOOK, STACK, useMedia } from "./ui";
import { roomName } from "./words";

export type { RoomImages } from "./ProposalFormat";

interface Props {
  index: number;
  area: Area;
  spec: ProjectSpec;
  priceLabel: string;
  /** Empty when the job is priced by hand. */
  price: string;
  images: RoomImages;
  /** What we do about the sizes ("We confirm every size when we measure."). */
  sizeWords: string;
}

function Picture({ shot, shape, alt, className }: { shot: { url: string; shapes?: Shot["shapes"] }; shape: PictureShape; alt: string; className?: string }) {
  const [ok, setOk] = useState(true);
  const pic = pictureFor(shot, shape);
  if (!ok) return null;
  // A capture made in this shape fits as is; anything else is aimed a little low, at the cabinets.
  const style: CSSProperties = { objectPosition: pic.exact ? "50% 50%" : SHOT_POSITION };
  return <img src={pic.src} alt={alt} className={className} style={style} loading="lazy" decoding="async" onError={() => setOk(false)} />;
}

/** The picture buttons, in the words of the design step. */
const VIEW_BUTTONS: Record<string, string> = { "3D view": "Angle", "3D, straight on": "Front", "3D, from above": "From above", "Photo look, straight on": "Photo, front" };

export interface LayoutNotesData {
  good: string[];
  /** What is tight, in the same words as the design step; we talk it through at the measure. */
  open: string[];
  intro: string;
}

/** Kitchen notes for the customer: what the plan does well, and what is still tight. It only claims what is true. */
export function layoutNotes(area: Area): LayoutNotesData {
  const none = { good: [], open: [], intro: "" };
  if (area.kind !== "kitchen") return none;
  try {
    const layout = layoutArea(area);
    const { good, fixes } = customerChecks(layout.checks, leftOutOf(area, layout));
    return {
      good: good.filter((t) => !/\d\.\d/.test(t)),
      open: fixes,
      intro: fixes.length ? "What works well in this kitchen." : "Your kitchen follows the planning guidelines designers use.",
    };
  } catch {
    return none;
  }
}

export function ProposalRoom({ index, area, spec, priceLabel, price, images, sizeWords }: Props) {
  const facts = areaFacts(area);
  const rows = materialRows(spec, area);
  const notes = useMemo(() => layoutNotes(area), [area]);
  const hasNotes = notes.good.length + notes.open.length > 0;
  const hero = images.hero;
  const heroIsPhoto = hero?.kind === "photo";
  const exact = exactColors(resolveMaterials(spec, area), area.kind);
  const views = images.more.slice(0, 3);
  // One extra view sits beside the materials, so no half-empty row is left.
  const pair = views.length === 1;
  // On a phone and a folding phone the other views take the place of the big picture, one tap away.
  const small = useMedia(`(max-width: 639.98px), ${BOOK}, ${STACK}`);
  const [view, setView] = useState("");
  const other = small ? views.find((v) => v.key === view) : undefined;
  const num = String(index + 1).padStart(2, "0");
  const copies = copiesOf(area);

  return (
    <section aria-labelledby={`room-${area.id}`} className="pp-page-before scroll-mt-24 border-t border-border pt-10 first:border-t-0 first:pt-0 sm:pt-16 sm:first:pt-0 book:!pt-6 print:border-0 print:pt-0">
      {/* A folding phone open sideways: the room on the left page, what is in it on the right. */}
      <div className="book:grid book:grid-cols-2 book:items-start book:gap-x-10 print:block">
        <div className="book:sticky book:top-20">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between book:!flex-col book:!items-start book:!gap-2 print:flex-row print:items-end">
            <div className="min-w-0">
              <p className="lux-eyebrow pp-num">
                {num} &middot; {AREA_WORDS[area.kind]?.one || "Room"}
              </p>
              <h2 id={`room-${area.id}`} tabIndex={-1} className="outline-none lux-display mt-3 text-[clamp(2.1rem,4.6vw,3.4rem)] text-foreground book:!mt-1 book:!text-[2rem] print:text-[26pt]">
                {roomName(area)}
              </h2>
              <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 font-display text-[0.95rem] text-muted-foreground book:!mt-1 print:text-[9pt]">
                {facts.map((f) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
            </div>
            {price && (
              <div className="shrink-0 sm:text-right book:!text-left print:text-right">
                <p className="font-display text-[0.7rem] uppercase tracking-[0.18em] text-muted-foreground">
                  {priceLabel}
                  {copies > 1 ? `, all ${copies}` : ""}
                </p>
                <p className="pp-num mt-1 font-lux text-[1.9rem] leading-none text-foreground book:!text-[1.5rem] print:text-[18pt]">{price}</p>
              </div>
            )}
          </div>

          {hero && (
            <figure className="pp-avoid mt-6 sm:mt-8 book:!mt-3 print:mt-3">
              <div className="overflow-hidden rounded-2xl border border-border bg-foreground/[0.03] print:overflow-visible print:rounded-none print:border-0 print:bg-transparent">
                <Picture shot={hero} shape="hero" alt={`${area.name}, ${heroIsPhoto ? "photo rendering" : "3D view"}`} className={`pp-room-hero block aspect-[16/10] w-full object-cover ${other ? "hidden print:block" : ""}`} />
                {other && <Picture key={other.key} shot={other} shape="hero" alt={`${area.name}, ${other.title}`} className="block aspect-[16/10] w-full object-cover print:hidden" />}
              </div>
              {small && views.length > 0 && (
                <div role="group" aria-label="Pictures" className="mt-3 flex flex-wrap gap-2 print:hidden">
                  {[{ key: "", title: heroIsPhoto ? "Photo look" : "3D view" }, ...views].map((v) => (
                    <button
                      key={v.key}
                      type="button"
                      aria-pressed={(other?.key ?? "") === v.key}
                      onClick={() => setView(v.key)}
                      className={`plan-press min-h-[44px] rounded-full border px-4 font-display text-[0.92rem] ${(other?.key ?? "") === v.key ? "border-foreground bg-foreground text-background" : "border-foreground/25 text-foreground/90"}`}
                    >
                      {VIEW_BUTTONS[v.title] || v.title}
                    </button>
                  ))}
                </div>
              )}
              <figcaption className="mt-3 font-display text-[0.9rem] text-muted-foreground book:!mt-2 print:mt-1.5 print:text-center print:text-[8pt]">
                {heroIsPhoto
                  ? exact
                    ? "Photo look, made from your 3D design and the real finish photos. Your built room follows the approved drawings."
                    : `Photo look, made from your 3D design. ${CLOSE_WORDS} Your built room follows the approved drawings.`
                  : exact
                    ? "3D view in the exact materials you picked."
                    : `3D view of what you picked. ${CLOSE_WORDS}`}
              </figcaption>
            </figure>
          )}
        </div>

        <div>
          {!small && views.length > 1 && (
            <div className={`mt-5 grid gap-3 sm:gap-4 print:hidden ${views.length === 2 ? "grid-cols-2" : "grid-cols-2 sm:grid-cols-3"}`}>
              {views.map((v, i) => (
                <figure key={v.key} className={`pp-avoid ${views.length === 3 && i === 2 ? "col-span-2 sm:col-span-1" : ""}`}>
                  <div className="overflow-hidden rounded-xl border border-border bg-foreground/[0.03]">
                    <Picture shot={v} shape="tile" alt={`${area.name}, ${v.title}`} className="pp-room-thumb block aspect-[4/3] w-full object-cover" />
                  </div>
                  <figcaption className="mt-2 font-display text-[0.85rem] text-muted-foreground">{v.title}</figcaption>
                </figure>
              ))}
            </div>
          )}

          <div className={`mt-8 grid gap-8 sm:mt-10 sm:gap-10 book:!mt-0 book:!grid-cols-1 print:mt-5 print:block ${pair && !small ? "md:grid-cols-2 md:items-start" : ""}`}>
            {pair && !small && (
              <figure className="pp-avoid print:hidden">
                <div className="overflow-hidden rounded-xl border border-border bg-foreground/[0.03]">
                  <Picture shot={views[0]} shape="tile" alt={`${area.name}, ${views[0].title}`} className="pp-room-thumb block aspect-[4/3] w-full object-cover" />
                </div>
                <figcaption className="mt-2 font-display text-[0.85rem] text-muted-foreground">{views[0].title}</figcaption>
              </figure>
            )}
            <div>
              <h3 className="font-display text-[0.72rem] uppercase tracking-[0.2em] text-primary">Materials</h3>
              <div className="mt-5 book:!mt-3 book:[&>ul]:!grid-cols-1 print:mt-3">
                <MaterialsList rows={rows} columns={pair && !small ? 1 : 2} printColumns={2} />
              </div>
              {area.check && (
                <p className="pp-avoid mt-6 flex gap-3 rounded-xl border border-primary/40 bg-primary/[0.07] px-4 py-3 font-display text-[0.95rem] leading-snug text-foreground print:text-[8.5pt]">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                  <span>
                    {area.check} {sizeWords}
                  </span>
                </p>
              )}
              {!images.plan && hasNotes && <LayoutNotes notes={notes} className="mt-8 print:mt-4" />}
            </div>
          </div>

          {images.plan && (
            <div className={`mt-10 grid gap-10 book:!grid-cols-1 print:mt-5 print:grid-cols-2 print:gap-6 ${hasNotes ? "md:grid-cols-2" : ""}`}>
              <figure className="pp-avoid">
                <h3 className="font-display text-[0.72rem] uppercase tracking-[0.2em] text-primary">On your plan</h3>
                <div className="mt-5 overflow-hidden rounded-xl border border-border bg-white print:mt-3 print:rounded-md">
                  <img src={images.plan} alt={`Your plan with the ${area.name.toLowerCase()} highlighted`} className="pp-print-crop block h-auto max-h-[520px] w-full object-contain" loading="lazy" decoding="async" />
                </div>
                <figcaption className="mt-2 font-display text-[0.9rem] text-muted-foreground print:text-[7.5pt]">Your plan, with this room highlighted where we found it.</figcaption>
              </figure>
              {hasNotes && <LayoutNotes notes={notes} />}
            </div>
          )}

          <div className="pp-drawings mt-8 sm:mt-10 print:mt-5">
            <h3 className="font-display text-[0.72rem] uppercase tracking-[0.2em] text-primary">Drawings</h3>
            <CustomerDrawings spec={spec} area={area} />
          </div>
        </div>
      </div>
    </section>
  );
}

function LayoutNotes({ notes, className = "" }: { notes: LayoutNotesData; className?: string }) {
  const list = "mt-4 grid gap-2 font-display text-[0.95rem] text-foreground/90 print:mt-2 print:grid-cols-2 print:gap-x-6 print:gap-y-1 print:text-[8.5pt]";
  return (
    <Part title="Planned with care" className={className}>
      {notes.good.length > 0 && (
        <>
          <p className="mt-2 font-display text-[0.95rem] text-muted-foreground print:text-[8pt]">{notes.intro}</p>
          <ul className={list}>
            {notes.good.map((t) => (
              <li key={t} className="flex gap-2.5">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                <span>{t}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {notes.open.length > 0 && (
        <>
          <p className="mt-5 font-display text-[0.95rem] text-muted-foreground print:mt-3 print:text-[8pt]">What we will work out with you when we measure.</p>
          <ul className={list}>
            {notes.open.map((t) => (
              <li key={t} className="flex gap-2.5">
                <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                <span>{t}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Part>
  );
}
