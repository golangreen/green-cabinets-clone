// Step 4: the stone, the handles and the mirror cabinet. Everything rare waits in More options.
import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { LEAD_STONES, OWN_TOP, STONES, stoneOf, stoneTile, type Stone } from "@/lib/vanity/catalog";
import { LED, SHELF, dollars, rateFor } from "@/lib/vanity/price";
import { canOpenBase, shelfChoices, shelfMax, styleOf } from "@/lib/vanity/rules";
import { CABINET_NAMES, HANDLE_NAMES, METAL_NAMES, SHELF_NAMES } from "./words";
import { Photo, Pills, StepTitle, Switch, Tick, useRadioKeys } from "./parts";
import { Amount } from "./SizeStep";
import { useVanity } from "./store";

const METAL_DOTS = { brass: "#B08A52", black: "#26231F", nickel: "#B5B0A8", chrome: "#DADDDF" } as const;
const keys = <T extends string>(o: Record<T, string>) => Object.keys(o) as T[];

function Stones({ all }: { all: boolean }) {
  const counter = useVanity((s) => s.design.counter);
  const set = useVanity((s) => s.set);
  const lead = LEAD_STONES.map((id) => stoneOf(id)).filter(Boolean) as Stone[];
  const chosen = stoneOf(counter);
  const list = all ? [...lead, ...STONES.filter((s) => !LEAD_STONES.includes(s.id))] : chosen && !LEAD_STONES.includes(chosen.id) ? [chosen, ...lead] : lead;
  const ids = [...list.map((s) => s.id), OWN_TOP];
  const radio = useRadioKeys(ids, counter, (id) => set({ counter: id }));
  return (
    <div role="radiogroup" aria-label="Stone top" className="-mx-2 grid grid-cols-3 gap-2 lg:gap-x-3">
      {list.map((s, i) => {
        const on = s.id === counter;
        return (
          <button key={s.id} type="button" {...radio(i)} aria-label={`${s.name}, ${s.hint}`} className={cn("plan-press relative flex min-w-0 flex-col justify-start rounded-2xl border-2 p-1.5 text-left", on ? "border-brass bg-[#1F1C19]" : "border-transparent hover:bg-white/[0.04]")}>
            <Photo src={stoneTile(s)} hex={s.hex} className="vd-tile aspect-[5/4] w-full rounded-[0.65rem] ring-1 ring-inset ring-white/10" />
            {on && <Tick />}
            <span className="mt-1.5 block break-words px-0.5 font-display text-[0.88rem] font-medium leading-tight text-ivory">{s.name}</span>
            <span className="mt-0.5 block px-0.5 pb-0.5 font-display text-[0.8rem] leading-tight text-ivory/70">{s.hint}</span>
          </button>
        );
      })}
      <button type="button" {...radio(list.length)} className={cn("plan-press col-span-3 mx-2 flex min-h-[52px] items-center rounded-2xl border-2 px-4 py-2 text-left font-display text-[0.98rem] text-ivory", counter === OWN_TOP ? "border-brass bg-[#1F1C19]" : "border-white/15 hover:border-white/35")}>
        I have my own top
      </button>
    </div>
  );
}

export function TopStep() {
  const design = useVanity((s) => s.design);
  const set = useVanity((s) => s.set);
  const setCabinet = useVanity((s) => s.setCabinet);
  const [all, setAll] = useState(false);
  const c = design.cabinet;

  if (design.piece === "cabinet") {
    return (
      <div>
        <StepTitle title="Add the vanity?" hint="You picked only a mirror cabinet, so there is no stone top." />
        <Switch title="Add a matching vanity" sub={`${design.width} in, same wood`} on={false} onChange={() => set({ piece: "set" })} />
      </div>
    );
  }
  const set1 = design.piece === "set";
  const mirrorWidth = Math.min(60, design.width);
  return (
    <div>
      <StepTitle title="Pick your stone top" hint="The price for stone comes in your quote." />
      <Stones all={all} />
      <button type="button" className="plan-press mt-1 min-h-[48px] font-display text-[0.95rem] text-ivory underline underline-offset-4" onClick={() => setAll(!all)} aria-expanded={all}>
        {all ? "Show fewer stones" : `See all ${STONES.length} stones`}
      </button>

      <Pills className="mt-5" label="Handles" value={design.handle} options={keys(HANDLE_NAMES).map((h) => ({ value: h, name: HANDLE_NAMES[h] }))} onPick={(handle) => set({ handle })} />
      <Pills className="mt-6" label={design.handle === "channel" || design.handle === "push" ? "Faucet color" : "Faucet and handle color"} value={design.metal} options={keys(METAL_NAMES).map((m) => ({ value: m, name: METAL_NAMES[m], swatch: METAL_DOTS[m] }))} onPick={(metal) => set({ metal })} />

      <div className="mt-7">
        <Switch
          title="Add a matching mirror cabinet"
          sub={`${Math.round(set1 ? c.width : mirrorWidth)} in, same wood, +${dollars((set1 ? c.width : mirrorWidth) * rateFor(design.finish))}`}
          on={set1}
          onChange={(on) => set({ piece: on ? "set" : "vanity", cabinet: { ...c, style: "framed", width: mirrorWidth } })}
        />
        {set1 && (
          <div className="mt-4 space-y-4">
            <Pills
              label="Mirror cabinet style"
              hideLabel
              value={c.style}
              options={[
                { value: "framed" as const, name: CABINET_NAMES.framed },
                { value: "led" as const, name: CABINET_NAMES.led, sub: `+${dollars(LED)}` },
                ...(design.width >= 24 ? [{ value: "framed-shelf" as const, name: "With an open shelf", sub: `+${dollars(SHELF)}` }] : []),
              ]}
              onPick={(style) => setCabinet({ style })}
            />
            <Amount label="Mirror cabinet width" value={c.width} min={18} max={mirrorWidth} onChange={(width) => setCabinet({ width })} />
          </div>
        )}
      </div>
      <MoreOptions />
    </div>
  );
}

