// The four material choices: door style, finish, countertop, handles.
// Lead picks first, everything else one tap deeper in a sheet.
import { useId, useMemo, useState, type KeyboardEvent } from "react";
import { Check } from "lucide-react";
import type { DoorStyle, HardwareStyle } from "@plans/types.ts";
import { DOOR_STYLES, HARDWARE_STYLES, LEAD_COUNTERS, LEAD_FINISHES } from "@plans/catalog.ts";
import { counterOptions, finishGroups, firstLookUrl, lookupFinish, type FinishInfo } from "@/lib/plans/finishLookup";
import { FINISH_LOOKS, FINISH_TAB_BLURBS, FINISH_TAB_LABELS, finishLook, finishTabs, type FinishLook, type FinishTab } from "@/lib/plans/finishTabs";
import { cn } from "@/lib/utils";
import { roundPrice } from "@plans/sell.ts";
import { CLOSE_WORDS, formatMoney, stoneNote, stoneWords } from "./describe";
import { ChoiceGroup, ResponsiveSheet, SectionTitle } from "./ui";

/** Three across on a phone, up to five where there is room. */
const SHEET_GRID = "grid-cols-[repeat(auto-fill,minmax(max(88px,17%),1fr))]";

/** What picking this instead does to the price ("Adds about $1,200"). */
type Change<T> = (v: T) => string | undefined;

// ------------------------------------------------------------ swatches

export function SwatchImage({ info, className, size = 240 }: { info: FinishInfo | undefined; className?: string; size?: number }) {
  // our own small photo; the supplier's only if ours is missing
  const [missing, setMissing] = useState<string>();
  if (!info) return <span className={cn("block bg-white/10", className)} aria-hidden="true" />;
  const src = missing === info.id ? info.thumb || info.image : firstLookUrl(info);
  if (src) {
    return (
      <img
        src={src}
        alt=""
        loading="lazy"
        decoding="async"
        width={size}
        height={size}
        onError={() => setMissing(info.id)}
        className={cn("block object-cover", className)}
        style={info.hex ? { backgroundColor: info.hex } : undefined}
      />
    );
  }
  return <span aria-hidden="true" className={cn("block", className)} style={{ background: info.hex || "#888" }} />;
}

function SwatchButton({
  info,
  selected,
  onPick,
  sub,
  change,
  tabIndex,
  onKeyDown,
  btnRef,
}: {
  info: FinishInfo;
  selected: boolean;
  onPick: () => void;
  sub?: string;
  change?: string;
  tabIndex?: number;
  onKeyDown?: (e: KeyboardEvent) => void;
  btnRef?: (el: HTMLButtonElement | null) => void;
}) {
  return (
    <button
      ref={btnRef}
      type="button"
      role="radio"
      aria-checked={selected}
      tabIndex={tabIndex}
      onKeyDown={onKeyDown}
      onClick={onPick}
      className="plan-press group block w-full text-left"
    >
      <span
        className={cn(
          "relative block aspect-square overflow-hidden rounded-2xl after:absolute after:inset-0 after:rounded-2xl after:transition-shadow",
          selected ? "after:ring-[3px] after:ring-inset after:ring-brass" : "group-hover:after:ring-2 group-hover:after:ring-inset group-hover:after:ring-white/40",
        )}
      >
        <SwatchImage info={info} className="h-full w-full" />
        {selected && (
          <span className="absolute right-1.5 top-1.5 z-10 flex h-6 w-6 items-center justify-center rounded-full bg-brass text-ink">
            <Check className="h-4 w-4" aria-hidden="true" />
          </span>
        )}
      </span>
      <span className="mt-2 block break-words font-display text-sm leading-tight text-ivory">{info.name}</span>
      <span className="mt-1 block font-display text-[0.8rem] leading-tight text-stone">{sub ?? `${info.brand} · ${info.tierWords}`}</span>
      {change && !selected && <span className="mt-1 block font-display text-[0.8rem] leading-tight text-ivory/85">{change}</span>}
    </button>
  );
}

