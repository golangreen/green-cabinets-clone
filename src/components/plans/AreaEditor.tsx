// Edit one room's sizes in plain words. Reusable: the customer flow shows it
// in a bottom sheet, the owner's review page inline.
//
//   <AreaEditor area={area} onChange={setArea} />
//
// Every change calls onChange with the whole updated Area. Lengths are typed
// the way people say them (see LengthField). A small live drawing on top shows
// the shape change as you type (turn it off with drawing={false}).
import { useId, useRef, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import type { Area, AreaKind, BarSpec, BuiltinSpec, ClosetSpec, KitchenShape, KitchenSpec, PanelingSpec, VanitySpec } from "@plans/types.ts";
import { completeArea, type CountedArea } from "@/lib/plans/store";
import { cn } from "@/lib/utils";
import { AreaDrawing } from "./AreaDrawing";
import { BUILTIN_WORDS, checkWords } from "./describe";
import { ChoiceGroup, LengthField, Stepper, YesNo } from "./ui";

export interface AreaEditorProps {
  area: Area;
  onChange: (area: Area) => void;
  /** Show the live plan drawing above the fields (default true). */
  drawing?: boolean;
  /** Show the room name field (default true). */
  nameField?: boolean;
  className?: string;
}

/** A field the phone keyboard opens for. */
function isTyping(el: Element | null): boolean {
  if (!el) return false;
  if (el instanceof HTMLTextAreaElement) return true;
  return el instanceof HTMLInputElement && !["button", "checkbox", "radio", "range", "submit"].includes(el.type);
}

export function AreaEditor({ area: input, onChange, drawing = true, nameField = true, className }: AreaEditorProps) {
  const area = completeArea(input);
  const root = useRef<HTMLDivElement>(null);
  // While a size is being typed, the drawing folds away so the field and
  // "We read that as..." stay in view above the keyboard.
  const [typing, setTyping] = useState(false);
  const check = () => {
    window.setTimeout(() => {
      const el = document.activeElement;
      setTyping(Boolean(root.current && el && root.current.contains(el) && isTyping(el)));
    }, 0);
  };
  return (
    <div ref={root} className={cn("space-y-7", className)} data-typing={typing || undefined} onFocusCapture={check} onBlurCapture={check}>
      {drawing && (
        <div className={cn("sticky top-0 z-10 -mx-1 bg-ink-2 px-1 pb-3 pt-1", typing && "hidden")}>
          <div className="rounded-2xl border border-white/10 bg-[#141311] p-3">
            <AreaDrawing area={area} className="mx-auto h-[150px] w-full max-w-[420px] sm:h-[190px]" />
          </div>
        </div>
      )}
      {area.check && checkNote(area)}
      {area.kind === "kitchen" && <KitchenFields k={area.kitchen!} set={(kitchen) => onChange({ ...area, kitchen })} />}
      {area.kind === "vanity" && <VanityFields v={area.vanity!} set={(vanity) => onChange({ ...area, vanity })} />}
      {area.kind === "closet" && <ClosetFields c={area.closet!} set={(closet) => onChange({ ...area, closet })} />}
      {area.kind === "paneling" && <PanelingFields p={area.paneling!} set={(paneling) => onChange({ ...area, paneling })} />}
      {area.kind === "builtin" && <BuiltinFields b={area.builtin!} set={(builtin) => onChange({ ...area, builtin })} />}
      {area.kind === "bar" && <BarFields b={area.bar!} set={(bar) => onChange({ ...area, bar })} />}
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
          className="grid-cols-2"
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
        className="h-12 w-full rounded-xl border border-white/15 bg-white/[0.04] px-4 font-display text-[1rem] text-ivory placeholder:text-ivory/30 focus:outline-none focus-visible:outline-2 focus-visible:outline-brass"
      />
    </div>
  );
}

function More({ children, label = "More details" }: { children: ReactNode; label?: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="border-t border-white/10 pt-4">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
        className="plan-press flex min-h-[44px] w-full items-center justify-between font-display text-[0.95rem] text-ivory/80"
      >
        {label}
        <ChevronDown className={cn("h-5 w-5 transition-transform duration-200", open && "rotate-180")} aria-hidden="true" />
      </button>
      <div id={id} hidden={!open} className="space-y-6 pt-3">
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

const WALL_NAMES: Record<KitchenShape, string[]> = {
  "one-wall": ["Cabinet wall"],
  L: ["Long wall", "Side wall"],
  U: ["Left wall", "Back wall", "Right wall"],
  galley: ["First wall", "Facing wall"],
};

function wallsFor(shape: KitchenShape, walls: number[]): number[] {
  const n = shape === "one-wall" ? 1 : shape === "U" ? 3 : 2;
  const longest = Math.max(...walls, 120);
  if (shape === "U") {
    if (walls.length === 3) return walls;
    if (walls.length === 2) return [walls[1], walls[0], walls[1]];
    return [96, walls[0] || 120, 96];
  }
  if (walls.length >= n) return walls.slice(0, n);
  const out = [...walls];
  while (out.length < n) out.push(shape === "galley" ? longest : 96);
  return out;
}

/** Top depth for an island or peninsula: 40 in leaves knee room for seats (15 in overhang), 30 in without seats. */
function topDepth(seats: boolean): number {
  return seats ? 40 : 30;
}

function KitchenFields({ k, set }: { k: KitchenSpec; set: (k: KitchenSpec) => void }) {
  const shapeId = useId();
  const upperId = useId();
  const names = WALL_NAMES[k.shape];
  const walls = wallsFor(k.shape, k.walls || []);
  const app = k.appliances;
  return (
    <>
      <div>
        <p id={shapeId} className="mb-3 font-display text-[0.95rem] text-ivory">
          Shape of the cabinets
        </p>
        <ChoiceGroup
          labelledBy={shapeId}
          value={k.shape}
          onChange={(shape) =>
            // A peninsula only fits one-wall and L kitchens.
            set({ ...k, shape, walls: wallsFor(shape, k.walls || []), peninsula: shape === "one-wall" || shape === "L" ? k.peninsula : undefined })
          }
          layout="tile"
          className="grid-cols-2 sm:grid-cols-4"
          cardClassName="!items-center text-center !pt-4"
          options={[
            { value: "one-wall", title: "One wall", visual: <ShapeIcon shape="one-wall" /> },
            { value: "L", title: "L shape", visual: <ShapeIcon shape="L" /> },
            { value: "U", title: "U shape", visual: <ShapeIcon shape="U" /> },
            { value: "galley", title: "Two walls facing", visual: <ShapeIcon shape="galley" /> },
          ]}
        />
      </div>

      <div className="space-y-5">
        {walls.map((w, i) => (
          <LengthField
            key={`${k.shape}-${i}`}
            label={`${names[i]}, cabinet length`}
            value={w}
            min={12}
            max={600}
            onChange={(v) => {
              const next = [...walls];
              next[i] = v;
              set({ ...k, walls: next });
            }}
          />
        ))}
      </div>

      <div className="space-y-5">
        <YesNo
          label="Is there an island?"
          value={Boolean(k.island)}
          onChange={(on) => set({ ...k, island: on ? k.island || { length: 96, depth: topDepth(true), seats: true } : undefined })}
        />
        {k.island && (
          <>
            <LengthField label="Island length" value={k.island.length} min={24} max={240} onChange={(length) => set({ ...k, island: { ...k.island!, length } })} />
            <YesNo label="Seats at the island?" value={k.island.seats} onChange={(seats) => set({ ...k, island: { ...k.island!, seats, depth: topDepth(seats) } })} />
          </>
        )}
      </div>

      {(k.shape === "one-wall" || k.shape === "L") && (
        <div className="space-y-5">
          <YesNo
            label="Is there a peninsula?"
            hint="A counter that sticks out from the end of the cabinets, open on three sides."
            value={Boolean(k.peninsula)}
            onChange={(on) => set({ ...k, peninsula: on ? k.peninsula || { length: 72, depth: topDepth(true), seats: true } : undefined })}
          />
          {k.peninsula && (
            <>
              <LengthField
                label="Peninsula length"
                hint="From the wall cabinets to its open end."
                value={k.peninsula.length}
                min={24}
                max={180}
                onChange={(length) => set({ ...k, peninsula: { ...k.peninsula!, length } })}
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

      <div className="space-y-5">
        <YesNo label="Cabinets on the wall above the counter?" value={k.uppers} onChange={(uppers) => set({ ...k, uppers })} />
        {k.uppers && (
          <div>
            <p id={upperId} className="mb-2 font-display text-[0.95rem] text-ivory">
              How tall?
            </p>
            <ChoiceGroup
              labelledBy={upperId}
              value={String(k.upperHeight || 36) as "30" | "36" | "42"}
              onChange={(v) => set({ ...k, upperHeight: Number(v) })}
              className="grid-cols-1 sm:grid-cols-3"
              options={[
                { value: "30", title: "Shorter", hint: "30 in" },
                { value: "36", title: "Standard", hint: "36 in" },
                { value: "42", title: "Up to the ceiling", hint: "42 in" },
              ]}
            />
          </div>
        )}
      </div>

      <Stepper
        label="Tall pantry units"
        value={k.tallUnits || 0}
        min={0}
        max={4}
        onChange={(tallUnits) => set({ ...k, tallUnits })}
        format={(v) => (v === 0 ? "None" : String(v))}
      />

      <div>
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
          ).map(([key, label]) => {
            const on = Boolean(app[key]);
            return (
              <button
                key={key}
                type="button"
                aria-pressed={on}
                onClick={() => set({ ...k, appliances: { ...app, [key]: !on } })}
                className={cn(
                  "plan-press inline-flex min-h-[44px] items-center gap-2 rounded-full border px-4 font-display text-[0.95rem]",
                  on ? "border-brass bg-brass/[0.1] text-ivory" : "border-white/15 text-ivory/60 hover:border-white/35",
                )}
              >
                <span aria-hidden="true" className={cn("h-2 w-2 rounded-full", on ? "bg-brass" : "bg-white/25")} />
                {label}
              </button>
            );
          })}
        </div>
        <p className="mt-2 font-display text-sm text-stone">Tap to add or take away. We leave the right space for each one.</p>
      </div>

      <More>
        {app.range && (
          <WidthChoice label="Stove width" value={app.rangeWidth || 30} onChange={(rangeWidth) => set({ ...k, appliances: { ...app, rangeWidth } })} />
        )}
        {app.fridge && (
          <WidthChoice label="Fridge width" value={app.fridgeWidth || 36} onChange={(fridgeWidth) => set({ ...k, appliances: { ...app, fridgeWidth } })} />
        )}
        <LengthField label="Ceiling height" value={k.ceiling || 96} min={84} max={180} onChange={(ceiling) => set({ ...k, ceiling })} />
      </More>
    </>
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
        value={String(value) as "30" | "36"}
        onChange={(v) => onChange(Number(v))}
        className="grid-cols-2"
        options={[
          { value: "30", title: "30 in", hint: "Standard" },
          { value: "36", title: "36 in", hint: "Wide" },
        ]}
      />
    </div>
  );
}

function VanityFields({ v, set }: { v: VanitySpec; set: (v: VanitySpec) => void }) {
  const mountId = useId();
  const sinkId = useId();
  return (
    <>
      <LengthField label="Width" unit="in" value={v.width} min={12} max={144} onChange={(width) => set({ ...v, width, sinks: width < 48 ? 1 : v.sinks })} />
      <div>
        <p id={sinkId} className="mb-2 font-display text-[0.95rem] text-ivory">
          Sinks
        </p>
        <ChoiceGroup
          labelledBy={sinkId}
          value={String(v.sinks) as "1" | "2"}
          onChange={(s) => set({ ...v, sinks: s === "2" ? 2 : 1 })}
          className="grid-cols-2"
          options={[
            { value: "1", title: "One sink" },
            { value: "2", title: "Two sinks", hint: v.width < 48 ? "Needs 4 ft or more" : undefined, disabled: v.width < 48 },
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

function ClosetFields({ c, set }: { c: ClosetSpec; set: (c: ClosetSpec) => void }) {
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
            label={walls.length > 1 ? `Wall ${i + 1}, width` : "Width"}
            value={w}
            min={18}
            max={360}
            onChange={(v) => {
              const next = [...walls];
              next[i] = v;
              set({ ...c, walls: next });
            }}
          />
        ))}
      </div>
      <LengthField label="Height" value={c.height} min={36} max={144} onChange={(height) => set({ ...c, height })} />
      <YesNo label="Doors on the closet?" value={c.doors} yes="With doors" no="Open shelves" onChange={(doors) => set({ ...c, doors })} />
    </>
  );
}

function PanelingFields({ p, set }: { p: PanelingSpec; set: (p: PanelingSpec) => void }) {
  const id = useId();
  return (
    <>
      <LengthField label="Wall length" value={p.length} min={12} max={720} onChange={(length) => set({ ...p, length })} />
      <LengthField label="Height" value={p.height} min={12} max={180} onChange={(height) => set({ ...p, height })} />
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

function BuiltinFields({ b, set }: { b: BuiltinSpec; set: (b: BuiltinSpec) => void }) {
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
          onChange={(type) => set({ ...b, type, depth: type === "bench" ? 18 : type === "desk" ? 24 : type === "pantry" ? 16 : b.depth })}
          className="grid-cols-2 sm:grid-cols-3"
          options={types.map((t) => ({ value: t, title: BUILTIN_WORDS[t] }))}
        />
      </div>
      <LengthField label="Length" value={b.length} min={12} max={480} onChange={(length) => set({ ...b, length })} />
      <LengthField label="Height" value={b.height} min={12} max={144} onChange={(height) => set({ ...b, height })} />
      <More>
        <LengthField label="Depth" unit="in" value={b.depth} min={8} max={36} onChange={(depth) => set({ ...b, depth })} />
      </More>
    </>
  );
}

function BarFields({ b, set }: { b: BarSpec; set: (b: BarSpec) => void }) {
  return (
    <>
      <LengthField label="Bar length" value={b.length} min={36} max={480} onChange={(length) => set({ ...b, length })} />
      <YesNo label="Seats at the bar?" value={b.seats} onChange={(seats) => set({ ...b, seats })} />
      <YesNo label="Cabinets on the wall behind the bar?" value={b.backBar} onChange={(backBar) => set({ ...b, backBar })} />
    </>
  );
}
