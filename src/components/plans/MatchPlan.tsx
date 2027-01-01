// "Match my plan": the cabinets of each wall as a row of pieces, left to right as you stand in the
// room. Tap one, then move it, change it or take it out. The picture, the drawings and the price
// follow (KitchenSpec.drawn). The rules are in lib/plans/matchPlan.ts.
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, CookingPot, Droplet, FileSearch, Minus, Plus, Refrigerator, Trash2, Undo2, WashingMachine } from "lucide-react";
import type { Area, AreaLayout, DrawnFloor, DrawnFloorKind, KitchenSpec } from "@plans/types.ts";
import { DRAWN_FLOOR, DRAWN_ISLAND, DRAWN_PENINSULA, drawnCheck, drawnFromLayout } from "@plans/drawn.ts";
import { layoutArea } from "@plans/layout.ts";
import { add, canMove, change, cornerAt, hasUppers, isSmall, listOf, move, moveTo, places, setCorner, setUppers, takeOut, type Change, type Corner, type Place, type Spot } from "@/lib/plans/matchPlan";
import { cn } from "@/lib/utils";
import { ChoiceGroup, Note, RoundButton, YesNo } from "./ui";

/** What a person can put on a wall. Corner cabinets and fillers come by themselves. */
const KINDS: DrawnFloorKind[] = ["sink", "range", "fridge", "dishwasher", "drawers", "base", "tall", "oven", "open"];
const SHORT: Record<DrawnFloorKind, string> = { base: "Doors", drawers: "Drawers", sink: "Sink", corner: "Corner", dishwasher: "Dishwasher", range: "Stove", fridge: "Fridge", tall: "Tall pantry", oven: "Wall oven", open: "Open space", filler: "Filler" };

/** What can stand in a corner. */
const CORNER_WORDS: Record<Corner, [title: string, hint: string]> = {
  turn: ["Shelves that turn", "36 in on both walls"],
  deep: ["Deep cabinet on this wall", "42 in here, 24 in on the other wall"],
  other: ["Deep cabinet on the other wall", "24 in here, 42 in on the other wall"],
  empty: ["No cabinet, just the counter", "24 in on both walls"],
};

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** 27.5 -> "27 1/2" */
function num(v: number): string {
  const q = Math.round(v * 4);
  const frac = ["", "1/4", "1/2", "3/4"][q % 4];
  return [Math.floor(q / 4) || "", frac].filter(Boolean).join(" ") || "0";
}

const TITLE = "font-display text-[1.05rem] font-medium text-ivory";

export function MatchPlan({ area, k, set, names, hasPlans, plan }: { area: Area; k: KitchenSpec; set: (k: KitchenSpec) => void; names: string[]; hasPlans?: boolean; plan?: ReactNode }) {
  const title = useId();
  const start = () => {
    const { drawn: _old, ...plain } = k;
    set({ ...plain, drawn: drawnFromLayout(layoutArea({ ...area, kitchen: plain }), plain) });
  };
  return (
    <section aria-labelledby={title} className="rounded-2xl border border-white/12 bg-white/[0.03] p-4">
      {k.drawn ? (
        <Pieces titleId={title} plan={plan} area={area} k={k} set={set} names={names} onReset={() => set({ ...k, drawn: undefined })} />
      ) : (
        <>
          <h3 id={title} className={TITLE}>
            {hasPlans ? "Make it match your plan" : "Is your kitchen different?"}
          </h3>
          <p className="mt-1 font-display text-[0.95rem] leading-snug text-ivory/75">Put the sink, the stove, the fridge and every cabinet where you want them. The picture and the price follow.</p>
          <button type="button" onClick={start} className="lux-btn-ghost mt-4 !min-h-[52px] w-full">
            Move things around
          </button>
        </>
      )}
    </section>
  );
}