/** A grid of swatches that works like radio buttons. */
function SwatchGrid({
  items,
  value,
  onPick,
  label,
  labelledBy,
  className,
  sub,
  change,
}: {
  items: FinishInfo[];
  value: string;
  onPick: (id: string) => void;
  label?: string;
  labelledBy?: string;
  className?: string;
  sub?: (f: FinishInfo) => string;
  change?: Change<string>;
}) {
  const refs: Array<HTMLButtonElement | null> = [];
  const idx = items.findIndex((i) => i.id === value);
  const onKey = (e: KeyboardEvent, i: number) => {
    const d = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const j = (i + d + items.length) % items.length;
    refs[j]?.focus();
  };
  return (
    <div role="radiogroup" aria-label={label} aria-labelledby={labelledBy} className={cn("grid items-start gap-x-3 gap-y-5", className)}>
      {items.map((f, i) => (
        <SwatchButton
          key={f.id}
          info={f}
          selected={f.id === value}
          onPick={() => onPick(f.id)}
          sub={sub?.(f)}
          change={change?.(f.id)}
          tabIndex={(idx < 0 ? i === 0 : i === idx) ? 0 : -1}
          onKeyDown={(e) => onKey(e, i)}
          btnRef={(el) => (refs[i] = el)}
        />
      ))}
    </div>
  );
}

// ------------------------------------------------------------ door style

export function DoorDrawing({ style, className }: { style: DoorStyle; className?: string }) {
  const frame = style === "shaker" ? 9 : style === "slim-shaker" ? 4.5 : 0;
  return (
    <svg viewBox="0 0 60 80" className={cn("mx-auto h-[72px] w-[54px]", className)} aria-hidden="true">
      <rect x="4" y="4" width="52" height="72" rx="1.5" fill="rgba(242,236,226,0.08)" stroke="rgba(242,236,226,0.75)" strokeWidth="1.5" />
      {frame > 0 && (
        <rect x={4 + frame} y={4 + frame} width={52 - frame * 2} height={72 - frame * 2} fill="rgba(0,0,0,0.25)" stroke="rgba(242,236,226,0.55)" strokeWidth="1.2" />
      )}
      <rect x="45" y="30" width="2.6" height="20" rx="1.3" fill="#C6A15B" />
    </svg>
  );
}

export function DoorPicker({ value, onChange, change }: { value: DoorStyle; onChange: (v: DoorStyle) => void; change?: Change<DoorStyle> }) {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <SectionTitle id={id}>Door style</SectionTitle>
      <ChoiceGroup
        labelledBy={id}
        value={value}
        onChange={onChange}
        layout="tile"
        className="grid-cols-3"
        cardClassName="!items-center text-center !px-2 !pb-4 !pt-5"
        options={DOOR_STYLES.map((d) => {
          const more = d.id === value ? undefined : change?.(d.id);
          return {
            value: d.id,
            title: d.name,
            hint: (
              <>
                <span className="hidden sm:block book:!hidden">{d.blurb}</span>
                {more && <span className="block text-ivory/85 sm:mt-1">{more}</span>}
              </>
            ),
            visual: <DoorDrawing style={d.id} />,
          };
        })}
      />
    </section>
  );
}

// ------------------------------------------------------------ finish

// The tab names, their lines and what is in each live in finishTabs.ts (shared with the iPhone app).
const TAB_LABELS = FINISH_TAB_LABELS;

export function FinishPicker({ value, onChange, change }: { value: string; onChange: (id: string) => void; change?: Change<string> }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const lead = useMemo(() => {
    const list = LEAD_FINISHES.map(lookupFinish).filter(Boolean) as FinishInfo[];
    const cur = lookupFinish(value);
    // Something picked from the full list shows up front, so the choice is always visible.
    if (cur && !LEAD_FINISHES.includes(value)) return [cur, ...list.slice(0, 7)];
    return list;
  }, [value]);
  const current = lookupFinish(value);
  return (
    <section aria-labelledby={id}>
      <SectionTitle id={id} hint={
          current
            ? `${current.name}, ${current.brand === "Paint" ? "painted" : current.brand}. ${current.tierWords}.${current.realPhoto ? "" : ` ${CLOSE_WORDS}`}`
            : undefined
        }
      >
        Finish
      </SectionTitle>
      <SwatchGrid items={lead} value={value} onPick={onChange} labelledBy={id} className="grid-cols-[repeat(auto-fill,minmax(max(76px,22%),1fr))]" sub={(f) => f.brand} change={change} />
      <button type="button" onClick={() => setOpen(true)} className="lux-btn-ghost mt-5 !min-h-[48px] w-full">
        See all finishes
      </button>
      <FinishSheet
        open={open}
        onOpenChange={setOpen}
        value={value}
        change={change}
        onPick={(f) => {
          onChange(f);
          setOpen(false);
        }}
      />
    </section>
  );
}

