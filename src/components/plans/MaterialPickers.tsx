// The four material choices: door style, finish, countertop, handles.
// Lead picks first, everything else one tap deeper in a sheet.
import { useId, useMemo, useState, type KeyboardEvent } from "react";
import { Check } from "lucide-react";
import type { DoorStyle, HardwareStyle } from "@plans/types.ts";
import { DOOR_STYLES, HARDWARE_STYLES, LEAD_COUNTERS, LEAD_FINISHES, PAINT_COLORS } from "@plans/catalog.ts";
import { counterOptions, finishGroups, lookupFinish, type FinishInfo } from "@/lib/plans/finishLookup";
import { cn } from "@/lib/utils";
import { roundPrice } from "@plans/sell.ts";
import { formatMoney, stoneWords } from "./describe";
import { ChoiceGroup, ResponsiveSheet, SectionTitle } from "./ui";

// ------------------------------------------------------------ swatches

export function SwatchImage({ info, className, size = 240 }: { info: FinishInfo | undefined; className?: string; size?: number }) {
  if (!info) return <span className={cn("block bg-white/10", className)} aria-hidden="true" />;
  const src = info.thumb || info.image;
  if (src) {
    return (
      <img
        src={src}
        alt=""
        loading="lazy"
        decoding="async"
        width={size}
        height={size}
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
  tabIndex,
  onKeyDown,
  btnRef,
}: {
  info: FinishInfo;
  selected: boolean;
  onPick: () => void;
  sub?: string;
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
          "relative block aspect-square overflow-hidden rounded-2xl border-2 transition-colors",
          selected ? "border-brass" : "border-transparent group-hover:border-white/30",
        )}
      >
        <SwatchImage info={info} className="h-full w-full" />
        {selected && (
          <span className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-brass text-ink">
            <Check className="h-4 w-4" aria-hidden="true" />
          </span>
        )}
      </span>
      <span className="mt-2 block font-display text-[0.86rem] leading-tight text-ivory">{info.name}</span>
      <span className="mt-0.5 block font-display text-[0.74rem] leading-tight text-stone">{sub ?? `${info.brand} · ${info.tierWords}`}</span>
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
}: {
  items: FinishInfo[];
  value: string;
  onPick: (id: string) => void;
  label?: string;
  labelledBy?: string;
  className?: string;
  sub?: (f: FinishInfo) => string;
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
    <div role="radiogroup" aria-label={label} aria-labelledby={labelledBy} className={cn("grid gap-x-3 gap-y-4", className)}>
      {items.map((f, i) => (
        <SwatchButton
          key={f.id}
          info={f}
          selected={f.id === value}
          onPick={() => onPick(f.id)}
          sub={sub?.(f)}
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

export function DoorPicker({ value, onChange }: { value: DoorStyle; onChange: (v: DoorStyle) => void }) {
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
        options={DOOR_STYLES.map((d) => ({
          value: d.id,
          title: d.name,
          hint: <span className="hidden sm:block">{d.blurb}</span>,
          visual: <DoorDrawing style={d.id} />,
        }))}
      />
    </section>
  );
}

// ------------------------------------------------------------ finish

type FinishTab = "Tafisa" | "Shinnoki" | "Egger" | "More" | "Painted";

/** Tab names in plain words ("More" is the tough laminates and high gloss). */
const TAB_LABELS: Record<FinishTab, string> = { Tafisa: "Tafisa", Shinnoki: "Shinnoki", Egger: "Egger", More: "Laminate and gloss", Painted: "Painted" };

export function FinishPicker({ value, onChange }: { value: string; onChange: (id: string) => void }) {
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
      <SectionTitle id={id} hint={current ? `${current.name}, ${current.brand === "Paint" ? "painted" : current.brand}. ${current.tierWords}.` : undefined}>
        Finish
      </SectionTitle>
      <SwatchGrid items={lead} value={value} onPick={onChange} labelledBy={id} className="grid-cols-4" sub={(f) => f.brand} />
      <button type="button" onClick={() => setOpen(true)} className="lux-btn-ghost mt-5 !min-h-[48px] w-full">
        See all finishes
      </button>
      <FinishSheet
        open={open}
        onOpenChange={setOpen}
        value={value}
        onPick={(f) => {
          onChange(f);
          setOpen(false);
        }}
      />
    </section>
  );
}

function FinishSheet({ open, onOpenChange, value, onPick }: { open: boolean; onOpenChange: (o: boolean) => void; value: string; onPick: (id: string) => void }) {
  const groups = useMemo(() => finishGroups(), []);
  const tabs = useMemo(() => {
    const by = (b: string) => groups.find((g) => g.brand === b)?.items || [];
    const paint = PAINT_COLORS.map((p) => lookupFinish(p.id)).filter(Boolean) as FinishInfo[];
    const out: Array<{ id: FinishTab; items: FinishInfo[] }> = [
      { id: "Tafisa", items: by("Tafisa") },
      { id: "Shinnoki", items: by("Shinnoki") },
      { id: "Egger", items: by("Egger") },
      { id: "More", items: [...by("Wilsonart"), ...by("AGT")] },
      { id: "Painted", items: paint },
    ];
    return out.filter((t) => t.items.length);
  }, [groups]);
  const startTab = (tabs.find((t) => t.items.some((i) => i.id === value))?.id || "Tafisa") as FinishTab;
  const [tab, setTab] = useState<FinishTab>(startTab);
  const active = tabs.find((t) => t.id === tab) || tabs[0];
  const blurb: Record<FinishTab, string> = {
    Tafisa: "Durable panels in warm wood looks and solid colors.",
    Shinnoki: "Real wood veneer, ready to use. Oak, walnut and more.",
    Egger: "European panels with deep textures.",
    More: "Extra-tough laminate from Wilsonart, and high-gloss acrylic from AGT. Easy to clean.",
    Painted: "Painted doors. We can match any paint color you like.",
  };
  return (
    <ResponsiveSheet open={open} onOpenChange={onOpenChange} title="All finishes" description="Tap one to use it. The 3D view and price follow." wide>
      <div role="tablist" aria-label="Suppliers" className="sticky top-0 z-10 -mx-1 mb-4 flex flex-wrap gap-2 bg-ink-2 px-1 py-2">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`ftab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls="finish-panel"
            onClick={() => setTab(t.id)}
            className={cn(
              "plan-press min-h-[44px] shrink-0 rounded-full border px-4 font-display text-[0.92rem]",
              tab === t.id ? "border-ivory bg-ivory text-ink" : "border-white/20 text-ivory/80",
            )}
          >
            {TAB_LABELS[t.id]}
          </button>
        ))}
      </div>
      <div role="tabpanel" id="finish-panel" aria-labelledby={`ftab-${active.id}`}>
        <p className="mb-4 font-display text-sm text-stone">{blurb[active.id]}</p>
        <SwatchGrid
          items={active.items}
          value={value}
          onPick={onPick}
          label={`${TAB_LABELS[active.id]} finishes`}
          className="grid-cols-3 sm:grid-cols-5"
          sub={(f) => (active.id === "More" ? `${f.brand} · ${f.tierWords}` : f.tierWords)}
        />
      </div>
    </ResponsiveSheet>
  );
}

// ------------------------------------------------------------ countertop

export function CounterPicker({ value, onChange, note }: { value: string; onChange: (id: string) => void; note?: string }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const lead = useMemo(() => {
    const list = LEAD_COUNTERS.map(lookupFinish).filter(Boolean) as FinishInfo[];
    const cur = value !== "none" && value !== "own" ? lookupFinish(value) : undefined;
    if (cur && !LEAD_COUNTERS.includes(value)) return [cur, ...list.slice(0, 5)];
    return list;
  }, [value]);
  const all = useMemo(() => counterOptions(), []);
  return (
    <section aria-labelledby={id}>
      <SectionTitle id={id} hint={note || "Quartz and natural stone from Raphael Stone."}>
        Countertop
      </SectionTitle>
      <SwatchGrid items={lead} value={value} onPick={onChange} labelledBy={id} className="grid-cols-3" sub={(f) => stoneWords(f.category, f.name)} />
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
              "plan-press min-h-[52px] rounded-2xl border px-3 font-display text-[0.92rem]",
              value === v ? "border-brass bg-brass/[0.08] text-ivory" : "border-white/[0.12] text-ivory/80 hover:border-white/30",
            )}
          >
            {label}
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
          className="grid-cols-3 sm:grid-cols-5"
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
  return (
    <section aria-labelledby={id}>
      <SectionTitle id={id}>Installation</SectionTitle>
      <ChoiceGroup
        labelledBy={id}
        value={value ? "yes" : "no"}
        onChange={(v) => onChange(v === "yes")}
        className="grid-cols-2"
        options={[
          { value: "yes", title: "We install it", hint: adds && adds > 0 ? `Adds about ${formatMoney(roundPrice(adds))}` : "Our crew sets every cabinet" },
          { value: "no", title: "Delivery only", hint: "Your own installer" },
        ]}
      />
    </section>
  );
}

export function HandlePicker({ value, onChange }: { value: HardwareStyle; onChange: (v: HardwareStyle) => void }) {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <SectionTitle id={id}>Handles</SectionTitle>
      <ChoiceGroup
        labelledBy={id}
        value={value}
        onChange={onChange}
        layout="tile"
        className="grid-cols-2 sm:grid-cols-4"
        cardClassName="!items-center text-center !px-2 !pb-4 !pt-5"
        options={HARDWARE_STYLES.map((h) => ({ value: h.id, title: h.name, hint: h.blurb, visual: <HandleDrawing id={h.id} hex={h.hex} /> }))}
      />
    </section>
  );
}