function Pieces({ titleId, plan, area, k, set, names, onReset }: { titleId: string; plan?: ReactNode; area: Area; k: KitchenSpec; set: (k: KitchenSpec) => void; names: string[]; onReset: () => void }) {
  const all = places(k);
  const [spot, setSpot] = useState<Spot>({ at: 0, i: -1 });
  const [picking, setPicking] = useState<"change" | "add" | null>(null);
  const [before, setBefore] = useState<KitchenSpec[]>([]);
  const [seePlan, setSeePlan] = useState(false);
  const at = all.includes(spot.at) ? spot.at : 0;
  const list = listOf(k.drawn!, at);
  const i = spot.at === at && spot.i >= 0 && spot.i < list.length ? spot.i : -1;
  const piece = i < 0 ? undefined : list[i];
  const layout = useMemo(() => {
    try {
      return layoutArea({ ...area, kitchen: k });
    } catch {
      return null;
    }
  }, [area, k]);
  const issues = useMemo(() => drawnCheck(k).filter((x) => x.wall === at), [k, at]);
  const name = (p: Place) => cap(p === DRAWN_ISLAND ? "island" : p === DRAWN_PENINSULA ? "peninsula" : names[p]);
  const apply = (c: Change) => {
    if (c.kitchen !== k) {
      setBefore((b) => [...b.slice(-19), k]);
      set(c.kitchen);
    }
    setSpot(c.spot);
    setPicking(null);
  };
  const here: Spot = { at, i };
  const info = piece && DRAWN_FLOOR[piece.kind];
  const wider = piece && info!.widths.find((w) => w > piece.width + 0.01);
  const thinner = piece && [...info!.widths].reverse().find((w) => w < piece.width - 0.01);
  const fixed = piece?.kind === "corner";
  const others = piece && !fixed ? all.filter((p) => p !== at) : [];
  const corner = fixed ? cornerAt(k, here) : undefined;
  const kinds = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (picking) kinds.current?.scrollIntoView?.({ block: "nearest" });
  }, [picking]);
  return (
    <div>
      <div className="flex min-h-[28px] items-center justify-between gap-3">
        <h3 id={titleId} className={TITLE}>
          What stands where
        </h3>
        {before.length > 0 && (
          <button
            type="button"
            onClick={() => {
              set(before[before.length - 1]);
              setBefore((b) => b.slice(0, -1));
              setPicking(null);
            }}
            className="plan-press -my-2 inline-flex min-h-[44px] shrink-0 items-center gap-1.5 font-display text-[0.95rem] text-ivory underline underline-offset-4"
          >
            <Undo2 className="h-4 w-4" aria-hidden="true" /> Undo
          </button>
        )}
      </div>
      <p className="mt-1 font-display text-[0.95rem] leading-snug text-ivory/75">{at === DRAWN_ISLAND ? "The side you cook at, left to right." : "Left to right, as you look at the wall."} Sizes are in inches.</p>

      {plan && (
        <>
          <button type="button" aria-expanded={seePlan} onClick={() => setSeePlan((on) => !on)} className="plan-press mt-2 inline-flex min-h-[44px] items-center gap-2 font-display text-[0.95rem] text-ivory underline underline-offset-4">
            <FileSearch className="h-5 w-5 shrink-0 text-brass" aria-hidden="true" /> {seePlan ? "Hide my plan" : "See my plan here"}
          </button>
          {seePlan && <div className="mb-1 mt-1">{plan}</div>}
        </>
      )}

      {all.length > 1 && (
        <ChoiceGroup
          label="Which wall?"
          value={String(at)}
          onChange={(v) => {
            setSpot({ at: Number(v), i: -1 });
            setPicking(null);
          }}
          layout="tile"
          className={cn("plan-tight mt-3 !gap-2", all.length === 3 ? "grid-cols-3" : "grid-cols-2")}
          cardClassName="!items-center !justify-center text-center !px-1 !py-2 [&>span:first-child]:flex-none"
          options={all.map((p) => ({ value: String(p), title: name(p) }))}
        />
      )}

      {/* the wall stays in view while a piece moves, where the screen is tall enough for both */}
      <div className="z-10 -mx-4 bg-[#1c1a17] px-4 pb-3 pt-3 [@media(min-height:540px)]:sticky [@media(min-height:540px)]:top-0">
        <Wall list={list} at={at} picked={i} layout={layout} label={name(at)} onPick={(j) => (setSpot({ at, i: j }), setPicking(null))} />
        <div className="mt-3 flex min-h-[48px] items-center justify-between gap-3">
          {piece && !fixed && (
            <RoundButton label="Move left" disabled={!canMove(k, here, -1)} onClick={() => apply(move(k, here, -1))}>
              <ArrowLeft className="h-5 w-5" aria-hidden="true" />
            </RoundButton>
          )}
          <p aria-live="polite" className="min-w-0 flex-1 text-center font-display text-[1.02rem] leading-tight text-ivory">
            {piece ? (
              <>
                <span className="font-medium">{info!.name}</span> <span className="plan-figures whitespace-nowrap text-ivory/75">{num(piece.width)} in</span>
              </>
            ) : (
              "Tap a piece to move it or change it."
            )}
          </p>
          {piece && !fixed && (
            <RoundButton label="Move right" disabled={!canMove(k, here, 1)} onClick={() => apply(move(k, here, 1))}>
              <ArrowRight className="h-5 w-5" aria-hidden="true" />
            </RoundButton>
          )}
        </div>
      </div>

      {issues.map((x) => (
        <Note key={x.text} role="status" className="mb-3">
          {x.text}
        </Note>
      ))}

      {piece && !fixed && (
        <div className="mb-3 flex items-center justify-between gap-3">
          <span className="font-display text-[0.95rem] text-ivory">How wide?</span>
          <span className="flex items-center gap-3">
            <RoundButton label="Narrower" disabled={thinner === undefined} onClick={() => apply(change(k, here, { width: thinner }))}>
              <Minus className="h-5 w-5" aria-hidden="true" />
            </RoundButton>
            <output className="plan-figures min-w-[4.25rem] text-center font-display text-[1.05rem] text-ivory">{num(piece.width)} in</output>
            <RoundButton label="Wider" disabled={wider === undefined} onClick={() => apply(change(k, here, { width: wider }))}>
              <Plus className="h-5 w-5" aria-hidden="true" />
            </RoundButton>
          </span>
        </div>
      )}
      {corner && (
        <ChoiceGroup
          label="What is in the corner?"
          value={corner}
          onChange={(v) => apply(setCorner(k, here, v))}
          className="mb-3 !gap-2"
          options={(Object.keys(CORNER_WORDS) as Corner[]).map((v) => ({ value: v, title: CORNER_WORDS[v][0], hint: CORNER_WORDS[v][1] }))}
        />
      )}
      <div className="grid grid-cols-2 gap-2">
        {piece && !fixed && (
          <>
            <BigButton pressed={picking === "change"} onClick={() => setPicking(picking === "change" ? null : "change")}>
              Change it
            </BigButton>
            <BigButton onClick={() => apply(takeOut(k, here))}>
              <Trash2 className="h-5 w-5 shrink-0" aria-hidden="true" /> Take it out
            </BigButton>
          </>
        )}
        {others.map((p) => (
          <BigButton key={p} onClick={() => apply(moveTo(k, here, p))}>
            To the {name(p).toLowerCase()}
          </BigButton>
        ))}
        <BigButton pressed={picking === "add"} onClick={() => setPicking(picking === "add" ? null : "add")} className="last:odd:col-span-2">
          <Plus className="h-5 w-5" aria-hidden="true" /> Add something
        </BigButton>
      </div>
      {picking && (
        <div ref={kinds} role="group" aria-label={picking === "add" ? "What do you want to add?" : "What should it be?"} className="mt-4 scroll-mb-4">
          <p className="mb-2 font-display text-[0.95rem] text-ivory">{picking === "add" ? "What do you want to add?" : "What should it be?"}</p>
          <div className="grid grid-cols-2 gap-2">
            {KINDS.filter((kind) => picking === "add" || kind !== piece?.kind).map((kind) => (
              <BigButton key={kind} onClick={() => apply(picking === "add" ? add(k, at, kind, i < 0 ? undefined : i) : change(k, here, { kind }))} className="!justify-start !px-3">
                <Icon kind={kind} /> {SHORT[kind]}
              </BigButton>
            ))}
          </div>
        </div>
      )}

      {at >= 0 && (
        <div className="mt-5">
          <YesNo
            label="Cabinets on the wall above these?"
            value={hasUppers(k, at)}
            onChange={(on) => {
              setBefore((b) => [...b.slice(-19), k]);
              set(setUppers(k, at, on));
            }}
          />
        </div>
      )}
      <button type="button" onClick={onReset} className="plan-press mt-3 min-h-[44px] font-display text-[0.95rem] text-ivory/80 underline underline-offset-4">
        Use your own layout again
      </button>
    </div>
  );
}

