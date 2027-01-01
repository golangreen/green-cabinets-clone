// Step 4: your design. Every room in 3D, its drawings, its materials and
// price; the total, what is included, how payment works.
import { useEffect, useId, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { Check, Lightbulb, Maximize2, Minus, Rotate3d } from "lucide-react";
import type { Area, AreaKind, AreaLayout, CustomerPrice, HardwareStyle, LeftOut, Materials } from "@plans/types.ts";
import { hasCounter, resolveMaterials } from "@plans/catalog.ts";
import { layoutArea } from "@plans/layout.ts";
import { lookupFinish } from "@/lib/plans/finishLookup";
import { usePlanFlow } from "@/lib/plans/store";
import { cn } from "@/lib/utils";
import { paymentSchedule } from "@plans/sell.ts";
import { elevationSvg, planSvg, runTitle, type ElevationOptions, type PlanOptions } from "@/lib/plans/drawings";
import { CUSTOMER_LABELS } from "./AreaDrawing";
import { useRoomShots } from "./captures";
import {
  CABINETS_ONLY_WORDS,
  CLOSE_WORDS,
  DOOR_WORDS,
  EXACT_WORDS,
  HARDWARE_WORDS,
  customerChecks,
  exactColors,
  formatMoney,
  formatRange,
  groupWords,
  includedFor,
  leftOutOf,
  stoneNote,
} from "./describe";
import { DrawingViewer } from "./DrawingViewer";
import { DoorDrawing, HandleDrawing, SwatchImage } from "./MaterialPickers";
import { HARDWARE_STYLES } from "@plans/catalog.ts";
import { Preview3D } from "./Preview3D";
import { HAND_PRICED_TITLE, PriceLine } from "./PriceLine";
import { usePrice } from "./price";
import { ActionBar, BackButton, ResponsiveSheet, StepHeading } from "./ui";

/** Customer drawings: plain words, never cabinet codes. */
const PLAIN = CUSTOMER_LABELS;

export function DesignStep({ focus }: { focus: boolean }) {
  const spec = usePlanFlow((s) => s.spec);
  const role = usePlanFlow((s) => s.contact.role);
  const goTo = usePlanFlow((s) => s.goTo);
  const { price, failed, retry } = usePrice(spec);
  const [turn, setTurn] = useState<Area | null>(null);
  const hand = Boolean(price?.handPriced);
  // Is a countertop part of this job? Rooms that never have one do not count.
  const counters = spec.areas.filter((a) => hasCounter(a.kind)).map((a) => resolveMaterials(spec, a).counter);
  const counter = !counters.length ? undefined : counters.some((c) => c !== "none" && c !== "own") ? "picked" : "none";
  const kinds = spec.areas.map((a) => a.kind);
  const hardware = spec.areas.filter((a) => a.kind !== "paneling").map((a) => resolveMaterials(spec, a).hardware);

  return (
    <div className="plan-pages">
      <StepHeading
        focus={focus}
        className="plan-left-head plan-head-tight"
        title="Your design"
        lede="Here is everything we will price. Look it over, then send it to us for your final price."
      />

      <div className="plan-wide space-y-6">
        {spec.areas.map((a) => (
          <RoomSection key={a.id} area={a} materials={resolveMaterials(spec, a)} price={price} hand={hand} onTurn={() => setTurn(a)} />
        ))}
      </div>

      <div className="plan-wide">
        <TotalBlock price={price} failed={failed} retry={retry} role={role || "homeowner"} counter={counter} kinds={kinds} hardware={hardware} stone={counters.map(stoneNote).find(Boolean) || ""} />
      </div>

      <ActionBar wide className="plan-bar-wide" top={<PriceLine price={price} failed={failed} retry={retry} row />}>
        <BackButton onClick={() => goTo("materials")} to="to materials" />
        <PriceLine price={price} failed={failed} retry={retry} className="plan-bar-price hidden flex-1 px-1 sm:block" />
        <button type="button" onClick={() => goTo("send")} className="plan-next lux-btn !min-h-[52px] flex-1 !px-5 sm:flex-none sm:min-w-[260px]">
          Get my final price
        </button>
      </ActionBar>

      <ResponsiveSheet open={Boolean(turn)} onOpenChange={(o) => !o && setTurn(null)} title={turn ? turn.name : ""} description="Drag to turn it, or use the buttons." wide>
        {turn && <Preview3D area={turn} materials={resolveMaterials(spec, turn)} className="h-[56svh] max-h-[560px]" />}
      </ResponsiveSheet>
    </div>
  );
}

export default DesignStep;

// ------------------------------------------------------------ one room

function RoomSection({ area, materials, price, hand, onTurn }: { area: Area; materials: Materials; price: CustomerPrice | null; hand: boolean; onTurn: () => void }) {
  const titleId = useId();
  const range = price?.areas.find((p) => p.areaId === area.id);
  const layout = useMemo(() => layoutArea(area), [area]);
  return (
    <section aria-labelledby={titleId} className="overflow-hidden rounded-3xl border border-white/10 bg-ink">
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1 px-5 pt-5 sm:px-7 sm:pt-7">
        <h3 id={titleId} className="font-lux text-[1.9rem] leading-tight text-ivory sm:text-[2.2rem]">
          {area.name}
        </h3>
        {!hand && <p className="plan-figures font-display text-[0.98rem] text-ivory/85">{range ? formatRange(range) : <span className="text-stone">Pricing</span>}</p>}
      </div>

      <div className="plan-split mt-4 grid gap-4 px-5 sm:px-7 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Shots area={area} materials={materials} onTurn={onTurn} />
        <MaterialList area={area} materials={materials} />
      </div>

      <Drawings layout={layout} materials={materials} area={area} />

      {area.kind === "kitchen" && layout.checks.length > 0 && <Guidance checks={layout.checks} leftOut={leftOutOf(area, layout)} />}
      <div className="h-5 sm:h-7" />
    </section>
  );
}

function Shots({ area, materials, onTurn }: { area: Area; materials: Materials; onTurn: () => void }) {
  const { shots, failed } = useRoomShots(area, materials);
  const [view, setView] = useState<"angle" | "front">("angle");
  const url = shots ? (view === "angle" ? shots.angleUrl : shots.frontUrl) : null;
  return (
    <div>
      <div className="relative aspect-[16/10] overflow-hidden rounded-2xl border border-white/10 bg-[#141210]">
        {url ? (
          <img
            src={url}
            alt={`3D view of the ${area.name.toLowerCase()} in the materials you picked, ${view === "angle" ? "from an angle" : "from the front"}`}
            className="h-full w-full object-cover"
          />
        ) : failed ? (
          <p className="absolute inset-0 flex items-center justify-center p-6 text-center font-display text-sm text-ivory/60">
            The 3D picture could not be made on this device. We make one for you.
          </p>
        ) : (
          <div className="plan-shimmer absolute inset-0 !rounded-none" aria-hidden="true" />
        )}
        <span className="absolute left-3 top-3 rounded-full bg-ink/80 px-3 py-1 font-display text-sm text-ivory">
          {exactColors(materials, area.kind) ? EXACT_WORDS : CLOSE_WORDS}
        </span>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {(["angle", "front"] as const).map((v) => (
          <button
            key={v}
            type="button"
            aria-pressed={view === v}
            onClick={() => setView(v)}
            className={cn(
              "plan-press min-h-[44px] min-w-[64px] rounded-full border px-4 font-display text-[0.88rem]",
              view === v ? "border-ivory bg-ivory text-ink" : "border-white/20 text-ivory/80",
            )}
          >
            {v === "angle" ? "Angle" : "Front"}
          </button>
        ))}
        <button
          type="button"
          onClick={onTurn}
          className="plan-press ml-auto inline-flex min-h-[44px] items-center gap-2 rounded-full px-3 font-display text-[0.88rem] text-ivory/85 hover:text-ivory"
        >
          <Rotate3d className="h-4 w-4 text-brass" aria-hidden="true" />
          Turn it around
        </button>
      </div>
    </div>
  );
}

function MaterialList({ area, materials }: { area: Area; materials: Materials }) {
  const finish = lookupFinish(materials.finish);
  const counter = materials.counter !== "none" && materials.counter !== "own" ? lookupFinish(materials.counter) : undefined;
  const hw = HARDWARE_STYLES.find((h) => h.id === materials.hardware);
  const rows: Array<{ k: string; v: string; sub?: string; swatch?: ReturnType<typeof lookupFinish>; icon?: ReactNode }> = [
    { k: "Doors", v: DOOR_WORDS[materials.door], icon: <DoorDrawing style={materials.door} className="h-11 w-8" /> },
    { k: "Finish", v: finish?.name || "Finish", sub: finish ? (finish.brand === "Paint" ? "Painted" : `${finish.brand} · ${finish.tierWords}`) : undefined, swatch: finish },
  ];
  if (hasCounter(area.kind))
    rows.push({
      k: "Countertop",
      v: counter ? counter.name : materials.counter === "own" ? "Your own countertop" : "No countertop",
      sub: counter ? "Raphael Stone" : undefined,
      swatch: counter,
    });
  if (area.kind !== "paneling")
    rows.push({ k: "Handles", v: HARDWARE_WORDS[materials.hardware], icon: <HandleDrawing id={materials.hardware} hex={hw?.hex || "#B58A4C"} className="h-8 w-11" /> });
  return (
    <dl className="divide-y divide-white/10 self-start rounded-2xl border border-white/10">
      {rows.map((r) => (
        <div key={r.k} className="flex items-center gap-3 px-4 py-3">
          {r.swatch ? (
            <SwatchImage info={r.swatch} className="h-11 w-11 shrink-0 rounded-lg" size={88} />
          ) : (
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-white/[0.04]" aria-hidden="true">
              {r.icon}
            </span>
          )}
          <div className="min-w-0">
            <dt className="font-display text-[0.74rem] uppercase tracking-[0.16em] text-stone">{r.k}</dt>
            <dd className="truncate font-display text-[0.96rem] text-ivory">{r.v}</dd>
            {r.sub && <dd className="truncate font-display text-[0.8rem] text-stone">{r.sub}</dd>}
          </div>
        </div>
      ))}
    </dl>
  );
}

/** Width of one column of a grid, following resizes and folds (0 before it is laid out). */
function useColumnWidth<T extends HTMLElement>(): [RefObject<T>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setW(Math.round(parseFloat(window.getComputedStyle(el).gridTemplateColumns) || el.getBoundingClientRect().width));
    read();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

type DrawingItem = { key: string; label: string; make: (width: number) => string };

function Drawings({ layout, materials, area }: { layout: AreaLayout; materials: Materials; area: Area }) {
  const [listRef, listW] = useColumnWidth<HTMLUListElement>();
  const [big, setBig] = useState<{ label: string; svg: string } | null>(null);
  const items = useMemo(() => {
    const out: DrawingItem[] = [{ key: "plan", label: "From above", make: (width) => planSvg(layout, { theme: "dark", width, area, title: false, ...PLAIN } as PlanOptions) }];
    layout.runs.forEach((r, i) =>
      out.push({
        key: r.id,
        label: runTitle(layout, i),
        make: (width) => elevationSvg(layout, i, { theme: "dark", materials, width, area, title: false, ...PLAIN } as ElevationOptions),
      }),
    );
    return out;
  }, [layout, materials, area]);

  // Drawn at the size they are shown, so their words keep a readable size: full width on phones.
  const itemW = listW ? Math.max(260, Math.round((listW - 24) / 10) * 10) : 0;
  const svgs = useMemo(() => {
    if (!itemW) return [];
    return items
      .map((d) => {
        try {
          return { key: d.key, label: d.label, svg: d.make(itemW), make: d.make };
        } catch {
          return null;
        }
      })
      .filter(Boolean) as Array<{ key: string; label: string; svg: string; make: DrawingItem["make"] }>;
  }, [items, itemW]);

  const name = area.name;
  return (
    <div className="mt-6">
      <h4 className="px-5 font-display text-[0.74rem] uppercase tracking-[0.18em] text-stone sm:px-7">Drawings</h4>
      <p className="mt-1 px-5 font-display text-[0.85rem] text-stone sm:px-7">
        {/* a drawing that shortens "Dishwasher" to "DW" carries its own key */}
        Tap a drawing to see it bigger.
      </p>
      <ul
        ref={listRef}
        className="plan-halves mt-3 grid grid-cols-1 items-start gap-3 px-5 sm:grid-cols-2 sm:px-7 lg:grid-cols-3"
        aria-label={`Drawings of the ${name.toLowerCase()}`}
      >
        {svgs.map((d) => (
          <li key={d.key}>
            <button
              type="button"
              onClick={() => {
                const w = Math.min(1100, Math.max(320, (typeof window !== "undefined" ? window.innerWidth : 800) - 24));
                let svg = d.svg;
                try {
                  svg = d.make(Math.round(w));
                } catch {
                  /* keep the small one */
                }
                // "Kitchen, from above", "Closet, wall A": only the first letter drops, the wall letter stays
                setBig({ label: `${name}, ${d.label.charAt(0).toLowerCase()}${d.label.slice(1)}`, svg });
              }}
              className="plan-press group block w-full rounded-2xl border border-white/10 bg-[#141311] p-3 text-left hover:border-white/30"
              aria-label={`${d.label}: see it bigger`}
            >
              <div role="img" aria-label={`${d.label} drawing with sizes`} className="plan-svg" dangerouslySetInnerHTML={{ __html: d.svg }} />
              <span className="mt-2 flex items-center justify-between gap-2 font-display text-[0.86rem] text-ivory/80">
                {d.label}
                <Maximize2 className="h-4 w-4 shrink-0 text-ivory/50 group-hover:text-ivory" aria-hidden="true" />
              </span>
            </button>
          </li>
        ))}
        {!svgs.length && <li className="plan-shimmer h-48 rounded-2xl" aria-hidden="true" />}
      </ul>
      <DrawingViewer open={Boolean(big)} onClose={() => setBig(null)} title={big?.label || ""} svg={big?.svg || ""} />
    </div>
  );
}

/** Kitchen planning in plain words: what works, and what we will suggest. */
function Guidance({ checks, leftOut }: { checks: AreaLayout["checks"]; leftOut: LeftOut[] }) {
  const { good, fixes, closing } = customerChecks(checks, leftOut);
  const id = useId();
  return (
    <section aria-labelledby={id} className="mx-5 mt-5 rounded-2xl border border-white/10 px-4 py-4 sm:mx-7 sm:px-5">
      <h4 id={id} className="font-display text-[0.95rem] font-medium text-ivory">
        Kitchen planning
      </h4>
      {good.length > 0 && (
        <ul className="mt-3 space-y-2">
          {good.map((t) => (
            <li key={t} className="flex gap-3 font-display text-[0.92rem] text-ivory/85">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-brass" aria-hidden="true" />
              {t}
            </li>
          ))}
        </ul>
      )}
      {fixes.length > 0 && (
        <ul className="mt-3 space-y-2 border-t border-white/10 pt-3">
          {fixes.map((t) => (
            <li key={t} className="flex gap-3 font-display text-[0.92rem] text-ivory/85">
              <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-brass" aria-hidden="true" />
              {t}
            </li>
          ))}
        </ul>
      )}
      {closing && <p className="mt-3 font-display text-[0.92rem] text-stone">{closing}</p>}
    </section>
  );
}

// ------------------------------------------------------------ total

function TotalBlock({
  price,
  failed,
  retry,
  role,
  counter,
  kinds,
  hardware,
  stone,
}: {
  price: CustomerPrice | null;
  failed: boolean;
  retry: () => void;
  role: "homeowner" | "designer" | "contractor";
  counter?: "picked" | "none";
  kinds: AreaKind[];
  hardware: HardwareStyle[];
  /** What to know about the price of the stone picked, or "". */
  stone: string;
}) {
  const hand = price?.handPriced;
  const install = price?.install?.included !== false;
  const schedule = useMemo(() => (price ? paymentSchedule(role, price.total.mid || 0, install) : []), [price, role, install]);
  const lists = includedFor(install, counter, kinds);
  const groups = price?.groups || [];
  return (
    <section aria-labelledby="design-total" className="plan-halves-in mt-8 rounded-3xl border border-brass/30 bg-ink p-5 sm:p-8">
      <div>
        <h3 id="design-total" className="lux-eyebrow">
          {hand ? "Your price" : "Your estimate"}
        </h3>
        {hand ? (
          <>
            <p className="mt-3 font-lux text-[1.9rem] leading-tight text-ivory sm:text-[2.4rem]">{HAND_PRICED_TITLE}</p>
            <p className="mt-2 max-w-xl font-display text-[0.95rem] text-ivory/75">{hand.reason} We check every size by hand and send your price within 1 business day.</p>
          </>
        ) : (
          <>
            <div className="mt-3">
              <PriceLine
                price={price}
                failed={failed}
                retry={retry}
                label={(price?.areas.length ?? 0) > 1 ? "All rooms" : ""}
                className="[&>p:last-child]:text-[2.2rem] sm:[&>p:last-child]:text-[2.8rem]"
              />
            </div>
            <p className="mt-2 max-w-xl font-display text-[0.95rem] text-ivory/75">
              This is a range from our real prices. We check every size by hand and send your final price within 1 business day.
            </p>
            {groups.length > 1 && (
              <dl className="mt-5 divide-y divide-white/10 rounded-2xl border border-white/10">
                {groups.map((g) => (
                  <div key={g.id} className="flex flex-wrap items-baseline justify-between gap-x-4 px-4 py-3 font-display text-[0.95rem]">
                    <dt className="text-ivory/85">{groupWords(g.id, hardware)}</dt>
                    <dd className="plan-figures text-ivory">{formatRange(g)}</dd>
                  </div>
                ))}
              </dl>
            )}
            {stone && <p className="mt-3 max-w-xl font-display text-[0.95rem] text-ivory/75 [text-wrap:balance]">{stone}</p>}
            <p className="mt-3 font-display text-sm text-stone">{CABINETS_ONLY_WORDS}</p>
          </>
        )}
      </div>

      <div className="plan-half mt-7">
        <div className="grid gap-6 sm:grid-cols-2">
          <div>
            <h4 className="font-display text-[0.95rem] font-medium text-ivory">Included</h4>
            <ul className="mt-3 space-y-2">
              {lists.included.map((t) => (
                <li key={t} className="flex items-center gap-3 font-display text-[0.95rem] text-ivory/85">
                  <Check className="h-4 w-4 shrink-0 text-brass" aria-hidden="true" /> {t}
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h4 className="font-display text-[0.95rem] font-medium text-ivory">Not included</h4>
            <ul className="mt-3 space-y-2">
              {lists.notIncluded.map((t) => (
                <li key={t} className="flex items-center gap-3 font-display text-[0.95rem] text-ivory/70">
                  <Minus className="h-4 w-4 shrink-0 text-stone" aria-hidden="true" /> {t}
                </li>
              ))}
            </ul>
          </div>
        </div>

        {schedule.length > 0 && (
          <div className="mt-8">
            <h4 className="font-display text-[0.95rem] font-medium text-ivory">How you pay</h4>
            <ol className="mt-3 divide-y divide-white/10 rounded-2xl border border-white/10">
              {schedule.map((p) => (
                <li key={p.label} className="flex items-center gap-x-4 px-4 py-3 max-[359px]:flex-wrap">
                  <span className="plan-figures w-12 shrink-0 font-lux text-[1.4rem] text-brass">{p.pct}%</span>
                  <span className="min-w-0 flex-1 max-[359px]:basis-[60%]">
                    <span className="block font-display text-[0.95rem] text-ivory">{p.label}</span>
                    {p.when && <span className="block font-display text-[0.82rem] text-stone">{p.when}</span>}
                  </span>
                  {!hand && (
                    <span className="plan-figures shrink-0 font-display text-[0.92rem] text-ivory/80 max-[359px]:ml-16">about {formatMoney(Math.round(p.amount / 100) * 100)}</span>
                  )}
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>
    </section>
  );
}
