// Step 3: the style. Every card is drawn in the chosen wood, at a size we can really build.
import { useMemo } from "react";
import { cn } from "@/lib/utils";
import { HANDLES, dollars, inches, priceOf } from "@/lib/vanity/price";
import { STYLES, TWO_SINKS_FROM, canHaveTwoSinks, withStyle, type StyleRule } from "@/lib/vanity/rules";
import { checks } from "@/lib/vanity/sheet";
import type { VanityDesign } from "@/lib/vanity/types";
import { CABINET_NAMES, HANDLE_NAMES, METAL_NAMES } from "./words";
import { Pills, StepTitle, Tick, useRadioKeys } from "./parts";
import { StylePicture } from "./StylePicture";
import { useVanity } from "./store";

const METAL_DOTS = { brass: "#B08A52", black: "#26231F", nickel: "#B5B0A8", chrome: "#DADDDF" } as const;
const keys = <T extends string>(o: Record<T, string>) => Object.keys(o) as T[];
const CARD = "plan-press relative flex min-w-0 flex-col rounded-2xl border-2 p-2.5 text-left";

function Face({ s, d, span, note }: { s: StyleRule; d: VanityDesign; span: number; note?: string }) {
  return (
    <>
      <span className="flex h-[104px] items-end justify-center overflow-hidden rounded-xl bg-[#CFC8BC] px-2 pb-3 pt-2 lg:h-[120px]">
        <StylePicture design={d} span={span} className="max-h-full w-full" />
      </span>
      <span className="mt-2 block px-0.5 font-display text-[1rem] font-medium leading-tight text-ivory">{s.name}</span>
      <span className="mt-0.5 block px-0.5 font-display text-[0.86rem] leading-snug text-ivory/70">{s.hint}</span>
      {note && <span className="mt-1 block px-0.5 font-display text-[0.86rem] leading-snug text-brass">{note}</span>}
    </>
  );
}

export function StyleStep() {
  const design = useVanity((s) => s.design);
  const set = useVanity((s) => s.set);
  const setStyle = useVanity((s) => s.setStyle);
  const replace = useVanity((s) => s.replace);
  const note = useVanity((s) => s.note);
  const setCabinet = useVanity((s) => s.setCabinet);
  const { width } = design;
  const fits = useMemo(() => STYLES.filter((s) => width >= s.min && width <= s.max), [width]);
  const others = useMemo(() => STYLES.filter((s) => width < s.min || width > s.max), [width]);
  const ids = fits.map((s) => s.id);
  const radio = useRadioKeys(ids, design.style, setStyle);

  if (design.piece === "cabinet") {
    return (
      <div>
        <StepTitle title="Pick a style" />
        <Pills
          label="Mirror cabinet"
          hideLabel
          value={design.cabinet.style}
          options={[
            { value: "framed" as const, name: CABINET_NAMES.framed },
            { value: "framed-shelf" as const, name: CABINET_NAMES["framed-shelf"], sub: "+$150" },
            { value: "led" as const, name: CABINET_NAMES.led, sub: "+$150" },
          ]}
          onPick={(style) => setCabinet({ style })}
        />
      </div>
    );
  }
  const metalled = design.handle !== "channel" && design.handle !== "push";
  const near = (s: StyleRule) => (width < s.min ? s.min : s.max);
  const resized = others.map((s) => withStyle({ ...design, width: near(s) }, s.id));
  const wide = Math.max(width, 36) * 1.16;
  // said here, next to the drawers, not first at the end
  const fixed = checks(design).find((n) => n.includes("fixed on this size"));

  return (
    <div>
      <StepTitle title="Pick a style" hint={`These fit ${inches(width)} inches.`} />
      <div role="radiogroup" aria-label="Style" className="grid grid-cols-2 gap-2.5">
        {fits.map((s, i) => {
          const on = s.id === design.style;
          return (
            <button key={s.id} type="button" {...radio(i)} aria-label={`${s.name}. ${s.hint}`} className={cn(CARD, on ? "border-brass bg-[#1F1C19]" : "border-white/10 hover:border-white/30")}>
              <Face s={s} d={on ? design : withStyle(design, s.id)} span={wide} />
              {on && <Tick />}
            </button>
          );
        })}
      </div>

      {fixed && <p className="mt-3 font-display text-[0.92rem] leading-snug text-ivory/80">{fixed}</p>}

      {canHaveTwoSinks(design) ? (
        <Pills
          className="mt-7"
          label="How many sinks?"
          value={design.sinks}
          options={[
            { value: 1 as const, name: "1 sink" },
            { value: 2 as const, name: "2 sinks" },
          ]}
          onPick={(sinks) => set({ sinks })}
        />
      ) : (
        <p className="mt-5 font-display text-[0.92rem] leading-snug text-ivory/70">{width < TWO_SINKS_FROM ? `One sink fits here. Two sinks need ${TWO_SINKS_FROM} in or wider.` : "For two sinks, pick four drawers or a stone front."}</p>
      )}

      <Pills
        className="mt-7"
        label="Handles"
        value={design.handle}
        options={keys(HANDLE_NAMES).map((h) => {
          const more = priceOf({ ...design, handle: h }).total - priceOf({ ...design, handle: "channel" }).total;
          return { value: h, name: HANDLE_NAMES[h], sub: more ? `+${dollars(more)}` : "In the price" };
        })}
        onPick={(handle) => set({ handle })}
      />
      <Pills className="mt-6" label={metalled ? "Faucet and handle color" : "Faucet color"} hint={metalled && `One handle: brass ${dollars(HANDLES.brass)}, black ${dollars(HANDLES.black)}, nickel or chrome ${dollars(HANDLES.nickel)}.`} value={design.metal} options={keys(METAL_NAMES).map((m) => ({ value: m, name: METAL_NAMES[m], swatch: METAL_DOTS[m] }))} onPick={(metal) => set({ metal })} />

      {others.length > 0 && (
        <div className="mt-8">
          <h3 className="mb-3 font-display text-[0.98rem] font-medium text-ivory">More styles, in another size</h3>
          <div className="grid grid-cols-2 gap-2.5">
            {others.map((s, i) => {
              const d = resized[i];
              const why = width < s.min ? `Needs ${s.min} in or wider` : `Fits up to ${s.max} in`;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    replace(d);
                    note(`Now ${inches(d.width)} in wide, so ${s.name.toLowerCase()} fit${s.name.endsWith("s") ? "" : "s"}.`, design);
                  }}
                  className={cn(CARD, "border-white/10 hover:border-white/30")}
                >
                  <Face s={s} d={d} span={Math.max(...resized.map((r) => r.width)) * 1.1} note={`${why}. Make it ${near(s)} in`} />
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
