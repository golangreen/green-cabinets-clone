// Price my plans (owner review): items the owner adds by hand (label, sell price, optional cost).
import { Plus, X } from "lucide-react";
import type { ProjectSpec } from "@plans/types.ts";
import { money } from "./ProposalFormat";
import { NumberInput, TextInput } from "./ReviewFields";

type Extra = NonNullable<ProjectSpec["extras"]>[number];

export function ReviewExtras({ spec, onSpec }: { spec: ProjectSpec; onSpec: (s: ProjectSpec) => void }) {
  const extras = spec.extras || [];
  const set = (list: Extra[]) => onSpec({ ...spec, extras: list });
  const update = (id: string, p: Partial<Extra>) => set(extras.map((x) => (x.id === id ? { ...x, ...p } : x)));
  const total = extras.reduce((s, x) => s + (x.price || 0), 0);

  return (
    <section aria-labelledby="extras-title" className="pp-noprint rounded-2xl border border-border bg-card p-5 sm:p-6">
      <div className="flex items-baseline justify-between gap-4">
        <h2 id="extras-title" className="font-lux text-[1.7rem] leading-tight text-foreground">
          Added items
        </h2>
        {extras.length > 0 && <span className="pp-num font-display text-sm text-muted-foreground">{money(total)} sell</span>}
      </div>
      <p className="mt-1 font-display text-[0.88rem] text-muted-foreground">Anything the plan does not show. The customer sees the label and the price, never the cost.</p>

      {extras.length > 0 && (
        <ul className="mt-5 grid gap-3">
          {extras.map((x) => (
            <li key={x.id} className="grid grid-cols-[1fr_auto] gap-2 sm:grid-cols-[minmax(0,1fr)_9rem_9rem_auto] sm:items-center">
              <TextInput value={x.label} onChange={(label) => update(x.id, { label })} placeholder="What it is, in plain words" ariaLabel="Item" className="col-span-1" />
              <button type="button" onClick={() => set(extras.filter((e) => e.id !== x.id))} aria-label={`Remove ${x.label || "item"}`} className="flex h-11 w-11 items-center justify-center rounded-full border border-border text-muted-foreground transition-colors hover:text-foreground active:scale-95 sm:order-last">
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
              <span className="col-span-2 grid grid-cols-2 gap-2 sm:col-span-2 sm:contents">
                <NumberInput value={x.price} onChange={(price) => update(x.id, { price })} min={0} ariaLabel="Price" suffix="sell" />
                <NumberInput value={x.cost} onChange={(cost) => update(x.id, { cost })} min={0} ariaLabel="Cost" suffix="cost" />
              </span>
            </li>
          ))}
        </ul>
      )}

      <button
        type="button"
        onClick={() => set([...extras, { id: `x-${Date.now().toString(36)}`, label: "", price: 0 }])}
        className="lux-btn-ghost mt-5 !min-h-11"
      >
        <Plus className="h-4 w-4" aria-hidden="true" /> Add an item
      </button>
    </section>
  );
}
