// Edit one room's sizes in plain words. Reusable: the customer flow shows it
// in a bottom sheet, the owner's review page inline.
//
//   <AreaEditor area={area} onChange={setArea} />
//
// Every change calls onChange with the whole updated Area. Lengths are typed
// the way people say them (see LengthField). A small live outline on top shows
// the shape change as you type (turn it off with drawing={false}).
import { useId, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import type { Area, AreaKind, AreaLayout, BarSpec, BuiltinSpec, ClosetSpec, KitchenShape, KitchenSpec, PanelingSpec, VanitySpec } from "@plans/types.ts";
import { syncDrawn } from "@plans/drawn.ts";
import { islandAdvice, layoutArea } from "@plans/layout.ts";
import { WALL_NAMES, keepGiven, mainSizes, wallsFor, withBuiltinType } from "@/lib/plans/areas";
import { completeArea, type CountedArea } from "@/lib/plans/store";
import { formatLength } from "@/lib/plans/units";
import { cn } from "@/lib/utils";
import { BUILTIN_WORDS, DEPTH_WORDS, HEIGHT_CHOICES, PENINSULA_WORDS, checkWords, islandWords, leftOutOf, tightWords } from "./describe";
import { FIELD, fieldEdge } from "./fields";
import { MatchPlan } from "./MatchPlan";
import { RoomOutline } from "./RoomOutline";
import { ChoiceGroup, LengthField, Note, Stepper, YesNo } from "./ui";

export interface AreaEditorProps {
  area: Area;
  onChange: (area: Area) => void;
  /** Show the live plan drawing above the fields (default true). */
  drawing?: boolean;
  /** Show the room name field (default true). */
  nameField?: boolean;
  /** The customer's own room: keeps which sizes they gave, and a size that is still ours says "Sample size". */
  sample?: boolean;
  /** Their plan is on this device: the kitchen is matched to it. */
  hasPlans?: boolean;
  /** Their plan as a picture, for a phone with no room beside the questions: it opens where the kitchen is matched. */
  plan?: ReactNode;
  className?: string;
}

/** "Sample size. Measure from the corner." while the size is still the one we filled in. */
type SizeHint = (key: string, hint?: string) => string | undefined;
/** Saves a room's sizes; `typed` names the size the person just gave. */
type Put<T> = (spec: T, typed?: string) => void;

/** A field the phone keyboard opens for. */
function isTyping(el: Element | null): boolean {
  if (!el) return false;
  if (el instanceof HTMLTextAreaElement) return true;
  return el instanceof HTMLInputElement && !["button", "checkbox", "radio", "range", "submit"].includes(el.type);
}

export function AreaEditor({ area: input, onChange, drawing = true, nameField = true, sample, hasPlans, plan, className }: AreaEditorProps) {
  const area = useMemo(() => completeArea(input), [input]);
  const layout = useMemo(() => {
    try {
      return layoutArea(area);
    } catch {
      return null;
    }
  }, [area]);
  const root = useRef<HTMLDivElement>(null);
  // While a size is being typed on a touch screen, the drawing folds away so the field and
  // "We read that as..." stay in view above the keyboard. With a mouse nothing moves: a
  // button must still be under the pointer when the click ends.
  const [typing, setTyping] = useState(false);
  const check = () => {
    window.setTimeout(() => {
      const el = document.activeElement;
      setTyping(Boolean(root.current && el && root.current.contains(el) && isTyping(el)));
    }, 0);
  };
  const ours = useMemo(() => new Set(sample ? mainSizes(area).filter((s) => s.ours).map((s) => s.key) : []), [area, sample]);
  const hint: SizeHint = (key, more = "") => [ours.has(key) ? "Sample size." : "", more].filter(Boolean).join(" ") || undefined;
  const put = (next: Area, typed?: string) => onChange(sample ? keepGiven(area, next, typed) : next);
  return (
    <div ref={root} className={cn("space-y-6", className)} data-typing={typing || undefined} onFocusCapture={check} onBlurCapture={check}>
      {drawing && (
        // Stays in view only where the screen is tall enough to leave room for the questions.
        <div className={cn("plan-outline z-10 -mx-1 bg-ink-2 px-1 pb-2 pt-1 [@media(min-height:700px)]:sticky [@media(min-height:700px)]:top-0", typing && "[@media(pointer:coarse)]:hidden")}>
          <div className="rounded-2xl border border-white/10 bg-[#141311]">
            <RoomOutline area={area} layout={layout} className="mx-auto h-[132px] max-w-[420px] sm:h-[180px]" />
          </div>
        </div>
      )}
      {area.check && checkNote(area)}
      {area.kind === "kitchen" && <KitchenFields k={area.kitchen!} set={(kitchen, typed) => put({ ...area, kitchen }, typed)} area={area} layout={layout} hint={hint} hasPlans={hasPlans} plan={plan} />}
      {area.kind === "vanity" && <VanityFields v={area.vanity!} set={(vanity, typed) => put({ ...area, vanity }, typed)} hint={hint} />}
      {area.kind === "closet" && <ClosetFields c={area.closet!} set={(closet, typed) => put({ ...area, closet }, typed)} hint={hint} />}
      {area.kind === "paneling" && <PanelingFields p={area.paneling!} set={(paneling, typed) => put({ ...area, paneling }, typed)} hint={hint} />}
      {area.kind === "builtin" && <BuiltinFields b={area.builtin!} set={(builtin, typed) => put({ ...area, builtin }, typed)} hint={hint} />}
      {area.kind === "bar" && <BarFields b={area.bar!} set={(bar, typed) => put({ ...area, bar }, typed)} hint={hint} />}
      {COUNTED.includes(area.kind) && <CountField area={area} onChange={onChange} />}
      {nameField && <NameField value={area.name} onChange={(name) => onChange({ ...area, name })} />}
    </div>
  );
}

export default AreaEditor;

function checkNote(area: Area) {
  const note = checkWords(area);
  if (!note) return null;
  return (
    <p className="rounded-2xl border border-brass/40 bg-brass/[0.07] px-4 py-3 font-display text-[0.95rem] text-ivory">
      <span className="font-medium text-brass">{note.lead}</span>
      {note.rest ? ` ${note.rest}` : null}
    </p>
  );
}

// ------------------------------------------------------------ pieces

/** Rooms that often come more than once (the same vanity in 3 bathrooms). */
export const COUNTED: AreaKind[] = ["kitchen", "vanity", "closet"];
export const MAX_COUNT = 40;

/**
 * "How many of these?" Just one, or more than one: then how many. Usually just
 * one, so the number only shows when the person picks "More than one".
 */
function CountField({ area, onChange }: { area: CountedArea; onChange: (a: Area) => void }) {
  const id = useId();
  const count = Math.max(1, Math.min(MAX_COUNT, Math.round(Number(area.count) || 1)));
  const [many, setMany] = useState(count > 1);
  const set = (n: number) => {
    const next: CountedArea = { ...area };
    if (n > 1) next.count = n;
    else delete next.count;
    onChange(next);
  };
  return (
    <div className="space-y-5">
      <div>
        <p id={id} className="mb-2 font-display text-[0.95rem] text-ivory">
          How many of these?
        </p>
        <ChoiceGroup
          labelledBy={id}
          value={many ? "many" : "one"}
          onChange={(v) => {
            setMany(v === "many");
            set(v === "many" ? Math.max(2, count) : 1);
          }}
          className="plan-pair grid-cols-2"
          options={[
            { value: "one", title: "Just one" },
            { value: "many", title: "More than one", hint: "The same sizes, more than once" },
          ]}
        />
      </div>
      {many && <Stepper label="How many?" value={Math.max(2, count)} min={2} max={MAX_COUNT} onChange={set} />}
    </div>
  );
}

function NameField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-2 block font-display text-[0.95rem] text-ivory">
        Room name
      </label>
      <input
        id={id}
        type="text"
        value={value}
        maxLength={60}
        autoComplete="off"
        onChange={(e) => onChange(e.target.value)}
        placeholder="Kitchen"
        className={cn(FIELD, fieldEdge(false), "w-full text-[1rem]")}
      />
    </div>
  );
}

