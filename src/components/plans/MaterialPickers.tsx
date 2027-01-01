// The four material choices: door style, finish, countertop, handles.
// Lead picks first, every other color one tap deeper in a list beside the 3D.
import { useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Check } from "lucide-react";
import { create } from "zustand";
import type { DoorStyle, HardwareStyle } from "@plans/types.ts";
import type { Handover } from "@plans/area.ts";
import { DEFAULT_MATERIALS, DOOR_STYLES, HARDWARE_STYLES, LEAD_COUNTERS, LEAD_FINISHES } from "@plans/catalog.ts";
import { counterOptions, firstLookUrl, lookupFinish, type FinishInfo } from "@/lib/plans/finishLookup";
import { addRecent, finishMakers, looksOf, shortRow, type Maker, type MakerId } from "@/lib/plans/finishMakers";
import { FINISH_LOOKS, finishLook, type FinishLook } from "@/lib/plans/finishTabs";
import { cn } from "@/lib/utils";
import { CLOSE_WORDS, PLAIN_TOP_WORDS, stoneNote, stoneWords } from "./describe";
import { LiveList } from "./LiveList";
import { ChoiceGroup, SectionTitle } from "./ui";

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
      {sub !== "" && <span className="mt-1 block font-display text-[0.8rem] leading-tight text-stone">{sub ?? `${info.brand} · ${info.tierWords}`}</span>}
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
        className="plan-fit [--fit:max(4.6rem,25%)]"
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

/** The last picks from the full lists, kept in the short rows so two of them can be compared. */
const usePicked = create<{ finish: string[]; counter: string[] }>(() => ({ finish: [], counter: [] }));

/** A short row's ids, and a pick that remembers itself. */
function useShortRow(kind: "finish" | "counter", leads: string[], value: string, onChange: (id: string) => void) {
  const recent = usePicked((s) => s[kind]);
  const items = useMemo(() => shortRow(leads, recent, value).map(lookupFinish).filter(Boolean) as FinishInfo[], [leads, recent, value]);
  const pick = (id: string) => {
    // the one they had stays in the row too, when it came from the full list
    usePicked.setState((s) => ({ [kind]: addRecent(lookupFinish(value) ? addRecent(s[kind], value, leads) : s[kind], id, leads) }) as Partial<{ finish: string[]; counter: string[] }>);
    onChange(id);
  };
  return { items, pick };
}

interface ListProps {
  /** Beside "Done" in the full list: the price and what just changed. */
  listFooter?: ReactNode;
  /** The full list opened or closed. */
  onList?: (open: boolean) => void;
}

