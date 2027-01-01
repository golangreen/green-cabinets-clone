// The maker's own photo, big, next to the price. Two colors side by side at the same scale. And the stone.
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { Search } from "lucide-react";
import { ResponsiveSheet } from "@/components/plans/ui";
import { cn } from "@/lib/utils";
import { FAVORITES, findFinishes, finishOf, photoOf, stoneOf, stonePhoto, tileOf, type Finish } from "@/lib/vanity/catalog";
import { dollars, inches, priceOf, rateFor } from "@/lib/vanity/price";
import { Photo } from "./parts";
import { useVanity } from "./store";

const kind = (f: Finish) => (f.real ? `Real wood veneer by ${f.brand}. A thin layer of real wood.` : `${f.wood ? "Wood look panel" : "Panel"} by ${f.brand}.`);

function Big({ src, hex, name, className, style }: { src?: string; hex: string; name: string; className?: string; style?: CSSProperties }) {
  const [bad, setBad] = useState(false);
  useEffect(() => setBad(false), [src]);
  return (
    <div className={cn("relative overflow-hidden", className)} style={{ background: hex }}>
      {src && !bad ? (
        <img key={src} src={src} alt={`${name}, the maker's photo`} onError={() => setBad(true)} className={style ? "absolute left-1/2 top-1/2 max-w-none -translate-x-1/2 -translate-y-1/2" : "h-full w-full object-cover"} style={style} />
      ) : (
        <div role="img" aria-label={`${name}, one even color`} className="h-full w-full" />
      )}
      {bad && <p className="absolute inset-x-0 bottom-0 bg-ink/80 p-3 font-display text-sm text-ivory">We could not load this photo. The color shown is close.</p>}
    </div>
  );
}

export type Look = "wood" | "stone" | "compare";

export function LookCloser({ open, what, onClose }: { open: boolean; what: Look; onClose: () => void }) {
  const counter = useVanity((s) => s.design.counter);
  const stone = what === "stone" ? stoneOf(counter) : undefined;
  if (stone)
    return (
      <ResponsiveSheet
        wide
        open={open}
        onOpenChange={(o) => !o && onClose()}
        title={stone.name}
        footer={
          <button type="button" className="lux-btn w-full" onClick={onClose}>
            Done
          </button>
        }
      >
        <Big src={stonePhoto(stone, true)} hex={stone.hex} name={stone.name} className="h-[44svh] min-h-[200px] rounded-2xl" />
        <p className="mt-4 font-display text-[1rem] leading-relaxed text-ivory/90">{stone.hint}. The price for stone comes in your quote.</p>
        <p className="mt-2 font-display text-[0.92rem] leading-snug text-ivory/70">Every slab is a little different. You see the real stone before we cut it.</p>
      </ResponsiveSheet>
    );
  return <Wood open={open} compare={what === "compare"} onClose={onClose} />;
}