function More({ children, label = "More details" }: { children: ReactNode; label?: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const inside = useRef<HTMLDivElement>(null);
  return (
    <div className="border-t border-white/10 pt-4">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        // A size that still needs an answer is never folded out of sight.
        onClick={() => setOpen((o) => !o || Boolean(inside.current?.querySelector("[data-size-trouble]")))}
        className="plan-press flex min-h-[44px] w-full items-center justify-between font-display text-[0.95rem] text-ivory/80"
      >
        {label}
        <ChevronDown className={cn("h-5 w-5 transition-transform duration-200", open && "rotate-180")} aria-hidden="true" />
      </button>
      <div ref={inside} id={id} hidden={!open} className="space-y-6 pt-3">
        {children}
      </div>
    </div>
  );
}

function ShapeIcon({ shape }: { shape: KitchenShape }) {
  const d: Record<KitchenShape, string> = {
    "one-wall": "M6 8h28",
    L: "M6 8h28M6 8v24",
    U: "M6 32V8h28v24",
    galley: "M6 8h28M6 32h28",
  };
  return (
    <svg viewBox="0 0 40 40" className="h-10 w-10 shrink-0 text-brass" aria-hidden="true">
      <rect x="2" y="2" width="36" height="36" rx="5" fill="none" stroke="currentColor" strokeOpacity="0.25" />
      <path d={d[shape]} fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" />
    </svg>
  );
}

/** How to measure a wall of cabinets, in a few words. */
const WALL_HINTS: Record<KitchenShape, string> = {
  "one-wall": "",
  L: "Measure from the corner.",
  U: "Measure from the corner.",
  galley: "",
};

/** The wall the sink and its window are on most of the time (the back wall of a U). */
const mainWall = (shape: KitchenShape) => (shape === "U" ? 1 : 0);

/** One small button inside a note. */
function NoteButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="lux-btn-ghost !min-h-[44px] !px-4 !text-[0.9rem]">
      {children}
    </button>
  );
}

