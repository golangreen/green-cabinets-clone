// Price my plans (owner review): every room with its sizes, materials and pictures, editable.
import { useState, type ComponentType } from "react";
import { AlertCircle, ChevronDown, ImageIcon, Plus, RefreshCw, Trash2 } from "lucide-react";
import { handover, withHandover, type Handover } from "@plans/area.ts";
import type { Area, AreaKind, Materials, ProjectSpec } from "@plans/types.ts";
import { AREA_WORDS, DEFAULT_MATERIALS, resolveMaterials } from "@plans/catalog.ts";
import { defaultKitchen } from "@plans/layout.ts";
import { SHOT_POSITION, areaFacts, copiesMark, materialRows, money, pictureFor, type RoomImages } from "./ProposalFormat";
import { MaterialsList } from "./ProposalMaterials";
import { AreaDrawings } from "./ProposalDrawings";
import { ReviewMaterials } from "./ReviewMaterials";
import { ReviewSizes } from "./ReviewSizes";
import { Field, SelectInput, TextInput } from "./ReviewFields";
import { ReviewPlanCrop, type PlanCropSource } from "./ReviewPlanCrop";

export type AreaEditorComponent = ComponentType<{ area: Area; onChange: (a: Area) => void }>;

/** One room's numbers: its own lines (sell, cost) and what the customer sees for it. */
export interface RoomNumbers {
  cost: number;
  sell: number;
  /** The room's price on the customer's page now (a range, the final share, or "Priced by hand"). */
  sees?: string;
  /** While changes wait in a draft: the room's price on their page once the final price goes out. */
  after?: string;
}

/** How the computed sell is made up: the rooms, then the whole-project lines. */
export interface PriceSummary {
  rows: Array<{ label: string; sell: number; note?: string }>;
  total: number;
}

interface Props {
  spec: ProjectSpec;
  onSpec: (s: ProjectSpec) => void;
  images: Record<string, RoomImages>;
  /** Computed per room (from the last price update). */
  numbers: Map<string, RoomNumbers>;
  summary?: PriceSummary;
  /** The part of the customer's plan where each room was found. */
  crops?: Record<string, PlanCropSource | undefined>;
  rendering: Set<string>;
  onRerender?: (areaId: string) => void;
  /** Why the last "Make photo" did not work, per room, in plain words. */
  photoErrors?: Record<string, string>;
  /** The customer flow's size editor, when it exists; quick fields otherwise. */
  Editor?: AreaEditorComponent;
}

function newArea(kind: AreaKind, n: number): Area {
  const id = `owner-${kind}-${Date.now().toString(36)}`;
  const name = n > 0 ? `${AREA_WORDS[kind].one} ${n + 1}` : AREA_WORDS[kind].one;
  const base: Area = { id, kind, name };
  switch (kind) {
    case "kitchen": return { ...base, kitchen: defaultKitchen() };
    case "vanity": return { ...base, vanity: { width: 36, depth: 21, sinks: 1, mount: "floating" } };
    case "closet": return { ...base, closet: { type: "reach-in", walls: [72], height: 84, doors: true } };
    case "paneling": return { ...base, paneling: { length: 120, height: 96, style: "flat" } };
    case "builtin": return { ...base, builtin: { type: "bookcase", length: 96, height: 90, depth: 14 } };
    case "bar": return { ...base, bar: { length: 96, backBar: false, seats: true } };
  }
}

