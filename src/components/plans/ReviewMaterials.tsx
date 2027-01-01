// Price my plans (owner review): the same material choices customers get, as fast native selects.
import { useMemo } from "react";
import type { AreaKind, Materials } from "@plans/types.ts";
import { DOOR_STYLES, HARDWARE_STYLES, LEAD_COUNTERS, LEAD_FINISHES, PAINT_COLORS, hasCounter } from "@plans/catalog.ts";
import { counterOptions, finishGroups, firstLookUrl, lookupFinish, swatchUrl } from "@/lib/plans/finishLookup";
import { Field, SelectInput } from "./ReviewFields";

let cache: { groups: ReturnType<typeof finishGroups>; counters: ReturnType<typeof counterOptions> } | null = null;
const catalog = () => (cache ||= { groups: finishGroups(), counters: counterOptions() });

function Chip({ id }: { id: string }) {
  const f = lookupFinish(id);
  const src = firstLookUrl(f) || swatchUrl(f?.thumb || f?.image, 120);
  if (src) return <img src={src} alt="" className="h-11 w-11 shrink-0 rounded-lg border border-border object-cover" loading="lazy" />;
  return <span aria-hidden="true" className="h-11 w-11 shrink-0 rounded-lg border border-border" style={{ background: f?.hex || "transparent" }} />;
}

interface Props {
  value: Materials;
  kind?: AreaKind;
  /** Fields this area sets for itself (others come from the project). */
  own?: Partial<Materials>;
  onChange: (field: keyof Materials, value: string) => void;
}

export function ReviewMaterials({ value, kind, own, onChange }: Props) {
  const { groups, counters } = useMemo(catalog, []);
  const counterOk = !kind || hasCounter(kind) || kind === "builtin";
  const mark = (f: keyof Materials) => (own && own[f] !== undefined ? " (this room)" : "");
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label={`Finish${mark("finish")}`} className="sm:col-span-2">
        <span className="flex items-center gap-3">
          <Chip id={value.finish} />
          <SelectInput value={value.finish} onChange={(v) => onChange("finish", v)} ariaLabel="Finish" className="min-w-0 flex-1">
            <optgroup label="Lead picks">
              {LEAD_FINISHES.map((id) => (
                <option key={id} value={id}>
                  {lookupFinish(id)?.name || id} ({lookupFinish(id)?.brand})
                </option>
              ))}
            </optgroup>
            {groups.map((g) => (
              <optgroup key={g.brand} label={g.brand}>
                {g.items.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </optgroup>
            ))}
            <optgroup label="Painted">
              {PAINT_COLORS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </optgroup>
          </SelectInput>
        </span>
      </Field>
      <Field label={`Door style${mark("door")}`}>
        <SelectInput value={value.door} onChange={(v) => onChange("door", v)} ariaLabel="Door style">
          {DOOR_STYLES.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </SelectInput>
      </Field>
      {kind !== "paneling" && (
        <Field label={`Handles${mark("hardware")}`}>
          <SelectInput value={value.hardware} onChange={(v) => onChange("hardware", v)} ariaLabel="Handles">
            {HARDWARE_STYLES.map((h) => (
              <option key={h.id} value={h.id}>
                {h.name}
              </option>
            ))}
          </SelectInput>
        </Field>
      )}
      {counterOk && (
        <Field label={`Countertop${mark("counter")}`} className="sm:col-span-2">
          <span className="flex items-center gap-3">
            <Chip id={value.counter} />
            <SelectInput value={value.counter} onChange={(v) => onChange("counter", v)} ariaLabel="Countertop" className="min-w-0 flex-1">
              <option value="none">No countertop</option>
              <option value="own">Customer supplies it</option>
              <optgroup label="Lead picks">
                {LEAD_COUNTERS.map((id) => (
                  <option key={id} value={id}>
                    {lookupFinish(id)?.name || id}
                  </option>
                ))}
              </optgroup>
              <optgroup label="All Raphael Stone">
                {counters.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </optgroup>
            </SelectInput>
          </span>
        </Field>
      )}
      {counterOk && (!kind || kind === "kitchen" || kind === "bar") && value.counter !== "none" && value.counter !== "own" && (
        <Field label={`Backsplash${mark("splash")}`}>
          <SelectInput value={value.splash || "low"} onChange={(v) => onChange("splash", v)} ariaLabel="Backsplash">
            <option value="low">4 inch stone strip</option>
            <option value="full">Full stone</option>
          </SelectInput>
        </Field>
      )}
    </div>
  );
}
