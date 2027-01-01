// Step 1: the color. Nine favorites first, every color one tap away.
import { useMemo, useState } from "react";
import { ArrowLeft, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { CHIPS, FAVORITES, FINISHES, findFinishes, finishOf, type Chip, type Finish } from "@/lib/vanity/catalog";
import { dollars, priceOf, rateFor } from "@/lib/vanity/price";
import type { VanityDesign } from "@/lib/vanity/types";
import { ColorTiles, GroupTitle, StepTitle, toStepTop } from "./parts";
import { useVanity } from "./store";

const LOWEST = Math.min(...FINISHES.map((f) => rateFor(f.id)));
const LOW = FINISHES.find((f) => rateFor(f.id) === LOWEST)!.id;

/** "+$252" next to the colors that cost more at this size. */
export function moreFor(d: VanityDesign, id: string): string {
  const more = priceOf({ ...d, finish: id }).total - priceOf({ ...d, finish: LOW }).total;
  return more > 0 ? `+${dollars(more)}` : "";
}

const favorites = new Set(FAVORITES.flatMap((g) => g.ids));

export function ColorStep({ onCompare }: { onCompare: () => void }) {
  const design = useVanity((s) => s.design);
  const set = useVanity((s) => s.set);
  const [all, setAll] = useState(false);
  const extra = (f: Finish) => moreFor(design, f.id);
  const pick = (finish: string) => set({ finish });
  const show = (a: boolean) => {
    setAll(a);
    toStepTop();
  };
  const mine = finishOf(design.finish);

  if (all) return <AllColors value={design.finish} onPick={pick} extra={extra} onBack={() => show(false)} />;
  return (
    <div>
      <StepTitle title="Pick your wood" hint="Tap a color to see it on the vanity." />
      <div className="space-y-6">
        {mine && !favorites.has(mine.id) && (
          <div>
            <GroupTitle id="vd-mine" side={`$${rateFor(mine.id)} an inch`}>
              Your color
            </GroupTitle>
            <ColorTiles labelledBy="vd-mine" finishes={[mine]} value={design.finish} onPick={pick} />
          </div>
        )}
        {FAVORITES.map((g, i) => (
          <div key={g.title}>
            <GroupTitle id={`vd-fav-${i}`} side={`$${rateFor(g.ids[0])} an inch`}>
              {g.title}
            </GroupTitle>
            <ColorTiles labelledBy={`vd-fav-${i}`} finishes={g.ids.map((id) => finishOf(id)!)} value={design.finish} onPick={pick} />
          </div>
        ))}
      </div>
      <button type="button" onClick={() => show(true)} className="lux-btn-ghost mt-6 w-full">
        See all {FINISHES.length} colors
      </button>
      <button type="button" onClick={onCompare} className="plan-press mt-2 min-h-[44px] font-display text-[0.95rem] text-ivory underline underline-offset-4">
        Compare two colors side by side
      </button>
      <p className="mt-2 font-display text-[0.92rem] leading-snug text-ivory/70">Screens can change a color a little. We bring real samples to you.</p>
    </div>
  );
}

function AllColors({ value, onPick, extra, onBack }: { value: string; onPick: (id: string) => void; extra: (f: Finish) => string; onBack: () => void }) {
  const [chip, setChip] = useState<Chip>("all");
  const [text, setText] = useState("");
  const found = useMemo(() => findFinishes(chip, text), [chip, text]);
  return (
    <div>
      <button type="button" onClick={onBack} className="plan-press -ml-2 mb-1 inline-flex min-h-[44px] items-center gap-2 px-2 font-display text-[0.95rem] text-ivory/80 hover:text-ivory">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Favorites
      </button>
      <StepTitle title="All colors" />
      <div className="relative">
        <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-ivory/60" aria-hidden="true" />
        <input
          type="text"
          enterKeyHint="search"
          autoComplete="off"
          aria-label="Search colors"
          placeholder="Oak, walnut, white"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          className="h-12 w-full rounded-full border border-white/20 bg-transparent pl-12 pr-12 font-display text-base text-ivory placeholder:text-ivory/60 focus:border-brass focus:outline-none"
        />
        {text && (
          <button type="button" aria-label="Clear search" onClick={() => setText("")} className="plan-press absolute right-1 top-1/2 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full text-ivory/70">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        )}
      </div>
      <div className="vd-chips my-4" role="group" aria-label="Show">
        {CHIPS.map((c) => (
          <button
            key={c.id}
            type="button"
            aria-pressed={chip === c.id}
            onClick={() => setChip(c.id)}
            className={cn("plan-press min-h-[44px] shrink-0 rounded-full border-2 px-4 font-display text-[0.92rem]", chip === c.id ? "border-ivory bg-ivory text-ink" : "border-white/15 text-ivory/90 hover:border-white/35")}
          >
            {c.name}
          </button>
        ))}
      </div>
      <p className="sr-only" role="status">
        {found.length} colors
      </p>
      {found.length ? (
        <ColorTiles wide finishes={found} value={value} onPick={onPick} extra={extra} />
      ) : (
        <div className="py-8 text-center font-display text-ivory/80">
          <p>No match. Try one short word.</p>
          <button
            type="button"
            className="lux-link mt-3 min-h-[44px]"
            onClick={() => {
              setText("");
              setChip("all");
            }}
          >
            Show all colors
          </button>
        </div>
      )}
    </div>
  );
}