function Wood({ open, compare, onClose }: { open: boolean; compare: boolean; onClose: () => void }) {
  const design = useVanity((s) => s.design);
  const set = useVanity((s) => s.set);
  const mine = finishOf(design.finish);
  const [text, setText] = useState("");
  const [other, setOther] = useState<string | null>(() => (compare ? (firstOther(design.finish) ?? null) : null));
  const choices = useMemo(() => (text.trim() ? findFinishes("all", text) : favorites()).filter((f) => f.id !== design.finish), [text, design.finish]);
  if (!mine) return null;
  const two = other ? finishOf(other) : undefined;
  const at = (f: Finish) => dollars(priceOf({ ...design, finish: f.id }).total);
  // both photos show the same inches of panel, so the grain can really be compared
  const photos = two ? [mine, two].filter((f) => f.photo) : [];
  const shown = Math.min(...photos.flatMap((f) => f.size), 24);

  return (
    <ResponsiveSheet
      wide
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={two ? "Side by side" : mine.name}
      footer={
        two ? (
          <div className="grid grid-cols-2 gap-2.5">
            <button type="button" className="lux-btn w-full !px-3 leading-tight" onClick={onClose}>
              Keep {mine.name}
            </button>
            <button
              type="button"
              className="lux-btn-ghost w-full !px-3 leading-tight"
              onClick={() => {
                set({ finish: two.id });
                onClose();
              }}
            >
              Use {two.name}
            </button>
          </div>
        ) : (
          <div className="grid gap-2.5 min-[420px]:grid-cols-2">
            <button type="button" className="lux-btn w-full min-[420px]:order-2" onClick={onClose}>
              Done
            </button>
            <button type="button" className="lux-btn-ghost w-full" onClick={() => setOther(firstOther(mine.id) ?? null)}>
              Compare with another color
            </button>
          </div>
        )
      }
    >
      {two ? (
        <>
          <div className="grid grid-cols-2 gap-x-3 font-display">
            {[mine, two].map((f) => (
              <figure key={f.id} className="min-w-0">
                <Big src={photoOf(f)} hex={f.hex} name={f.name} className="aspect-square rounded-2xl sm:aspect-[8/5] [@media(max-height:480px)]:aspect-[2/1]" style={{ width: `${(f.size[0] / shown) * 100}%`, aspectRatio: `${f.size[0]} / ${f.size[1]}` }} />
                <figcaption className="mt-2 text-[0.95rem] leading-snug text-ivory">
                  <span className="block font-medium">{f.name}</span>
                  <span className="block text-[0.9rem] text-ivory/70">{f.hint}</span>
                  <span className="plan-figures block">{at(f)}</span>
                </figcaption>
              </figure>
            ))}
          </div>
          {photos.length > 0 && <p className="mt-2 font-display text-[0.9rem] text-ivory/70">{photos.length === 2 ? "Both photos show" : "The photo shows"} {inches(shown)} inches, side to side.</p>}
          {choices.length ? (
            <div className="vd-chips mt-4" role="group" aria-label="Compare with">
              {choices.map((f) => (
                <button key={f.id} type="button" aria-pressed={f.id === two.id} onClick={() => setOther(f.id)} className={cn("plan-press w-[84px] shrink-0 rounded-xl border-2 p-1 text-left", f.id === two.id ? "border-brass" : "border-transparent")}>
                  <Photo src={tileOf(f)} hex={f.hex} className="aspect-square w-full rounded-lg" />
                  <span className="mt-1 block break-words font-display text-[0.82rem] leading-tight text-ivory">{f.name}</span>
                </button>
              ))}
            </div>
          ) : (
            <p className="mt-4 font-display text-[0.95rem] text-ivory/80">No match. Try one short word.</p>
          )}
          <div className="relative mt-3">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-ivory/60" aria-hidden="true" />
            <input
              type="text"
              enterKeyHint="search"
              autoComplete="off"
              aria-label="Find a color to compare"
              placeholder="Find any color"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
              className="h-12 w-full rounded-full border border-white/20 bg-transparent pl-12 pr-4 font-display text-base text-ivory placeholder:text-ivory/60 focus:border-brass focus:outline-none"
            />
          </div>
        </>
      ) : (
        <>
          <Big src={photoOf(mine)} hex={mine.hex} name={mine.name} className="h-[44svh] min-h-[200px] rounded-2xl" />
          <p className="mt-4 font-display text-[1rem] leading-relaxed text-ivory/90">
            {mine.hint}. {kind(mine)}
            <br />
            <span className="plan-figures">
              ${rateFor(mine.id)} an inch. {at(mine)} for your size.
            </span>
          </p>
          <p className="mt-2 font-display text-[0.92rem] leading-snug text-ivory/70">{mine.photo ? "This is the maker's own photo." : "This is the maker's own color."} Screens can change it a little, so we bring real samples to you.</p>
        </>
      )}
    </ResponsiveSheet>
  );
}

const favorites = () => FAVORITES.flatMap((g) => g.ids).map((id) => finishOf(id)!);
const firstOther = (mine: string) => favorites().find((f) => f.id !== mine)?.id;
