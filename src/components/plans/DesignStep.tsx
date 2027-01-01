// Step 4: your design. Every room in 3D, its drawings, its materials and
// price; the total, what is included, how payment works.
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { Check, Lightbulb, Maximize2, Minus, Rotate3d } from "lucide-react";
import { handover, type Handover } from "@plans/area.ts";
import type { Area, AreaKind, AreaLayout, CustomerPrice, HardwareStyle, LeftOut, Materials } from "@plans/types.ts";
import { hasCounter, resolveMaterials } from "@plans/catalog.ts";
import { layoutArea, suggestFix, type KitchenFix } from "@plans/layout.ts";
import { splashWords } from "@plans/splash.ts";
import { lookupFinish } from "@/lib/plans/finishLookup";
import { usePlanFlow } from "@/lib/plans/store";
import { cn } from "@/lib/utils";
import { paymentSchedule } from "@plans/sell.ts";
import { elevationSvg, planSvg, runTitle, type ElevationOptions, type PlanOptions } from "@/lib/plans/drawings";
import { CUSTOMER_LABELS } from "./AreaDrawing";
import { roomShapes, shotKey, useRoomShots } from "./captures";
import {
  CABINETS_ONLY_WORDS,
  CLOSE_WORDS,
  DOOR_WORDS,
  EXACT_WORDS,
  HARDWARE_WORDS,
  PICKUP_STONE_WORDS,
  PICKUP_WORDS,
  PLACE_WORDS,
  PLAIN_TOP_WORDS,
  customerChecks,
  exactColors,
  formatMoney,
  formatRange,
  groupLines,
  includedFor,
  leftOutOf,
  stoneNote,
} from "./describe";
import { DrawingViewer, type DrawingItem } from "./DrawingViewer";
import { DoorDrawing, HandleDrawing, SwatchImage } from "./MaterialPickers";
import { HARDWARE_STYLES } from "@plans/catalog.ts";
import { Preview3D } from "./Preview3D";
import { HAND_PRICED_TITLE, PriceLine } from "./PriceLine";
import { usePrice } from "./price";
import { SampleSizes } from "./SampleSizes";
import { awayWords, isOurZip } from "./contact";
import { ActionBar, BackButton, Note, ResponsiveSheet, STACK, StepHeading, useMedia } from "./ui";
import { useColumnWidth } from "./useColumnWidth";
import { roomName } from "./words";

/** Customer drawings: plain words, never cabinet codes. */
const PLAIN = CUSTOMER_LABELS;

export function DesignStep({ focus }: { focus: boolean }) {
  const spec = usePlanFlow((s) => s.spec);
  const role = usePlanFlow((s) => s.contact.role);
  // They said "somewhere else" on Send and came back to look: no delivery promise here either.
  const away = usePlanFlow((s) => s.contact.place === "away" && handover(s.spec) === "deliver" && !isOurZip(s.contact.zip));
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
        className="plan-left-head plan-head-tight plan-design-title"
        title="Your design"
        lede="Here is everything we will price. Look it over, then send it to us for your final price."
      />

      <div className="plan-wide space-y-6">
        {spec.areas.map((a) => (
          <RoomSection key={a.id} area={a} materials={resolveMaterials(spec, a)} price={price} hand={hand} onTurn={() => setTurn(a)} />
        ))}
      </div>

      <div className="plan-wide">
        <TotalBlock price={price} failed={failed} retry={retry} role={role || "homeowner"} counter={counter} kinds={kinds} how={handover(spec)} away={away} hardware={hardware} stone={counters.map(stoneNote).find(Boolean) || ""} />
      </div>

      <ActionBar wide className="plan-bar-wide" top={<PriceLine price={price} failed={failed} retry={retry} row />}>
        <BackButton onClick={() => goTo("materials")} to="to materials" />
        <PriceLine price={price} failed={failed} retry={retry} className="plan-bar-price hidden flex-1 px-1 sm:block" />
        <button type="button" onClick={() => goTo("send")} className="plan-next lux-btn !min-h-[52px] flex-1 !px-5 sm:flex-none sm:min-w-[260px]">
          Get my final price
        </button>
      </ActionBar>

      <ResponsiveSheet open={Boolean(turn)} onOpenChange={(o) => !o && setTurn(null)} title={turn ? roomName(turn) : ""} description="Drag to turn it, or use the buttons." wide>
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
    <section aria-labelledby={titleId} className="plan-room overflow-hidden rounded-3xl border border-white/10 bg-ink">
      <div className="plan-room-head flex flex-wrap items-end justify-between gap-x-4 gap-y-1 px-5 pt-5 sm:px-7 sm:pt-7">
        <h3 id={titleId} className="font-lux text-[1.9rem] leading-tight text-ivory sm:text-[2.2rem]">
          {roomName(area)}
        </h3>
        {!hand && <p className="plan-figures font-display text-[0.98rem] text-ivory/85">{range ? formatRange(range) : <span className="text-stone">Pricing</span>}</p>}
      </div>

      <div className="plan-split mt-4 grid gap-4 px-5 sm:px-7 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Shots area={area} materials={materials} onTurn={onTurn} />
        <div className="plan-room-mats space-y-4 self-start">
          <MaterialList area={area} materials={materials} />
          <SampleSizes only={area} />
        </div>
      </div>

      <Drawings layout={layout} materials={materials} area={area} />

      {area.kind === "kitchen" && layout.checks.length > 0 && <Guidance area={area} checks={layout.checks} leftOut={leftOutOf(area, layout)} />}
      <div className="h-5 sm:h-7" />
    </section>
  );
}