/** The list by look (what most people search by), with the supplier tabs under "By brand". */
function FinishSheet({
  open,
  onOpenChange,
  value,
  onPick,
  change,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  value: string;
  onPick: (id: string) => void;
  change?: Change<string>;
}) {
  const tabs = useMemo(() => finishTabs(finishGroups()), []);
  const [look, setLook] = useState<FinishLook | "brand">(() => {
    const cur = lookupFinish(value);
    return cur ? finishLook(cur) : "light-wood";
  });
  const [tab, setTab] = useState<FinishTab>(() => tabs.find((t) => t.items.some((i) => i.id === value))?.id || "Tafisa");
  const brand = tabs.find((t) => t.id === tab) || tabs[0];
  const items = useMemo(() => (look === "brand" ? brand.items : tabs.flatMap((t) => t.items).filter((f) => finishLook(f) === look)), [look, brand, tabs]);
  const label = look === "brand" ? TAB_LABELS[brand.id] : FINISH_LOOKS.find((l) => l.id === look)!.label;
  return (
    <ResponsiveSheet open={open} onOpenChange={onOpenChange} title="All finishes" description="Tap one to use it. The 3D view and price follow." wide>
      <div className="sticky top-0 z-10 -mx-1 mb-4 bg-ink-2 px-1 py-2">
        <ChipRow<FinishLook | "brand">
          label="Look"
          prefix="flook"
          value={look}
          onChange={setLook}
          chips={[...FINISH_LOOKS, { id: "brand" as const, label: "By brand" }]}
        />
        {look === "brand" && (
          <div className="mt-2 border-t border-white/10 pt-2">
            <ChipRow<FinishTab> label="Suppliers" prefix="ftab" value={tab} onChange={setTab} chips={tabs.map((t) => ({ id: t.id, label: TAB_LABELS[t.id] }))} />
          </div>
        )}
      </div>
      <div role="tabpanel" id="finish-panel" aria-labelledby={look === "brand" ? `ftab-${brand.id}` : `flook-${look}`}>
        {look === "brand" && <p className="mb-4 font-display text-sm text-stone">{FINISH_TAB_BLURBS[brand.id]}</p>}
        <SwatchGrid
          key={`${look}-${tab}`}
          items={items}
          value={value}
          onPick={onPick}
          label={`${label} finishes`}
          className={SHEET_GRID}
          sub={(f) => (f.brand === "Paint" ? "Painted" : look === "brand" && brand.id !== "More" ? f.tierWords : `${f.brand} · ${f.tierWords}`)}
          change={change}
        />
      </div>
    </ResponsiveSheet>
  );
}

function ChipRow<T extends string>({ label, prefix, value, onChange, chips }: { label: string; prefix: string; value: T; onChange: (v: T) => void; chips: Array<{ id: T; label: string }> }) {
  return (
    <div role="tablist" aria-label={label} className="flex flex-wrap gap-2">
      {chips.map((c) => (
        <button
          key={c.id}
          type="button"
          role="tab"
          id={`${prefix}-${c.id}`}
          aria-selected={value === c.id}
          aria-controls="finish-panel"
          onClick={() => onChange(c.id)}
          className={cn(
            "plan-press min-h-[44px] shrink-0 rounded-full border px-4 font-display text-[0.92rem]",
            value === c.id ? "border-ivory bg-ivory text-ink" : "border-white/20 text-ivory/80",
          )}
        >
          {c.label}
        </button>
      ))}
    </div>
  );
}

// ------------------------------------------------------------ countertop