function MoreOptions() {
  const d = useVanity((s) => s.design);
  const set = useVanity((s) => s.set);
  const shelves = shelfChoices(d);
  const sides = d.sinks === 1 && d.style === "stone-apron" ? true : d.sinks === 1 && d.style === "four-drawer";
  return (
    <details className="vd-more group mt-6 border-t border-white/10">
      <summary className="plan-press flex min-h-[60px] cursor-pointer items-center justify-between gap-3 font-display text-[1rem] font-medium text-ivory">
        More options
        <ChevronDown className="h-5 w-5 transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="space-y-7 pb-2 pt-2">
        {shelves.length > 1 && (
          <div className="space-y-4">
            <Pills label="Open shelves" value={d.shelf} options={shelves.map((s) => ({ value: s, name: SHELF_NAMES[s], sub: s === "none" ? undefined : `+${dollars(s === "both" ? 2 * SHELF : SHELF)}` }))} onPick={(shelf) => set({ shelf })} />
            {d.shelf !== "none" && <Amount label="Shelf width" value={d.shelfWidth} min={8} max={shelfMax(d)} onChange={(shelfWidth) => set({ shelfWidth })} />}
          </div>
        )}
        {canOpenBase(d) && <Switch title="Open shelf at the bottom" sub={`For towels, +${dollars(SHELF)}`} on={d.openBase} onChange={(openBase) => set({ openBase })} />}
        {(d.style === "two-drawer" || d.style === "four-drawer" || d.style === "six-drawer") && !d.openBase && (
          <Pills
            label="Drawer sizes"
            value={d.rowSplit}
            options={[
              { value: "even" as const, name: "Even" },
              { value: "deep-bottom" as const, name: "Deeper bottom" },
            ]}
            onPick={(rowSplit) => set({ rowSplit })}
          />
        )}
        <Pills
          label="Wood grain"
          value={d.grain}
          options={[
            { value: "across" as const, name: "Side to side" },
            { value: "up" as const, name: "Up and down" },
          ]}
          onPick={(grain) => set({ grain })}
        />
        {d.style !== "stone-apron" && d.style !== "powder" && (
          <Pills
            label="Sink"
            value={d.sink}
            options={[
              { value: "undermount" as const, name: "Under the stone" },
              { value: "vessel" as const, name: "Bowl on top" },
            ]}
            onPick={(sink) => set({ sink, counterHeight: sink === "vessel" ? 31 : 34 })}
          />
        )}
        {sides && (
          <Pills
            label="Where is the sink?"
            value={d.sinkSide}
            options={[
              { value: "left" as const, name: "Left" },
              { value: "center" as const, name: "Middle" },
              { value: "right" as const, name: "Right" },
            ]}
            onPick={(sinkSide) => set({ sinkSide })}
          />
        )}
        <Pills
          label="Faucet"
          value={d.faucet}
          options={[
            { value: "deck" as const, name: "On the stone" },
            { value: "wall" as const, name: "From the wall" },
          ]}
          onPick={(faucet) => set({ faucet })}
        />
        {d.style !== "powder" && (
          <Pills
            label="On the wall or on the floor?"
            hint="Same price per inch. We confirm it in your quote."
            value={d.mount}
            options={[
              { value: "floating" as const, name: "Floating on the wall" },
              { value: "standing" as const, name: "On the floor" },
            ]}
            onPick={(mount) => set({ mount, height: mount === "floating" ? styleOf(d.style).height[2] : d.height })}
          />
        )}
        <Pills
          label="Where does the water pipe go?"
          hint="Look under your sink now. We check it before we build."
          value={d.drain}
          options={[
            { value: "wall" as const, name: "Into the wall" },
            { value: "floor" as const, name: "Into the floor" },
            { value: "unsure" as const, name: "Not sure" },
          ]}
          onPick={(drain) => set({ drain })}
        />
        <div className="space-y-2.5">
          <p className="font-display text-[0.98rem] font-medium text-ivory">Is there a wall right beside it?</p>
          <Switch title="Wall on the left" on={d.wallLeft} onChange={(wallLeft) => set({ wallLeft })} />
          <Switch title="Wall on the right" on={d.wallRight} onChange={(wallRight) => set({ wallRight })} />
        </div>
        <Pills
          label="Wall in the picture"
          hint="Only for the picture. It is not in the price."
          value={d.wall}
          options={[
            { value: "plaster" as const, name: "Plain" },
            { value: "tile" as const, name: "Tile" },
            { value: "dark" as const, name: "Dark" },
          ]}
          onPick={(wall) => set({ wall })}
        />
        <Amount label="How many vanities?" value={d.qty} min={1} max={20} unit="" onChange={(qty) => set({ qty })} />
        <button type="button" className="plan-press min-h-[44px] text-left font-display text-[0.95rem] text-ivory/80 underline underline-offset-4" onClick={() => set({ piece: "cabinet" })}>
          I only need a mirror cabinet
        </button>
        <p className="font-display text-[0.92rem] leading-snug text-ivory/70">Want legs, or something not here? Tell us in the notes of your quote.</p>
      </div>
    </details>
  );
}