export function ReviewRooms({ spec, onSpec, images, numbers, summary, crops, rendering, onRerender, photoErrors, Editor }: Props) {
  const [addKind, setAddKind] = useState<AreaKind>("vanity");
  const setArea = (a: Area) => onSpec({ ...spec, areas: spec.areas.map((x) => (x.id === a.id ? a : x)) });
  const removeArea = (id: string) => onSpec({ ...spec, areas: spec.areas.filter((x) => x.id !== id) });
  const setProjectMaterial = (field: keyof Materials, value: string) =>
    onSpec({ ...spec, materials: { ...DEFAULT_MATERIALS, ...spec.materials, [field]: value } as Materials });

  return (
    <section aria-labelledby="rooms-title" className="pp-noprint">
      <div className="flex items-end justify-between gap-4">
        <h2 id="rooms-title" className="lux-display text-[2.2rem] text-foreground">Rooms</h2>
        <p className="font-display text-sm text-muted-foreground">{spec.areas.length} in this quote</p>
      </div>

      <ProjectMaterials spec={spec} onChange={setProjectMaterial} onHandover={(how) => onSpec(withHandover(spec, how))} />

      <ol className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-6">
        {spec.areas.map((area, i) => (
          <li key={area.id}>
            <RoomCard
              index={i}
              area={area}
              spec={spec}
              images={images[area.id] || { more: [] }}
              numbers={numbers.get(area.id)}
              crop={crops?.[area.id]}
              rendering={rendering.has(area.id)}
              onRerender={onRerender}
              photoError={photoErrors?.[area.id]}
              onChange={setArea}
              onRemove={() => removeArea(area.id)}
              Editor={Editor}
            />
          </li>
        ))}
      </ol>

      {summary && <AddsUp summary={summary} />}

      <div className="mt-6 flex flex-col gap-3 rounded-2xl border border-dashed border-border p-5 sm:flex-row sm:items-center">
        <p className="font-display text-[0.95rem] text-foreground sm:flex-1">Missed something on the plan?</p>
        <SelectInput value={addKind} onChange={(v) => setAddKind(v as AreaKind)} ariaLabel="Kind of room to add" className="sm:w-56">
          {(Object.keys(AREA_WORDS) as AreaKind[]).map((k) => (
            <option key={k} value={k}>
              {AREA_WORDS[k].one}
            </option>
          ))}
        </SelectInput>
        <button
          type="button"
          onClick={() => onSpec({ ...spec, areas: [...spec.areas, newArea(addKind, spec.areas.filter((a) => a.kind === addKind).length)] })}
          className="lux-btn-ghost !min-h-11"
        >
          <Plus className="h-4 w-4" aria-hidden="true" /> Add room
        </button>
      </div>
    </section>
  );
}