/** A row of things to tap on or off. */
function Toggle({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "plan-press inline-flex min-h-[44px] items-center gap-2 rounded-full border px-4 font-display text-[0.95rem]",
        on ? "border-brass bg-brass/[0.1] text-ivory" : "border-white/15 text-ivory/70 hover:border-white/35",
      )}
    >
      <span aria-hidden="true" className={cn("h-2 w-2 rounded-full", on ? "bg-brass" : "bg-white/25")} />
      {children}
    </button>
  );
}

/** Top depth for an island or peninsula: 40 in leaves knee room for seats (15 in overhang), 30 in without seats. */
function topDepth(seats: boolean): number {
  return seats ? 40 : 30;
}

function KitchenFields({
  k,
  set: save,
  area,
  layout,
  hint,
  hasPlans,
  plan,
}: {
  k: KitchenSpec;
  set: Put<KitchenSpec>;
  area: Area;
  layout: AreaLayout | null;
  hint: SizeHint;
  hasPlans?: boolean;
  plan?: ReactNode;
}) {
  const [moved, setMoved] = useState("");
  // A size or an answer changed: what stands where changes with it, or we say that it could not.
  const set: Put<KitchenSpec> = (next, typed) => {
    if (!next.drawn) return save(next, typed);
    const s = syncDrawn(next, k);
    setMoved(s.text || "");
    save(s.kitchen, typed);
  };
  const shapeId = useId();
  const windowId = useId();
  const upperId = useId();
  const stopsId = useId();
  const names = WALL_NAMES[k.shape];
  const walls = wallsFor(k.shape, k.walls || []);
  const app = k.appliances;
  const main = mainWall(k.shape);
  const advice = useMemo(() => (k.island ? islandAdvice(k) : undefined), [k]);
  const noPeninsula = Boolean(k.peninsula && layout?.checks.some((c) => c.id === "peninsula" && !c.ok));
  const tight = layout ? tightWords(leftOutOf(area, layout)) : "";
  const setShape = (shape: KitchenShape) => {
    const next = wallsFor(shape, k.walls || []);
    set({
      ...k,
      shape,
      walls: next,
      // A peninsula only fits one-wall and L kitchens, and nobody is asked about an island between two facing walls.
      peninsula: shape === "one-wall" || shape === "L" ? k.peninsula : undefined,
      island: shape === "galley" ? undefined : k.island,
      window: k.window ? { ...k.window, wall: mainWall(shape) } : undefined,
    });
  };
  const tooDeep = Boolean(layout?.checks.some((c) => c.id === "depth" && !c.ok));
  const across = (
    <div>
      <LengthField
        label="How far is it to the wall across?"
        hint={k.shape === "galley" ? "From wall to wall, behind the cabinets." : "From the wall behind the cabinets to the wall across the room."}
        value={k.across}
        min={60}
        max={600}
        start={k.shape === "galley" ? 96 : 144}
        onChange={(v) => set({ ...k, across: v })}
        onClear={() => set({ ...k, across: undefined })}
      />
      {tooDeep && (
        <Note role="status" className="mt-3">
          {DEPTH_WORDS}
        </Note>
      )}
    </div>
  );
  return (
    <>
      <div>
        <p id={shapeId} className="mb-3 font-display text-[0.95rem] text-ivory">
          Shape of the cabinets
        </p>
        <ChoiceGroup
          labelledBy={shapeId}
          value={k.shape}
          onChange={setShape}
          layout="tile"
          className="!gap-2 grid-cols-4"
          cardClassName="plan-shape !items-center !gap-2 text-center !px-1 !pb-2.5 !pt-3"
          options={[
            { value: "one-wall", title: "One wall", visual: <ShapeIcon shape="one-wall" /> },
            { value: "L", title: "L shape", visual: <ShapeIcon shape="L" /> },
            { value: "U", title: "U shape", visual: <ShapeIcon shape="U" /> },
            { value: "galley", title: "Two walls", visual: <ShapeIcon shape="galley" /> },
          ]}
        />
      </div>

      <div className="space-y-4">
        {walls.map((w, i) => (
          <LengthField
            key={`${k.shape}-${i}`}
            label={`How long is the ${names[i]} of cabinets?`}
            hint={hint(`wall-${i}`, WALL_HINTS[k.shape])}
            value={w}
            min={12}
            max={600}
            onChange={(v) => {
              const next = [...walls];
              next[i] = v;
              set({ ...k, walls: next }, `wall-${i}`);
            }}
          />
        ))}
        {k.shape === "galley" && across}
      </div>

      {(k.shape !== "galley" || k.island) && (
        <div className="space-y-5">
          <YesNo
            label="Is there an island?"
            value={Boolean(k.island)}
            onChange={(on) => set({ ...k, island: on ? k.island || { length: 96, depth: topDepth(true), seats: true } : undefined, across: on || k.shape === "galley" ? k.across : undefined })}
          />
          {k.island && advice && !advice.ok && (
            <Note role="status">
              <p>{islandWords(advice)}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {advice.fits && <NoteButton onClick={() => set({ ...k, island: advice.fits })}>Make it smaller: {formatLength(advice.fits.length)}</NoteButton>}
                <NoteButton onClick={() => set({ ...k, island: undefined })}>No island</NoteButton>
              </div>
            </Note>
          )}
          {k.island && (
            <>
              <LengthField
                label="Island length"
                hint={hint("island")}
                value={k.island.length}
                min={24}
                max={240}
                onChange={(length) => set({ ...k, island: { ...k.island!, length } }, "island")}
              />
              <YesNo label="Seats at the island?" value={k.island.seats} onChange={(seats) => set({ ...k, island: { ...k.island!, seats, depth: topDepth(seats) } })} />
              {k.shape !== "galley" && across}
            </>
          )}
        </div>
      )}

      {(k.shape === "one-wall" || k.shape === "L") && (
        <div className="space-y-5">
          <YesNo
            label="Is there a peninsula?"
            hint="A counter that sticks out from the end of the cabinets, open on three sides."
            value={Boolean(k.peninsula)}
            onChange={(on) => set({ ...k, peninsula: on ? k.peninsula || { length: 72, depth: topDepth(true), seats: true } : undefined })}
          />
          {noPeninsula && (
            <Note role="status">
              <p>{PENINSULA_WORDS}</p>
              <div className="mt-3">
                <NoteButton onClick={() => set({ ...k, peninsula: undefined })}>No peninsula</NoteButton>
              </div>
            </Note>
          )}
          {k.peninsula && (
            <>
              <LengthField
                label="Peninsula length"
                hint={hint("peninsula", "From the wall cabinets to its open end.")}
                value={k.peninsula.length}
                min={24}
                max={180}
                onChange={(length) => set({ ...k, peninsula: { ...k.peninsula!, length } }, "peninsula")}
              />
              <YesNo
                label="Seats at the peninsula?"
                value={k.peninsula.seats}
                onChange={(seats) => set({ ...k, peninsula: { ...k.peninsula!, seats, depth: topDepth(seats) } })}
              />
            </>
          )}
        </div>
      )}

      {moved && (
        <Note role="status">
          {moved}
        </Note>
      )}
      <MatchPlan area={area} k={k} set={save} names={names} hasPlans={hasPlans} plan={plan} />

      <div className="space-y-5">
        {!k.drawn && <YesNo label="Cabinets on the wall above the counter?" value={k.uppers} onChange={(uppers) => set({ ...k, uppers })} />}
        {k.uppers && (
          <>
            <div>
              <p id={upperId} className="mb-2 font-display text-[0.95rem] text-ivory">
                How tall are those cabinets?
              </p>
              <ChoiceGroup
                labelledBy={upperId}
                value={String(k.upperHeight || 36) as "30" | "36" | "42"}
                onChange={(v) => set({ ...k, upperHeight: Number(v) })}
                layout="tile"
                className="plan-tight !gap-2 grid-cols-3"
                cardClassName="!items-center text-center !px-1"
                options={[...HEIGHT_CHOICES]}
              />
            </div>
            <CeilingField k={k} set={set} />
          </>
        )}
        {!k.drawn && <YesNo
          label="Is there a window above the counter?"
          value={Boolean(k.window)}
          onChange={(on) => set({ ...k, window: on ? k.window || { wall: main, width: 36 } : undefined })}
        />}
        {!k.drawn && k.window && (
          <>
            {walls.length > 1 && (
              <div>
                <p id={windowId} className="mb-2 font-display text-[0.95rem] text-ivory">
                  Which wall is the window on?
                </p>
                <ChoiceGroup
                  labelledBy={windowId}
                  value={String(k.window.wall)}
                  onChange={(v) => set({ ...k, window: { ...k.window!, wall: Number(v) } })}
                  layout="tile"
                  className={cn("plan-tight !gap-2", walls.length === 3 ? "grid-cols-3" : "grid-cols-2")}
                  cardClassName="!items-center text-center !px-1"
                  options={names.map((n, i) => ({ value: String(i), title: `${n.charAt(0).toUpperCase()}${n.slice(1)}` }))}
                />
              </div>
            )}
            <LengthField
              label="How wide is the window?"
              hint="With its frame. We put no cabinets there."
              unit="in"
              value={k.window.width}
              min={12}
              max={Math.max(12, Math.min(144, walls[k.window.wall] || 144))}
              onChange={(width) => set({ ...k, window: { ...k.window!, width } })}
            />
          </>
        )}
      </div>

      {!k.drawn && <Stepper
        label="Tall pantry units"
        value={k.tallUnits || 0}
        min={0}
        max={4}
        onChange={(tallUnits) => set({ ...k, tallUnits })}
        format={(v) => (v === 0 ? "None" : String(v))}
      />}

      {k.drawn && app.range && <YesNo label="A hood over the stove?" value={app.hood} onChange={(hood) => set({ ...k, appliances: { ...app, hood } })} />}
      {!k.drawn && <div>
        <p className="mb-3 font-display text-[0.95rem] text-ivory">In the kitchen</p>
        <div className="flex flex-wrap gap-2">
          {(
            [
              ["sink", "Sink"],
              ["dishwasher", "Dishwasher"],
              ["range", "Stove"],
              ["fridge", "Fridge"],
              ["hood", "Hood"],
            ] as const
          ).map(([key, label]) => (
            <Toggle key={key} on={Boolean(app[key])} onClick={() => set({ ...k, appliances: { ...app, [key]: !app[key] } })}>
              {label}
            </Toggle>
          ))}
        </div>
        <p className="mt-2 font-display text-sm text-stone">Tap to add or take away. We leave the right space for each one.</p>
        {tight && (
          <Note role="status" className="mt-3">
            {tight}
          </Note>
        )}
      </div>}

      <More>
        {!k.drawn && app.range && (
          <WidthChoice label="Stove width" value={app.rangeWidth || 30} onChange={(rangeWidth) => set({ ...k, appliances: { ...app, rangeWidth } })} />
        )}
        {!k.drawn && app.fridge && (
          <WidthChoice label="Fridge width" value={app.fridgeWidth || 36} onChange={(fridgeWidth) => set({ ...k, appliances: { ...app, fridgeWidth } })} />
        )}
        {!k.uppers && <CeilingField k={k} set={set} />}
        <div>
          <p id={stopsId} className="mb-3 font-display text-[0.95rem] text-ivory">
            Does a wall stop the cabinets? <span className="text-stone">(optional)</span>
          </p>
          <div role="group" aria-labelledby={stopsId} className="flex flex-wrap gap-2">
            {(
              [
                ["left", "On the left"],
                ["right", "On the right"],
              ] as const
            ).map(([side, label]) => (
              <Toggle
                key={side}
                on={Boolean(k.stops?.[side])}
                onClick={() => {
                  const next = { left: Boolean(k.stops?.left), right: Boolean(k.stops?.right), [side]: !k.stops?.[side] };
                  set({ ...k, stops: next.left || next.right ? next : undefined });
                }}
              >
                {label}
              </Toggle>
            ))}
          </div>
          <p className="mt-2 font-display text-sm text-stone">Left and right as you face the cabinets.</p>
        </div>
      </More>
    </>
  );
}