function BigButton({ children, onClick, disabled, pressed, className }: { children: React.ReactNode; onClick: () => void; disabled?: boolean; pressed?: boolean; className?: string }) {
  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        "plan-press inline-flex min-h-[52px] items-center justify-center gap-2 rounded-xl border-2 px-2 text-center font-display text-[0.98rem] leading-tight text-ivory disabled:opacity-35",
        pressed ? "border-ivory" : "border-white/15 hover:border-white/35",
        className,
      )}
    >
      {children}
    </button>
  );
}

const ICONS: Partial<Record<DrawnFloorKind, typeof Droplet>> = { sink: Droplet, range: CookingPot, fridge: Refrigerator, dishwasher: WashingMachine };
function Icon({ kind, className }: { kind: DrawnFloorKind; className?: string }) {
  const I = ICONS[kind];
  if (I) return <I className={cn("h-5 w-5 shrink-0", className)} strokeWidth={1.75} aria-hidden="true" />;
  // the cabinets: a small front
  return (
    <svg viewBox="0 0 24 24" className={cn("h-5 w-5 shrink-0", className)} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round" aria-hidden="true">
      {kind === "open" ? (
        <rect x="4" y="5" width="16" height="14" strokeDasharray="3 2.5" />
      ) : kind === "tall" ? (
        <path d="M7 2h10v20H7zM7 12h10M14 6v3M14 15v3" />
      ) : kind === "oven" ? (
        <path d="M6 2h12v20H6zM6 8h12M6 17h12M9 11h6" />
      ) : kind === "drawers" ? (
        <path d="M4 4h16v16H4zM4 9.3h16M4 14.6h16M10.5 6.7h3M10.5 12h3M10.5 17.3h3" />
      ) : (
        <path d="M4 4h16v16H4zM12 4v16M9.5 10v4M14.5 10v4" />
      )}
    </svg>
  );
}