function RoomCard({
  index,
  area,
  spec,
  images,
  numbers,
  crop,
  rendering,
  onRerender,
  photoError,
  onChange,
  onRemove,
  Editor,
}: {
  index: number;
  area: Area;
  spec: ProjectSpec;
  images: RoomImages;
  numbers?: RoomNumbers;
  crop?: PlanCropSource;
  rendering: boolean;
  onRerender?: (areaId: string) => void;
  photoError?: string;
  onChange: (a: Area) => void;
  onRemove: () => void;
  Editor?: AreaEditorComponent;
}) {
  const flagged = Boolean(area.check) || (area.confidence !== undefined && area.confidence < 0.7);
  const [open, setOpen] = useState<{ sizes: boolean; materials: boolean; drawings: boolean }>({ sizes: false, materials: false, drawings: false });
  const toggle = (k: keyof typeof open) => setOpen((o) => ({ ...o, [k]: !o[k] }));
  const m = resolveMaterials(spec, area);
  const own = area.materials || {};
  const hasOwn = Object.keys(own).length > 0;
  const heroPic = images.hero ? pictureFor(images.hero, "hero") : null;
  const hero = heroPic?.src;
  const isPhoto = images.hero?.kind === "photo";
  const setMaterial = (field: keyof Materials, value: string) => {
    const base = { ...DEFAULT_MATERIALS, ...spec.materials } as Materials;
    const next = { ...own, [field]: value };
    if (base[field] === value) delete next[field];
    onChange({ ...area, materials: Object.keys(next).length ? next : undefined });
  };
  const tab = (k: keyof typeof open, label: string) => (
    <button
      type="button"
      onClick={() => toggle(k)}
      aria-expanded={open[k]}
      className={`flex min-h-10 items-center gap-1.5 rounded-full border px-4 font-display text-[0.86rem] transition-colors active:scale-[0.98] ${
        open[k] ? "border-primary/70 bg-primary/10 text-foreground" : "border-border text-muted-foreground hover:border-foreground/40 hover:text-foreground"
      }`}
    >
      {label}
      <ChevronDown className={`h-3.5 w-3.5 transition-transform duration-200 ${open[k] ? "rotate-180" : ""}`} aria-hidden="true" />
    </button>
  );

  return (
    <article className="overflow-hidden rounded-2xl border border-border bg-card" aria-labelledby={`r-${area.id}`}>
      <header className="flex flex-col gap-4 border-b border-border p-5 sm:flex-row sm:items-start sm:justify-between sm:p-6">
        <div className="min-w-0 flex-1">
          <p className="lux-eyebrow pp-num">
            {String(index + 1).padStart(2, "0")} &middot; {AREA_WORDS[area.kind].one}
            {copiesMark(area) && <> &middot; {copiesMark(area)}</>}
          </p>
          <h3 id={`r-${area.id}`} className="sr-only">
            {area.name}
          </h3>
          <TextInput value={area.name} onChange={(name) => onChange({ ...area, name })} ariaLabel="Room name" className="mt-3 !h-12 !bg-transparent font-lux !text-[1.6rem] sm:max-w-md" />
          <p className="mt-2 font-display text-[0.88rem] text-muted-foreground">{areaFacts(area).join(" · ")}</p>
        </div>
        <div className="flex shrink-0 items-start gap-5 sm:text-right">
          {numbers && (
            <dl className="pp-num flex flex-wrap gap-x-6 gap-y-1 font-display text-sm">
              <div>
                <dt className="text-[0.68rem] uppercase tracking-[0.16em] text-muted-foreground">Sell</dt>
                <dd className="text-[1.15rem] text-foreground">{money(numbers.sell)}</dd>
              </div>
              <div>
                <dt className="text-[0.68rem] uppercase tracking-[0.16em] text-muted-foreground">Cost</dt>
                <dd className="text-[1.15rem] text-muted-foreground">{money(numbers.cost)}</dd>
              </div>
              {numbers.sees && (
                <div>
                  <dt className="text-[0.68rem] uppercase tracking-[0.16em] text-muted-foreground">Customer sees</dt>
                  <dd className="text-[1.15rem] text-muted-foreground">{numbers.sees}</dd>
                </div>
              )}
              {numbers.after && (
                <div>
                  <dt className="text-[0.68rem] uppercase tracking-[0.16em] text-primary">After you send</dt>
                  <dd className="text-[1.15rem] text-foreground">{numbers.after}</dd>
                </div>
              )}
            </dl>
          )}
          <button type="button" onClick={onRemove} aria-label={`Remove ${area.name}`} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-border text-muted-foreground transition-colors hover:border-foreground/40 hover:text-foreground active:scale-95">
            <Trash2 className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </header>

      {(flagged || area.notes) && (
        <div className="grid gap-2 border-b border-border bg-primary/[0.06] px-5 py-3 sm:px-6">
          {area.check && (
            <p className="flex gap-2.5 font-display text-[0.9rem] text-foreground">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" /> {area.check}
            </p>
          )}
          {area.confidence !== undefined && area.confidence < 0.7 && (
            <p className="font-display text-[0.85rem] text-muted-foreground">Plan read confidence {Math.round(area.confidence * 100)}%. Check the sizes against the plan.</p>
          )}
          {area.notes && <p className="font-display text-[0.85rem] text-muted-foreground">Plan notes: {area.notes}</p>}
        </div>
      )}

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 p-5 sm:p-6 md:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-3">
          <div className="grid grid-cols-2 gap-3">
            {hero ? (
              <a href={hero} target="_blank" rel="noreferrer noopener" className="col-span-2 block overflow-hidden rounded-xl border border-border">
                <img
                  src={hero}
                  alt={`${area.name}, ${isPhoto ? "photo rendering" : "3D view"}`}
                  className="block aspect-[16/10] w-full object-cover"
                  style={{ objectPosition: heroPic?.exact ? "50% 50%" : SHOT_POSITION }}
                  loading="lazy"
                />
              </a>
            ) : (
              <div className="col-span-2 flex aspect-[16/10] items-center justify-center rounded-xl border border-dashed border-border font-display text-sm text-muted-foreground">
                <ImageIcon className="mr-2 h-4 w-4" aria-hidden="true" /> No pictures yet
              </div>
            )}
            {images.more.slice(0, 2).map((v) => {
              // one extra view runs full width at 16:10 (its capture shape), two sit side by side at 4:3
              const pic = pictureFor(v, images.more.length === 1 ? "hero" : "tile");
              return (
                <a key={v.key} href={v.url} target="_blank" rel="noreferrer noopener" className={`block overflow-hidden rounded-lg border border-border ${images.more.length === 1 ? "col-span-2" : ""}`}>
                  <img
                    src={pic.src}
                    alt={`${area.name}, ${v.title}`}
                    className={`block w-full object-cover ${images.more.length === 1 ? "aspect-[16/10]" : "aspect-[4/3]"}`}
                    style={{ objectPosition: pic.exact ? "50% 50%" : SHOT_POSITION }}
                    loading="lazy"
                  />
                </a>
              );
            })}
          </div>
          {onRerender && (
            <div className="grid gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-display text-[0.8rem] text-muted-foreground">{isPhoto ? "Photo look" : "3D view"}</span>
                <button type="button" disabled={rendering} onClick={() => onRerender(area.id)} className="ml-auto inline-flex min-h-10 items-center gap-2 rounded-full px-3 font-display text-[0.85rem] text-muted-foreground transition-colors hover:text-foreground disabled:opacity-60">
                  <RefreshCw className={`h-4 w-4 ${rendering ? "animate-spin motion-reduce:animate-none" : ""}`} aria-hidden="true" />
                  {rendering ? "Making photo" : isPhoto ? "Make photo again" : "Make photo"}
                </button>
              </div>
              {photoError && !rendering && (
                <p role="alert" className="flex gap-2 rounded-lg border border-border bg-foreground/[0.04] px-3 py-2 font-display text-[0.82rem] text-foreground">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                  {photoError}
                </p>
              )}
            </div>
          )}
        </div>

        <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-5">
          <MaterialsList rows={materialRows(spec, area)} />
          {hasOwn && <p className="font-display text-[0.8rem] text-muted-foreground">This room has its own materials.</p>}
          {crop && !open.sizes && <ReviewPlanCrop source={crop} name={area.name} />}
        </div>
      </div>

      <div className="flex flex-wrap gap-2 border-t border-border px-5 py-3 sm:px-6">
        {tab("sizes", "Edit sizes")}
        {tab("materials", "Change materials")}
        {tab("drawings", "Drawings")}
      </div>
      {open.sizes && (
        <div className={`grid grid-cols-[minmax(0,1fr)] gap-6 border-t border-border p-5 sm:p-6 ${crop ? "md:grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)]" : ""}`}>
          {crop && (
            <figure className="md:order-2 md:sticky md:top-24 md:self-start">
              <ReviewPlanCrop source={crop} name={area.name} />
              <figcaption className="mt-2 font-display text-[0.8rem] text-muted-foreground">On the customer&rsquo;s plan. Tap to open the whole page.</figcaption>
            </figure>
          )}
          <div className="min-w-0 md:order-1">{Editor ? <Editor area={area} onChange={onChange} /> : <ReviewSizes area={area} onChange={onChange} />}</div>
        </div>
      )}
      {open.materials && (
        <div className="border-t border-border p-5 sm:p-6">
          <ReviewMaterials value={m} kind={area.kind} own={own} onChange={setMaterial} />
          {hasOwn && (
            <button type="button" onClick={() => onChange({ ...area, materials: undefined })} className="mt-4 min-h-10 font-display text-[0.85rem] text-muted-foreground underline decoration-border underline-offset-4 hover:text-foreground">
              Use the project materials for this room
            </button>
          )}
        </div>
      )}
      {open.drawings && (
        <div className="border-t border-border p-5 sm:p-6">
          {/* The owner works in shop codes (SB33, TP242490); customers get plain words. */}
          <AreaDrawings spec={spec} area={area} compact labels="shop" />
        </div>
      )}
    </article>
  );
}

