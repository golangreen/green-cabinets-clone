// The maker's own photo, big, next to the price. And two colors side by side.
import { useEffect, useState } from "react";
import { ResponsiveSheet } from "@/components/plans/ui";
import { cn } from "@/lib/utils";
import { FAVORITES, finishOf, photoOf, tileOf, type Finish } from "@/lib/vanity/catalog";
import { dollars, priceOf, rateFor } from "@/lib/vanity/price";
import { Photo } from "./parts";
import { useVanity } from "./store";

const kind = (f: Finish) => (f.real ? `Real wood veneer by ${f.brand}. A thin layer of real wood.` : `${f.wood ? "Wood look panel" : "Panel"} by ${f.brand}.`);

function Big({ f, className }: { f: Finish; className?: string }) {
  const [bad, setBad] = useState(false);
  const src = photoOf(f);
  useEffect(() => setBad(false), [src]);
  return (
    <div className={className}>
      {src && !bad ? (
        <img key={src} src={src} alt={`${f.name}, the maker's photo`} width={1024} height={1024} onError={() => setBad(true)} className="h-full w-full object-cover" style={{ background: f.hex }} />
      ) : (
        <div role="img" aria-label={`${f.name}, one even color`} className="h-full w-full" style={{ background: f.hex }} />
      )}
      {bad && <p className="p-3 font-display text-sm text-ivory/80">We could not load this photo. The color shown is close.</p>}
    </div>
  );
}

export function LookCloser({ open, onClose }: { open: boolean; onClose: () => void }) {
  const design = useVanity((s) => s.design);
  const set = useVanity((s) => s.set);
  const [other, setOther] = useState<string | null>(null);
  useEffect(() => {
    if (open) setOther(null);
  }, [open]);
  const mine = finishOf(design.finish);
  if (!mine) return null;
  const two = other ? finishOf(other) : undefined;
  const at = (f: Finish) => dollars(priceOf({ ...design, finish: f.id }).total);
  const choices = FAVORITES.flatMap((g) => g.ids).filter((id) => id !== mine.id);

  return (
    <ResponsiveSheet
      wide
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={two ? "Side by side" : mine.name}
      footer={
        two ? (
          <div className="grid gap-2.5 min-[420px]:grid-cols-2">
            <button type="button" className="lux-btn w-full" onClick={onClose}>
              Keep {mine.name}
            </button>
            <button
              type="button"
              className="lux-btn-ghost w-full"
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
            <button type="button" className="lux-btn-ghost w-full" onClick={() => setOther(choices[0])}>
              Compare with another color
            </button>
          </div>
        )
      }
    >
      {two ? (
        <>
          <div className="grid grid-cols-2 overflow-hidden rounded-2xl">
            {[mine, two].map((f) => (
              <Big key={f.id} f={f} className="h-[34svh] min-h-[180px]" />
            ))}
          </div>
          <div className="mt-3 grid grid-cols-2 gap-3 font-display">
            {[mine, two].map((f) => (
              <p key={f.id} className="text-[0.95rem] leading-snug text-ivory">
                <span className="block font-medium">{f.name}</span>
                <span className="block text-[0.88rem] text-ivory/70">{f.hint}</span>
                <span className="plan-figures block">{at(f)}</span>
              </p>
            ))}
          </div>
          <div className="vd-chips mt-4" role="group" aria-label="Compare with">
            {choices.map((id) => {
              const f = finishOf(id)!;
              return (
                <button key={id} type="button" aria-pressed={id === two.id} aria-label={f.name} onClick={() => setOther(id)} className={cn("plan-press w-[72px] shrink-0 overflow-hidden rounded-xl border-2", id === two.id ? "border-brass" : "border-transparent")}>
                  <Photo src={tileOf(f)} hex={f.hex} className="aspect-square w-full" />
                </button>
              );
            })}
          </div>
        </>
      ) : (
        <>
          <Big f={mine} className="h-[44svh] min-h-[200px] overflow-hidden rounded-2xl" />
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
