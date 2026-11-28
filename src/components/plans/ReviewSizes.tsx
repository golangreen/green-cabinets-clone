// Price my plans (owner review): quick size fields for one area, in inches.
import type { Area, KitchenShape } from "@plans/types.ts";
import { defaultKitchen } from "@plans/layout.ts";
import { Field, NumberInput, SelectInput, Toggle } from "./ReviewFields";

const WALLS: Record<KitchenShape, string[]> = {
  "one-wall": ["Wall"],
  L: ["Top wall", "Left wall"],
  U: ["Left wall", "Top wall", "Right wall"],
  galley: ["Top run", "Bottom run"],
};

export function ReviewSizes({ area, onChange }: { area: Area; onChange: (a: Area) => void }) {
  const grid = "grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4";

  if (area.kind === "kitchen") {
    const k = area.kitchen || defaultKitchen();
    const set = (p: Partial<typeof k>) => onChange({ ...area, kitchen: { ...k, ...p } });
    const setShape = (shape: KitchenShape) => {
      const n = WALLS[shape].length;
      const walls = Array.from({ length: n }, (_, i) => k.walls[i] ?? k.walls[k.walls.length - 1] ?? 120);
      set({ shape, walls });
    };
    const ap = k.appliances;
    return (
      <div className="grid gap-4">
        <div className={grid}>
          <Field label="Shape">
            <SelectInput value={k.shape} onChange={(v) => setShape(v as KitchenShape)}>
              <option value="one-wall">One wall</option>
              <option value="L">L-shaped</option>
              <option value="U">U-shaped</option>
              <option value="galley">Galley</option>
            </SelectInput>
          </Field>
          {WALLS[k.shape].map((label, i) => (
            <Field key={label} label={label}>
              <NumberInput value={k.walls[i]} min={12} max={720} suffix="in" onChange={(v) => set({ walls: k.walls.map((w, j) => (j === i ? v : w)) })} />
            </Field>
          ))}
          <Field label="Ceiling">
            <NumberInput value={k.ceiling} min={84} max={144} suffix="in" onChange={(v) => set({ ceiling: v })} />
          </Field>
          <Field label="Tall units">
            <NumberInput value={k.tallUnits} min={0} max={6} onChange={(v) => set({ tallUnits: Math.round(v) })} />
          </Field>
          <Field label="Wall cabinets">
            <SelectInput value={k.uppers ? String(k.upperHeight) : "0"} onChange={(v) => set(v === "0" ? { uppers: false } : { uppers: true, upperHeight: Number(v) })}>
              <option value="0">None</option>
              <option value="30">30 in tall</option>
              <option value="36">36 in tall</option>
              <option value="42">42 in tall</option>
            </SelectInput>
          </Field>
        </div>
        <div className={grid}>
          <Toggle label="Island" checked={Boolean(k.island)} onChange={(on) => set({ island: on ? { length: 96, depth: 40, seats: true } : undefined })} />
          {k.island && (
            <>
              <Field label="Island length">
                <NumberInput value={k.island.length} min={24} max={240} suffix="in" onChange={(v) => set({ island: { ...k.island!, length: v } })} />
              </Field>
              <Field label="Island depth">
                <NumberInput value={k.island.depth} min={18} max={72} suffix="in" onChange={(v) => set({ island: { ...k.island!, depth: v } })} />
              </Field>
              <Toggle label="Seats at island" checked={k.island.seats} onChange={(on) => set({ island: { ...k.island!, seats: on } })} />
            </>
          )}
        </div>
        <div className={grid}>
          {(["sink", "dishwasher", "range", "fridge", "hood"] as const).map((key) => (
            <Toggle key={key} label={key === "dishwasher" ? "Dishwasher" : key.charAt(0).toUpperCase() + key.slice(1)} checked={ap[key]} onChange={(on) => set({ appliances: { ...ap, [key]: on } })} />
          ))}
        </div>
        {k.cabinets?.length ? (
          <p className="font-display text-[0.82rem] text-muted-foreground">
            Priced from {k.cabinets.reduce((s, c) => s + c.qty, 0)} cabinet codes read from the plan: {k.cabinets.map((c) => (c.qty > 1 ? `${c.code} x${c.qty}` : c.code)).join(", ")}.
          </p>
        ) : null}
      </div>
    );
  }

  if (area.kind === "vanity") {
    const v = area.vanity || { width: 36, depth: 21, sinks: 1 as const, mount: "floating" as const };
    const set = (p: Partial<typeof v>) => onChange({ ...area, vanity: { ...v, ...p } });
    return (
      <div className={grid}>
        <Field label="Width"><NumberInput value={v.width} min={12} max={240} suffix="in" onChange={(n) => set({ width: n })} /></Field>
        <Field label="Depth"><NumberInput value={v.depth} min={12} max={30} suffix="in" onChange={(n) => set({ depth: n })} /></Field>
        <Field label="Sinks">
          <SelectInput value={String(v.sinks)} onChange={(s) => set({ sinks: s === "2" ? 2 : 1 })}>
            <option value="1">One</option>
            <option value="2">Two</option>
          </SelectInput>
        </Field>
        <Field label="Mount">
          <SelectInput value={v.mount} onChange={(s) => set({ mount: s as "floating" | "standing" })}>
            <option value="floating">Floating</option>
            <option value="standing">Standing</option>
          </SelectInput>
        </Field>
      </div>
    );
  }

  if (area.kind === "closet") {
    const c = area.closet || { type: "reach-in" as const, walls: [72], height: 84, doors: true };
    const set = (p: Partial<typeof c>) => onChange({ ...area, closet: { ...c, ...p } });
    return (
      <div className={grid}>
        <Field label="Type">
          <SelectInput value={c.type} onChange={(s) => set({ type: s as "reach-in" | "walk-in", walls: s === "reach-in" ? c.walls.slice(0, 1) : c.walls })}>
            <option value="reach-in">Reach-in</option>
            <option value="walk-in">Walk-in</option>
          </SelectInput>
        </Field>
        {c.walls.map((w, i) => (
          <Field key={i} label={c.walls.length > 1 ? `Wall ${i + 1}` : "Length"}>
            <NumberInput value={w} min={12} max={480} suffix="in" onChange={(n) => set({ walls: c.walls.map((x, j) => (j === i ? n : x)) })} />
          </Field>
        ))}
        {c.type === "walk-in" && c.walls.length < 3 && (
          <button type="button" onClick={() => set({ walls: [...c.walls, 48] })} className="min-h-11 self-end rounded-lg border border-dashed border-border px-3 font-display text-sm text-muted-foreground transition-colors hover:text-foreground">
            Add a wall
          </button>
        )}
        <Field label="Height"><NumberInput value={c.height} min={36} max={120} suffix="in" onChange={(n) => set({ height: n })} /></Field>
        <Toggle label="Doors" checked={c.doors} onChange={(on) => set({ doors: on })} />
      </div>
    );
  }

  if (area.kind === "paneling") {
    const p = area.paneling || { length: 120, height: 96, style: "flat" as const };
    const set = (x: Partial<typeof p>) => onChange({ ...area, paneling: { ...p, ...x } });
    return (
      <div className={grid}>
        <Field label="Length"><NumberInput value={p.length} min={12} max={1200} suffix="in" onChange={(n) => set({ length: n })} /></Field>
        <Field label="Height"><NumberInput value={p.height} min={12} max={240} suffix="in" onChange={(n) => set({ height: n })} /></Field>
        <Field label="Style">
          <SelectInput value={p.style} onChange={(s) => set({ style: s as typeof p.style })}>
            <option value="flat">Flat</option>
            <option value="shaker">Shaker</option>
            <option value="fluted">Fluted</option>
          </SelectInput>
        </Field>
      </div>
    );
  }

  if (area.kind === "builtin") {
    const b = area.builtin || { type: "bookcase" as const, length: 96, height: 90, depth: 14 };
    const set = (x: Partial<typeof b>) => onChange({ ...area, builtin: { ...b, ...x } });
    return (
      <div className={grid}>
        <Field label="Type">
          <SelectInput value={b.type} onChange={(s) => set({ type: s as typeof b.type })}>
            <option value="bookcase">Bookcase</option>
            <option value="media">Media wall</option>
            <option value="bench">Bench</option>
            <option value="desk">Desk</option>
            <option value="pantry">Pantry</option>
            <option value="mudroom">Mudroom</option>
          </SelectInput>
        </Field>
        <Field label="Length"><NumberInput value={b.length} min={12} max={600} suffix="in" onChange={(n) => set({ length: n })} /></Field>
        <Field label="Height"><NumberInput value={b.height} min={12} max={144} suffix="in" onChange={(n) => set({ height: n })} /></Field>
        <Field label="Depth"><NumberInput value={b.depth} min={6} max={36} suffix="in" onChange={(n) => set({ depth: n })} /></Field>
      </div>
    );
  }

  const b = area.bar || { length: 96, backBar: false, seats: true };
  const set = (x: Partial<typeof b>) => onChange({ ...area, bar: { ...b, ...x } });
  return (
    <div className={grid}>
      <Field label="Length"><NumberInput value={b.length} min={24} max={600} suffix="in" onChange={(n) => set({ length: n })} /></Field>
      <Toggle label="Back bar" checked={b.backBar} onChange={(on) => set({ backBar: on })} />
      <Toggle label="Seats" checked={b.seats} onChange={(on) => set({ seats: on })} />
    </div>
  );
}