/** On a folding phone open upright the top page is wide and low: the picture framed for it. */
function useWideShot(area: Area, materials: Materials, on: boolean): string | null {
  const key = shotKey(area, materials);
  const [wide, setWide] = useState<{ key: string; url: string } | null>(null);
  useEffect(() => {
    if (!on) return;
    let alive = true;
    roomShapes(area, materials, ["banner"])
      .then((s) => alive && setWide({ key, url: s.banner.url }))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, on]);
  return on && wide?.key === key ? wide.url : null;
}

function Shots({ area, materials, onTurn }: { area: Area; materials: Materials; onTurn: () => void }) {
  const { shots, failed } = useRoomShots(area, materials);
  const [view, setView] = useState<"angle" | "front">("angle");
  const wide = useWideShot(area, materials, useMedia(STACK));
  const url = shots ? (view === "angle" ? wide || shots.angleUrl : shots.frontUrl) : null;
  return (
    <div className="plan-room-shots">
      <div className="plan-room-picture relative aspect-[16/10] overflow-hidden rounded-2xl border border-white/10 bg-[#141210]">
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
          <>
            <div className="plan-shimmer absolute inset-0 !rounded-none" aria-hidden="true" />
            <p role="status" className="absolute inset-0 flex items-center justify-center p-6 text-center font-display text-[0.95rem] text-ivory/75">
              Making your 3D picture
            </p>
          </>
        )}
        <span className="absolute left-3 top-3 rounded-full bg-ink/80 px-3 py-1 font-display text-sm text-ivory">
          {exactColors(materials, area.kind) ? EXACT_WORDS : CLOSE_WORDS}
        </span>
      </div>
      <div className="plan-room-views mt-3 flex flex-wrap items-center gap-2">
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
      sub: counter ? ["Raphael Stone", splashWords(materials, area)].filter(Boolean).join(" · ") : PLAIN_TOP_WORDS,
      swatch: counter,
    });
  if (area.kind !== "paneling")
    rows.push({ k: "Handles", v: HARDWARE_WORDS[materials.hardware], icon: <HandleDrawing id={materials.hardware} hex={hw?.hex || "#B58A4C"} className="h-8 w-11" /> });
  return (
    <ul aria-label="Materials" className="divide-y divide-white/10 rounded-2xl border border-white/10">
      {rows.map((r) => (
        <li key={r.k} className="plan-icon-row flex items-center gap-3 px-4 py-3">
          {r.swatch ? (
            <SwatchImage info={r.swatch} className="h-11 w-11 shrink-0 rounded-lg" size={88} />
          ) : (
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-white/[0.04]" aria-hidden="true">
              {r.icon}
            </span>
          )}
          <div>
            <p className="font-display text-[0.74rem] uppercase tracking-[0.16em] text-stone">
              {r.k}
              <span className="sr-only">:</span>
            </p>
            <p className="font-display text-[0.96rem] leading-snug text-ivory">{r.v}</p>
            {r.sub && <p className="font-display text-[0.8rem] leading-snug text-stone">{r.sub}</p>}
          </div>
        </li>
      ))}
    </ul>
  );
}