/** The rooms plus the whole-project lines, adding up to the computed sell in the price box. */
function AddsUp({ summary }: { summary: PriceSummary }) {
  return (
    <section aria-labelledby="adds-up-title" className="mt-6 rounded-2xl border border-border bg-card p-5 sm:p-6">
      <h3 id="adds-up-title" className="font-display text-[0.72rem] uppercase tracking-[0.2em] text-primary">
        How the price adds up
      </h3>
      <table className="pp-num mt-3 w-full font-display text-[0.92rem]">
        <tbody className="divide-y divide-border/70">
          {summary.rows.map((r) => (
            <tr key={r.label}>
              <td className="py-2 pr-3 text-foreground/90">
                {r.label}
                {r.note && <span className="ml-2 text-[0.8rem] text-muted-foreground">{r.note}</span>}
              </td>
              <td className="py-2 text-right text-foreground/90">{money(r.sell)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t-2 border-foreground/60">
            <td className="pt-2.5 pr-3 font-medium text-foreground">Computed sell</td>
            <td className="pt-2.5 text-right font-medium text-foreground">{money(summary.total)}</td>
          </tr>
        </tfoot>
      </table>
    </section>
  );
}

function ProjectMaterials({
  spec,
  onChange,
  onHandover,
}: {
  spec: ProjectSpec;
  onChange: (field: keyof Materials, value: string) => void;
  onHandover: (how: Handover) => void;
}) {
  const [open, setOpen] = useState(false);
  const value = { ...DEFAULT_MATERIALS, ...spec.materials } as Materials;
  const how = handover(spec);
  const words = [...materialRows(spec, { id: "", kind: "kitchen", name: "" }).map((r) => r.name), { install: "Installed", deliver: "Delivery only", pickup: "Pick up" }[how]].join(" · ");
  return (
    <div className="mt-6 rounded-2xl border border-border bg-card">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex min-h-14 w-full items-center gap-4 px-5 py-3 text-left sm:px-6">
        <span className="min-w-0 flex-1">
          <span className="block font-display text-[0.72rem] uppercase tracking-[0.2em] text-primary">Materials for every room</span>
          <span className="mt-1 block truncate font-display text-[0.92rem] text-foreground">{words}</span>
        </span>
        <span className="flex shrink-0 items-center gap-1.5 font-display text-[0.86rem] text-muted-foreground">
          {open ? "Done" : "Change"}
          <ChevronDown className={`h-3.5 w-3.5 transition-transform duration-200 ${open ? "rotate-180" : ""}`} aria-hidden="true" />
        </span>
      </button>
      {open && (
        <div className="border-t border-border p-5 sm:p-6">
          <ReviewMaterials value={value} onChange={onChange} />
          <Field label="Delivery and installation" hint="Delivery only takes installation out of the price. Pick up takes delivery out too." className="mt-3 sm:max-w-[calc(50%-0.375rem)]">
            <SelectInput value={how} onChange={(v) => onHandover(v as Handover)} ariaLabel="Delivery and installation">
              <option value="install">We install it</option>
              <option value="deliver">Delivery only</option>
              <option value="pickup">They pick it up</option>
            </SelectInput>
          </Field>
        </div>
      )}
    </div>
  );
}