export function FinishPicker({ value, onChange, change, listFooter, onList }: { value: string; onChange: (id: string) => void; change?: Change<string> } & ListProps) {
  const id = useId();
  const [open, setOpen] = useState<MakerId | null>(null);
  const makers = useMemo(() => finishMakers(), []);
  const { items, pick } = useShortRow("finish", LEAD_FINISHES, value, onChange);
  const current = lookupFinish(value);
  const show = (m: MakerId | null) => {
    setOpen(m);
    onList?.(m !== null);
  };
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
      <ul aria-label="Finishes by maker" className="plan-makers mb-5 grid gap-2">
        {makers.map((m) => (
          <li key={m.id}>
            <button
              type="button"
              aria-haspopup="dialog"
              onClick={() => show(m.id)}
              className="plan-press flex h-full min-h-[64px] w-full flex-col justify-center rounded-2xl border border-white/20 px-2.5 py-2 text-left hover:border-white/45"
            >
              <span className="block font-display text-[0.95rem] font-medium leading-tight text-ivory">{m.name}</span>
              <span className="mt-1 block font-display text-[0.82rem] leading-snug text-ivory/75">
                {m.words}
                <span className="sr-only">,</span> <span className="plan-figures block">{m.items.length} colors</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      <SwatchGrid items={items} value={value} onPick={pick} labelledBy={id} className="grid-cols-[repeat(auto-fill,minmax(max(76px,22%),1fr))]" sub={(f) => (f.brand === "Paint" ? "Painted" : f.brand)} change={change} />
      <LiveList
        open={open !== null}
        onClose={() => show(null)}
        title="All colors"
        description="Tap a color to see it in the room."
        footer={listFooter}
      >
        {open && <FinishList makers={makers} start={open} value={value} onPick={pick} change={change} />}
      </LiveList>
    </section>
  );
}

/** Every finish: the makers first, the looks next to them, both at once if you like. */
function FinishList({ makers, start, value, onPick, change }: { makers: Maker[]; start: MakerId; value: string; onPick: (id: string) => void; change?: Change<string> }) {
  const [maker, setMaker] = useState<MakerId>(start);
  const [look, setLook] = useState<FinishLook | null>(null);
  const m = makers.find((x) => x.id === maker) || makers[0];
  const looks = useMemo(() => looksOf(m.items), [m]);
  const items = look ? m.items.filter((f) => finishLook(f) === look) : m.items;
  return (
    <>
      <div className="plan-live-chips space-y-2 pb-3">
        <Chips<MakerId>
          label="Maker"
          value={m.id}
          onPick={(id) => {
            setMaker(id);
            if (look && !looksOf(makers.find((x) => x.id === id)?.items || []).some((l) => l.id === look)) setLook(null);
          }}
          chips={makers.map((x) => ({ id: x.id, label: x.name }))}
        />
        {looks.length > 1 && <Chips<FinishLook> small label="Look" value={look} onPick={(l) => setLook(l === look ? null : l)} chips={looks} />}
      </div>
      <p className="mb-4 font-display text-[0.92rem] leading-snug text-ivory/75" role="status">
        {m.about} {items.length}&nbsp;colors{look ? ` in ${FINISH_LOOKS.find((l) => l.id === look)!.label.toLowerCase()}` : ""}.
      </p>
      <SwatchGrid
        key={`${m.id}-${look}`}
        items={items}
        value={value}
        onPick={onPick}
        label={`${m.name}${look ? `, ${FINISH_LOOKS.find((l) => l.id === look)!.label.toLowerCase()}` : ""}`}
        className={SHEET_GRID}
        // one maker's colors are all the same kind, said once above them
        sub={(f) => (m.id === "all" || m.id === "More" ? (f.brand === "Paint" ? "Painted" : `${f.brand} · ${f.tierWords}`) : "")}
        change={change}
      />
    </>
  );
}

/** One row of choices that wraps. The small ones sit under the big ones and can be tapped off again. */
function Chips<T extends string>({ label, value, onPick, chips, small }: { label: string; value: T | null; onPick: (v: T) => void; chips: Array<{ id: T; label: string }>; small?: boolean }) {
  return (
    <div role="group" aria-label={label} className={cn("flex flex-wrap", small ? "gap-1.5" : "gap-2")}>
      {chips.map((c) => (
        <button
          key={c.id}
          type="button"
          aria-pressed={value === c.id}
          onClick={() => onPick(c.id)}
          className={cn(
            "plan-press min-h-[44px] rounded-full border font-display",
            small ? "px-3 text-[0.88rem]" : "px-3.5 text-[0.92rem]",
            value === c.id ? "border-ivory bg-ivory text-ink" : small ? "border-white/[0.14] bg-white/[0.05] text-ivory/80" : "border-white/25 text-ivory/90",
          )}
        >
          {c.label}
        </button>
      ))}
    </div>
  );
}

// ------------------------------------------------------------ countertop

/** A card's words, with what picking it does to the price under them. */
const withMore = (words: string, more?: string) =>
  more ? (
    <>
      {words}
      <span className="mt-1 block text-ivory/85">{more}</span>
    </>
  ) : (
    words
  );

export function CounterPicker({
  value,
  onChange,
  note,
  change,
  listFooter,
  onList,
}: { value: string; onChange: (id: string) => void; note?: string; change?: Change<string> } & ListProps) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const bare = value === "none" || value === "own";
  // Back to "With stone" brings back the stone they had.
  const last = useRef(bare ? DEFAULT_MATERIALS.counter : value);
  if (!bare) last.current = value;
  const { items, pick } = useShortRow("counter", LEAD_COUNTERS, bare ? "" : value, onChange);
  const all = useMemo(() => counterOptions(), []);
  const aside = stoneNote(value);
  const show = (o: boolean) => {
    setOpen(o);
    onList?.(o);
  };
  return (
    <section aria-labelledby={id}>
      <SectionTitle id={id} hint={note}>
        Countertop
      </SectionTitle>
      <ChoiceGroup
        labelledBy={id}
        value={bare ? "without" : "with"}
        onChange={(v) => v !== (bare ? "without" : "with") && onChange(v === "with" ? last.current : "none")}
        className="plan-tight grid-cols-2"
        options={[
          { value: "with", title: "With stone", hint: withMore("Quartz or natural stone, cut to fit", bare ? change?.(last.current) : undefined) },
          { value: "without", title: "Without stone", hint: withMore("Cabinets only", bare ? undefined : change?.("none")) },
        ]}
      />
      {bare ? (
        <>
          <button
            type="button"
            role="checkbox"
            aria-checked={value === "own"}
            onClick={() => onChange(value === "own" ? "none" : "own")}
            className="plan-press mt-3 flex min-h-[48px] w-full items-center gap-3 rounded-2xl px-1 text-left font-display text-[0.95rem] text-ivory/85"
          >
            <span aria-hidden="true" className={cn("flex h-6 w-6 shrink-0 items-center justify-center rounded-md border", value === "own" ? "border-brass bg-brass text-ink" : "border-white/35")}>
              {value === "own" && <Check className="h-4 w-4" strokeWidth={3} />}
            </span>
            I have my own countertop
          </button>
          <p className="mt-1 font-display text-[0.9rem] text-stone">{PLAIN_TOP_WORDS}</p>
        </>
      ) : (
        <>
          <p className="mb-3 mt-5 font-display text-[0.9rem] text-stone">Pick a stone. They are all from Raphael Stone.</p>
          <SwatchGrid items={items} value={value} onPick={pick} label="Stones" className="grid-cols-3" sub={(f) => stoneWords(f.category, f.name)} change={change} />
          <p role="status" className={cn("font-display text-[0.9rem] leading-snug text-ivory/75 [text-wrap:pretty]", aside && "mt-3")}>
            {aside}
          </p>
          <button type="button" aria-haspopup="dialog" onClick={() => show(true)} className="lux-btn-ghost mt-4 !min-h-[48px] w-full">
            See all {all.length} countertops
          </button>
          <LiveList open={open} onClose={() => show(false)} title="All countertops" description="Quartz and natural stone from Raphael Stone. Tap one to see it in the room." footer={listFooter}>
            <SwatchGrid items={all} value={value} onPick={pick} label="Countertops" className={SHEET_GRID} sub={(f) => stoneWords(f.category, f.name)} change={change} />
          </LiveList>
        </>
      )}
    </section>
  );
}

// ------------------------------------------------------------ backsplash

/** The stone on a kitchen's wall behind the counter: a low strip, or all the way up. */
export function BacksplashPicker({ value, onChange, change }: { value: "low" | "full"; onChange: (v: "low" | "full") => void; change?: Change<"low" | "full"> }) {
  const id = useId();
  const hint = (v: "low" | "full", words: string) => withMore(words, v === value ? undefined : change?.(v));
  return (
    <section aria-labelledby={id}>
      <SectionTitle id={id}>Backsplash</SectionTitle>
      <ChoiceGroup
        labelledBy={id}
        value={value}
        onChange={onChange}
        className="plan-tight grid-cols-2"
        options={[
          { value: "low", title: "Low strip", hint: hint("low", "4 inches of stone, paint above") },
          { value: "full", title: "Full stone", hint: hint("full", "From the counter up to the wall cabinets") },
        ]}
      />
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

/** How the customer gets it: we install it, we deliver it, or they pick it up. Each card says what it does to the price. */
export function HandoverPicker({ value, note, onChange, change }: { value: Handover; note?: string; onChange: (v: Handover) => void; change?: Change<Handover> }) {
  const id = useId();
  const hint = (v: Handover, words: string) => withMore(words, v === value ? undefined : change?.(v));
  return (
    <section aria-labelledby={id}>
      <SectionTitle id={id} hint={note}>Delivery and installation</SectionTitle>
      <ChoiceGroup<Handover>
        labelledBy={id}
        value={value}
        onChange={onChange}
        options={[
          { value: "install", title: "We install it", hint: hint("install", "We bring it and set every cabinet.") },
          { value: "deliver", title: "Delivery only", hint: hint("deliver", "We bring it. Your own installer sets it.") },
          { value: "pickup", title: "Pick it up", hint: hint("pickup", "In Brooklyn, by appointment. Your own installer sets it.") },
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