function Drawings({ layout, materials, area }: { layout: AreaLayout; materials: Materials; area: Area }) {
  const [listRef, listW] = useColumnWidth<HTMLUListElement>();
  const [big, setBig] = useState<string | null>(null);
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
          return { key: d.key, label: d.label, svg: d.make(itemW) };
        } catch {
          return null;
        }
      })
      .filter(Boolean) as Array<{ key: string; label: string; svg: string }>;
  }, [items, itemW]);

  const name = area.name;
  return (
    <div className="mt-6">
      <h4 className="px-5 font-display text-[0.74rem] uppercase tracking-[0.18em] text-stone sm:px-7">Drawings</h4>
      {/* a drawing that shortens "Dishwasher" to "DW" carries its own key */}
      <p className="mt-1 px-5 font-display text-[0.85rem] text-stone sm:px-7">Tap a drawing to see it bigger.</p>
      <ul
        ref={listRef}
        className="plan-halves mt-3 grid grid-cols-1 items-start gap-3 px-5 sm:grid-cols-2 sm:px-7 lg:grid-cols-3"
        aria-label={`Drawings of the ${name.toLowerCase()}`}
      >
        {svgs.map((d) => (
          <li key={d.key}>
            <button
              type="button"
              onClick={() => setBig(d.key)}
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
      <DrawingViewer open={big !== null} onClose={() => setBig(null)} room={roomName(area)} items={items} start={big} />
    </div>
  );
}

/** What the one tap change did. */
const FIX_DONE: Record<KitchenFix["id"], string> = {
  fridge: "Done. The fridge is smaller now.",
  range: "Done. The stove is smaller now.",
  dishwasher: "Done. There is no dishwasher now.",
};

/** Kitchen planning in plain words: what works, and what we will suggest. */
function Guidance({ area, checks, leftOut }: { area: Area; checks: AreaLayout["checks"]; leftOut: LeftOut[] }) {
  const { good, fixes, closing } = customerChecks(checks, leftOut);
  const id = useId();
  const updateArea = usePlanFlow((s) => s.updateArea);
  // one change that makes a tight kitchen work better; a kitchen that follows their plan stays as they drew it
  const fix = useMemo(() => (area.kitchen?.drawn ? undefined : suggestFix(area)), [area]);
  const [done, setDone] = useState<{ fix: KitchenFix; before: Area } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const undo = useRef<HTMLButtonElement>(null);
  const use = (f: KitchenFix) => {
    setDone({ fix: f, before: area });
    updateArea(area.id, { ...area, kitchen: f.kitchen });
    requestAnimationFrame(() => undo.current?.focus({ preventScroll: true }));
  };
  const back = () => {
    if (!done) return;
    updateArea(area.id, done.before);
    setDone(null);
    requestAnimationFrame(() => button.current?.focus({ preventScroll: true }));
  };
  const kept = done && area.kitchen === done.fix.kitchen;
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
      {kept ? (
        <p role="status" className="mt-4 flex flex-wrap items-center gap-x-3 font-display text-[0.92rem] text-ivory">
          <span>{FIX_DONE[done.fix.id]}</span>
          <button ref={undo} type="button" onClick={back} className="plan-press inline-flex min-h-[44px] items-center underline decoration-brass underline-offset-4">
            Undo
          </button>
        </p>
      ) : (
        fix && (
          <div className="mt-4">
            <p className="font-display text-[0.92rem] text-ivory/85">One change that helps:</p>
            <button ref={button} type="button" onClick={() => use(fix)} className="lux-btn-ghost mt-2 !min-h-[48px] !px-5">
              {fix.button}
            </button>
          </div>
        )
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
  how,
  away,
  hardware,
  stone,
}: {
  price: CustomerPrice | null;
  failed: boolean;
  retry: () => void;
  role: "homeowner" | "designer" | "contractor";
  counter?: "picked" | "none";
  kinds: AreaKind[];
  /** Installed by us, delivered, or picked up. */
  how: Handover;
  /** It goes outside New York City: the delivery price comes after we look at the distance. */
  away: boolean;
  hardware: HardwareStyle[];
  /** What to know about the price of the stone picked, or "". */
  stone: string;
}) {
  const hand = price?.handPriced;
  const schedule = useMemo(() => (price ? paymentSchedule(role, price.total.mid || 0, how) : []), [price, role, how]);
  const lists = includedFor(how, counter, kinds, away);
  const groups = groupLines(price?.groups || [], hardware, away, how === "pickup");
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
                className="[&>p:last-child]:text-[min(2.2rem,11vw)] sm:[&>p:last-child]:text-[min(2.8rem,6.6vw)]"
              />
            </div>
            <p className="mt-2 max-w-xl font-display text-[0.95rem] text-ivory/75">
              This is a range from our real prices. {groups.length > 1 && "Totals are rounded. "}We check every size by hand and send your final price within 1 business day.
            </p>
            {groups.length > 1 && (
              <dl className="mt-5 divide-y divide-white/10 rounded-2xl border border-white/10">
                {groups.map((g) => (
                  <div key={g.id} className="flex flex-wrap items-baseline justify-between gap-x-4 px-4 py-3 font-display text-[0.95rem]">
                    <dt className="text-ivory/85">{g.words}</dt>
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
        <div className="plan-fit grid gap-6 [--fit:10.5rem]">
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
        {away ? (
          <Note className="!mt-5">{awayWords(kinds)}</Note>
        ) : how === "pickup" ? (
          <Note className="!mt-5">
            {PICKUP_WORDS} {counter === "picked" && PICKUP_STONE_WORDS}
          </Note>
        ) : (
          how === "install" && <p className="mt-5 max-w-xl font-display text-[0.95rem] text-ivory/75">{PLACE_WORDS}</p>
        )}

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