/** Cabinets can go higher than we draw them: above 8 ft 6 in we say so. */
const HIGH_CEILING_IN = 102;

function CeilingField({ k, set }: { k: KitchenSpec; set: (k: KitchenSpec) => void }) {
  const ceiling = k.ceiling || 96;
  return (
    <LengthField
      label="How high is the ceiling?"
      hint={ceiling > HIGH_CEILING_IN ? "We will show you options up to the ceiling." : "Most ceilings are 8 ft."}
      value={ceiling}
      min={84}
      max={180}
      onChange={(v) => set({ ...k, ceiling: v })}
    />
  );
}

function WidthChoice({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  const id = useId();
  return (
    <div>
      <p id={id} className="mb-2 font-display text-[0.95rem] text-ivory">
        {label}
      </p>
      <ChoiceGroup
        labelledBy={id}
        value={String(value)}
        onChange={(v) => onChange(Number(v))}
        layout="tile"
        className="plan-tight !gap-2 grid-cols-3"
        cardClassName="!items-center text-center !px-1"
        options={[
          { value: "24", title: "24 in", hint: "Small" },
          { value: "30", title: "30 in", hint: "Standard" },
          // A plan can show a wider one: it stays as it was read.
          value > 36 ? { value: String(value), title: `${value} in`, hint: "Extra wide" } : { value: "36", title: "36 in", hint: "Wide" },
        ]}
      />
    </div>
  );
}

/** Two sinks need this much width, side by side. */
const TWO_SINKS_IN = 60;

function VanityFields({ v, set, hint }: { v: VanitySpec; set: Put<VanitySpec>; hint: SizeHint }) {
  const mountId = useId();
  const sinkId = useId();
  return (
    <>
      <LengthField
        label="How wide is the vanity?"
        unit="in"
        hint={hint("width")}
        value={v.width}
        min={12}
        max={144}
        onChange={(width) => set({ ...v, width, sinks: width < TWO_SINKS_IN ? 1 : v.sinks }, "width")}
      />
      <div>
        <p id={sinkId} className="mb-2 font-display text-[0.95rem] text-ivory">
          Sinks
        </p>
        <ChoiceGroup
          labelledBy={sinkId}
          value={String(v.sinks) as "1" | "2"}
          onChange={(s) => set({ ...v, sinks: s === "2" ? 2 : 1 })}
          className="plan-tight grid-cols-2"
          options={[
            { value: "1", title: "One sink" },
            { value: "2", title: "Two sinks", hint: v.width < TWO_SINKS_IN ? "Needs 5 ft or more" : undefined, disabled: v.width < TWO_SINKS_IN },
          ]}
        />
      </div>
      <div>
        <p id={mountId} className="mb-2 font-display text-[0.95rem] text-ivory">
          How it sits
        </p>
        <ChoiceGroup
          labelledBy={mountId}
          value={v.mount}
          onChange={(mount) => set({ ...v, mount })}
          className="grid-cols-1 sm:grid-cols-2"
          options={[
            { value: "floating", title: "Floating", hint: "Hung on the wall, floor shows below" },
            { value: "standing", title: "On the floor", hint: "Classic, down to the floor" },
          ]}
        />
      </div>
      <More>
        <LengthField label="Depth" unit="in" value={v.depth} min={12} max={30} onChange={(depth) => set({ ...v, depth })} />
      </More>
    </>
  );
}

function ClosetFields({ c, set, hint }: { c: ClosetSpec; set: Put<ClosetSpec>; hint: SizeHint }) {
  const typeId = useId();
  const walls = c.type === "reach-in" ? [c.walls[0] || 72] : c.walls.length ? c.walls : [72];
  return (
    <>
      <div>
        <p id={typeId} className="mb-2 font-display text-[0.95rem] text-ivory">
          Kind of closet
        </p>
        <ChoiceGroup
          labelledBy={typeId}
          value={c.type}
          onChange={(type) => set({ ...c, type, walls: type === "reach-in" ? [walls[0]] : c.walls.length > 1 ? c.walls : [walls[0], 60] })}
          className="grid-cols-1 sm:grid-cols-2"
          options={[
            { value: "reach-in", title: "Reach-in", hint: "Along one wall" },
            { value: "walk-in", title: "Walk-in", hint: "You step inside" },
          ]}
        />
      </div>
      {c.type === "walk-in" && (
        <Stepper
          label="Walls with storage"
          value={walls.length}
          min={1}
          max={3}
          onChange={(n) => {
            const next = walls.slice(0, n);
            while (next.length < n) next.push(60);
            set({ ...c, walls: next });
          }}
        />
      )}
      <div className="space-y-5">
        {walls.map((w, i) => (
          <LengthField
            key={`${c.type}-${i}`}
            label={walls.length > 1 ? `How wide is wall ${i + 1}?` : "How wide is the closet?"}
            hint={hint(`wall-${i}`)}
            value={w}
            min={18}
            max={360}
            onChange={(v) => {
              const next = [...walls];
              next[i] = v;
              set({ ...c, walls: next }, `wall-${i}`);
            }}
          />
        ))}
      </div>
      <LengthField label="How tall?" hint={hint("height")} value={c.height} min={36} max={144} onChange={(height) => set({ ...c, height }, "height")} />
      <YesNo label="Doors on the closet?" value={c.doors} yes="With doors" no="Open shelves" onChange={(doors) => set({ ...c, doors })} />
    </>
  );
}

function PanelingFields({ p, set, hint }: { p: PanelingSpec; set: Put<PanelingSpec>; hint: SizeHint }) {
  const id = useId();
  return (
    <>
      <LengthField label="How long is the wall?" hint={hint("length")} value={p.length} min={12} max={720} onChange={(length) => set({ ...p, length }, "length")} />
      <LengthField label="How tall are the panels?" hint={hint("height")} value={p.height} min={12} max={180} onChange={(height) => set({ ...p, height }, "height")} />
      <div>
        <p id={id} className="mb-2 font-display text-[0.95rem] text-ivory">
          Panel look
        </p>
        <ChoiceGroup
          labelledBy={id}
          value={p.style}
          onChange={(style) => set({ ...p, style })}
          className="grid-cols-1 sm:grid-cols-3"
          options={[
            { value: "flat", title: "Flat", hint: "Smooth and simple" },
            { value: "shaker", title: "Framed", hint: "A frame on each panel" },
            { value: "fluted", title: "Fluted", hint: "Soft vertical grooves" },
          ]}
        />
      </div>
    </>
  );
}

function BuiltinFields({ b, set, hint }: { b: BuiltinSpec; set: Put<BuiltinSpec>; hint: SizeHint }) {
  const id = useId();
  const types = Object.keys(BUILTIN_WORDS) as Array<BuiltinSpec["type"]>;
  return (
    <>
      <div>
        <p id={id} className="mb-2 font-display text-[0.95rem] text-ivory">
          What is it?
        </p>
        <ChoiceGroup
          labelledBy={id}
          value={b.type}
          onChange={(type) => set(withBuiltinType(b, type))}
          className="plan-tight grid-cols-2 sm:grid-cols-3"
          options={types.map((t) => ({ value: t, title: BUILTIN_WORDS[t] }))}
        />
      </div>
      <LengthField label="How long?" hint={hint("length")} value={b.length} min={12} max={480} onChange={(length) => set({ ...b, length }, "length")} />
      {/* Every desk is desk height, so nobody has to know it. */}
      {b.type !== "desk" && (
        <LengthField
          label="How tall?"
          hint={hint("height")}
          unit={b.type === "bench" ? "in" : "ft"}
          value={b.height}
          min={12}
          max={b.type === "bench" ? 36 : 144}
          onChange={(height) => set({ ...b, height }, "height")}
        />
      )}
      <More>
        <LengthField label="Depth" unit="in" value={b.depth} min={8} max={36} onChange={(depth) => set({ ...b, depth })} />
      </More>
    </>
  );
}

function BarFields({ b, set, hint }: { b: BarSpec; set: Put<BarSpec>; hint: SizeHint }) {
  return (
    <>
      <LengthField label="How long is the bar?" hint={hint("length")} value={b.length} min={36} max={480} onChange={(length) => set({ ...b, length }, "length")} />
      <YesNo label="Seats at the bar?" value={b.seats} onChange={(seats) => set({ ...b, seats })} />
      <YesNo label="Cabinets on the wall behind the bar?" value={b.backBar} onChange={(backBar) => set({ ...b, backBar })} />
    </>
  );
}