export function CounterPicker({ value, onChange, note, change }: { value: string; onChange: (id: string) => void; note?: string; change?: Change<string> }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const lead = useMemo(() => {
    const list = LEAD_COUNTERS.map(lookupFinish).filter(Boolean) as FinishInfo[];
    const cur = value !== "none" && value !== "own" ? lookupFinish(value) : undefined;
    if (cur && !LEAD_COUNTERS.includes(value)) return [cur, ...list.slice(0, 5)];
    return list;
  }, [value]);
  const all = useMemo(() => counterOptions(), []);
  const aside = stoneNote(value);
  return (
    <section aria-labelledby={id}>
      <SectionTitle id={id} hint={note || "Quartz and natural stone from Raphael Stone."}>
        Countertop
      </SectionTitle>
      <SwatchGrid items={lead} value={value} onPick={onChange} labelledBy={id} className="grid-cols-3" sub={(f) => stoneWords(f.category, f.name)} change={change} />
      <p role="status" className={cn("font-display text-[0.9rem] leading-snug text-ivory/75 [text-wrap:pretty]", aside && "mt-3")}>
        {aside}
      </p>
      <div className="mt-4 grid grid-cols-2 gap-3">
        {(
          [
            ["none", "No countertop"],
            ["own", "We have our own"],
          ] as const
        ).map(([v, label]) => (
          <button
            key={v}
            type="button"
            aria-pressed={value === v}
            onClick={() => onChange(v)}
            className={cn(
              "plan-press min-h-[56px] rounded-2xl border px-3 py-2 font-display text-[0.95rem] leading-snug",
              value === v ? "border-brass bg-brass/[0.08] text-ivory" : "border-white/[0.12] text-ivory/80 hover:border-white/30",
            )}
          >
            {label}
            {value !== v && change?.(v) && <span className="block text-sm text-stone">{change(v)}</span>}
          </button>
        ))}
      </div>
      <button type="button" onClick={() => setOpen(true)} className="lux-btn-ghost mt-3 !min-h-[48px] w-full">
        See all countertops
      </button>
      <ResponsiveSheet open={open} onOpenChange={setOpen} title="All countertops" description="Raphael Stone quartz and natural stone. Tap one to use it." wide>
        <SwatchGrid
          items={all}
          value={value}
          onPick={(v) => {
            onChange(v);
            setOpen(false);
          }}
          label="Countertops"
          className={SHEET_GRID}
          sub={(f) => stoneWords(f.category, f.name)}
        />
      </ResponsiveSheet>
    </section>
  );
}

// ------------------------------------------------------------ handles

export function HandleDrawing({ id, hex, className }: { id: HardwareStyle; hex: string; className?: string }) {
  return (
    <svg viewBox="0 0 60 44" className={cn("mx-auto h-11 w-16", className)} aria-hidden="true">
      <rect x="3" y="3" width="54" height="38" rx="2" fill="rgba(242,236,226,0.08)" stroke="rgba(242,236,226,0.5)" strokeWidth="1.2" />
      {id === "push" ? (
        <path d="M30 16v12M24 22h12" stroke="rgba(242,236,226,0.35)" strokeWidth="1.2" strokeDasharray="2 2" />
      ) : (
        <rect x="16" y="10" width="28" height="4" rx="2" fill={hex} stroke={id === "black" ? "rgba(242,236,226,0.4)" : "none"} strokeWidth="0.8" />
      )}
    </svg>
  );
}

/**
 * Installation by us, or delivery only (their own installer). `adds` is what installation adds
 * to the price, whole dollars; left out when there is no instant price.
 */
export function InstallPicker({ value, onChange, adds }: { value: boolean; onChange: (v: boolean) => void; adds?: number }) {
  const id = useId();
  // A small job can cost the same either way: then there is nothing to add.
  const more = roundPrice(adds || 0);
  return (
    <section aria-labelledby={id}>
      <SectionTitle id={id}>Installation</SectionTitle>
      <ChoiceGroup
        labelledBy={id}
        value={value ? "yes" : "no"}
        onChange={(v) => onChange(v === "yes")}
        className="plan-tight grid-cols-2"
        options={[
          { value: "yes", title: "We install it", hint: more > 0 ? `Adds about ${formatMoney(more)}` : "Our crew sets every cabinet" },
          { value: "no", title: "Delivery only", hint: "Your own installer" },
        ]}
      />
    </section>
  );
}

export function HandlePicker({ value, onChange, change }: { value: HardwareStyle; onChange: (v: HardwareStyle) => void; change?: Change<HardwareStyle> }) {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <SectionTitle id={id}>Handles</SectionTitle>
      <ChoiceGroup
        labelledBy={id}
        value={value}
        onChange={onChange}
        layout="tile"
        className="grid-cols-2 sm:grid-cols-4 book:!grid-cols-2"
        cardClassName="!items-center text-center !px-2 !pb-4 !pt-5"
        options={HARDWARE_STYLES.map((h) => {
          const more = h.id === value ? undefined : change?.(h.id);
          return {
            value: h.id,
            title: h.name,
            hint: more ? (
              <>
                {h.blurb}
                <span className="mt-1 block text-ivory/85">{more}</span>
              </>
            ) : (
              h.blurb
            ),
            visual: <HandleDrawing id={h.id} hex={h.hex} />,
          };
        })}
      />
    </section>
  );
}