const TALL: DrawnFloorKind[] = ["fridge", "tall", "oven"];

/** The wall as a row of pieces to scale: wall cabinets on top, the floor pieces below, each one a button. */
function Wall({ list, at, picked, layout, label, onPick }: { list: DrawnFloor[]; at: Place; picked: number; layout: AreaLayout | null; label: string; onPick: (i: number) => void }) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const box = useRef<HTMLDivElement>(null);
  // a wall longer than the screen scrolls along with the piece in hand
  useEffect(() => {
    const el = refs.current[picked];
    const b = box.current;
    if (!el || !b) return;
    const [l, r] = [el.offsetLeft, el.offsetLeft + el.offsetWidth];
    if (l < b.scrollLeft) b.scrollLeft = l - 24;
    else if (r > b.scrollLeft + b.clientWidth) b.scrollLeft = r - b.clientWidth + 24;
  }, [picked, list]);
  const total = Math.max(1, list.reduce((s, p) => s + p.width, 0));
  const big = list.map((_, i) => i).filter((i) => !isSmall(list[i]));
  const run = at >= 0 ? layout?.runs[at] : undefined;
  const uppers = run ? run.pieces.filter((p) => p.kind === "wall" || p.kind === "corner-wall" || p.kind === "hood") : [];
  const pct = (v: number) => `${(v / total) * 100}%`;
  const onKey = (e: KeyboardEvent, i: number) => {
    const dir = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!dir) return;
    e.preventDefault();
    const n = big[(big.indexOf(i) + dir + big.length) % big.length];
    refs.current[n]?.focus();
    onPick(n);
  };
  return (
    <div ref={box} className="overflow-x-auto pb-1 [scrollbar-width:thin]" data-vaul-no-drag>
      {/* at least 2.1 px for an inch: a 12 ft wall fits the folded phone, and an 18 in cabinet is still a fair target */}
      <div className="relative mx-auto" style={{ minWidth: total * 2.1, maxWidth: Math.max(240, total * 5) }}>
        <div className="relative h-[28px]" aria-hidden="true">
          {uppers.map((p) => (
            <span
              key={p.id}
              className={cn("absolute bottom-0 rounded-[3px] border", p.kind === "hood" ? "h-[17px] border-white/30 bg-white/[0.04] [clip-path:polygon(18%_0,82%_0,100%_100%,0_100%)]" : "h-[26px] border-white/25 bg-white/[0.07]")}
              style={{ left: pct(p.x), width: `calc(${pct(p.width)} - 2px)` }}
            />
          ))}
        </div>
        <div role="radiogroup" aria-label={`${label}, left to right`} className="flex h-[78px] items-stretch border-b-2 border-white/25">
          {list.map((p, i) => {
            const on = i === picked;
            const tall = TALL.includes(p.kind);
            if (isSmall(p)) return <span key={i} aria-hidden="true" className="mt-[22px] shrink-0 bg-white/[0.12]" style={{ width: pct(p.width) }} />;
            return (
              <button
                key={i}
                ref={(el) => {
                  refs.current[i] = el;
                }}
                type="button"
                role="radio"
                aria-checked={on}
                aria-label={`${DRAWN_FLOOR[p.kind].name}, ${num(p.width)} in, number ${big.indexOf(i) + 1} of ${big.length}`}
                tabIndex={on || (picked < 0 && i === big[0]) ? 0 : -1}
                onClick={() => onPick(i)}
                onKeyDown={(e) => onKey(e, i)}
                className="plan-press relative flex min-w-0 shrink-0 flex-col justify-end px-px"
                style={{ width: pct(p.width), marginTop: tall ? -28 : 0, height: tall ? 104 : undefined }}
              >
                <span
                  className={cn(
                    "flex w-full flex-col items-center justify-center gap-1 rounded-[4px] border-2 font-display text-[0.82rem] leading-none",
                    tall ? "h-full" : "h-[56px]",
                    p.kind === "open" && "border-dashed",
                    on ? "border-ivory bg-ivory text-ink" : p.kind === "open" ? "border-white/25 text-ivory/80" : "border-white/35 bg-[#2A2622] text-ivory",
                  )}
                >
                  {p.kind === "corner" ? <span className="h-5 w-5 rounded-full border-2 border-current opacity-70" aria-hidden="true" /> : <Icon kind={p.kind} />}
                  <span className="plan-figures">{num(p.width)}</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export default MatchPlan;
