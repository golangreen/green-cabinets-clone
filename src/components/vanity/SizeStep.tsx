// Step 2: the size. Big buttons, a slider, the common sizes, and help for people who never measured.
import { useEffect, useId, useState } from "react";
import { Minus, Plus } from "lucide-react";
import { ResponsiveSheet, RoundButton } from "@/components/plans/ui";
import { parseLength } from "@/lib/plans/units";
import { inches } from "@/lib/vanity/price";
import { isFlatMirror } from "@/lib/vanity/cabinet";
import { DEPTH, WIDTH, heightRange, styleOf } from "@/lib/vanity/rules";
import { Pills, StepTitle } from "./parts";
import { useVanity } from "./store";

const SIZES = [24, 30, 36, 48, 60, 72];
const MIRROR_SIZES = [18, 24, 30, 36, 48, 60];

/** The big number. It can be typed: 36, 35.5 and 35 1/2 all work. Phones have no "1/2" key, so there is a button for it. */
function BigNumber({ value, range, label, onChange }: { value: number; range: [number, number]; label: string; onChange: (v: number) => void }) {
  const [text, setText] = useState(inches(value));
  const [typing, setTyping] = useState(false);
  const [note, setNote] = useState("");
  const id = useId();
  const half = value % 1 === 0.5;
  useEffect(() => {
    if (!typing) setText(inches(value));
  }, [value, typing]);
  const step = (by: number) => {
    setNote("");
    const next = by > 0 ? Math.floor(value + 1) : Math.ceil(value - 1);
    onChange(Math.min(range[1], Math.max(range[0], next)));
  };
  const done = () => {
    setTyping(false);
    const v = parseLength(text, "in");
    if (v == null || v <= 0) {
      setNote(text.trim() ? "Please type a number, like 36 or 35.5." : "");
      setText(inches(value));
      return;
    }
    setNote(v < range[0] || v > range[1] ? `We build from ${range[0]} to ${range[1]} in wide.` : "");
    onChange(Math.min(range[1], Math.max(range[0], v)));
  };
  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <RoundButton label="1 inch smaller" disabled={value <= range[0]} onClick={() => step(-1)} className="!h-[60px] !w-[60px]">
          <Minus className="h-6 w-6" aria-hidden="true" />
        </RoundButton>
        <label className="flex min-w-0 items-baseline justify-center gap-2">
          <span className="sr-only">{label}, in inches</span>
          <input
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={text}
            aria-describedby={`${id}-note`}
            onFocus={(e) => {
              setTyping(true);
              e.currentTarget.select();
            }}
            onChange={(e) => setText(e.target.value)}
            onBlur={done}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            style={{ width: `${Math.max(2.2, text.length * 0.62)}em` }}
            className="plan-figures max-w-[6em] border-b-2 border-white/25 bg-transparent text-center font-display text-[2.6rem] font-semibold leading-tight text-ivory focus:border-brass focus:outline-none focus-visible:!outline-none"
          />
          <span aria-hidden="true" className="whitespace-nowrap font-display text-xl text-ivory/80">
            in
          </span>
        </label>
        <RoundButton label="1 inch wider" disabled={value >= range[1]} onClick={() => step(1)} className="!h-[60px] !w-[60px]">
          <Plus className="h-6 w-6" aria-hidden="true" />
        </RoundButton>
      </div>
      <input
        type="range"
        className="vd-range mt-2"
        min={range[0]}
        max={range[1]}
        step={1}
        value={Math.round(value)}
        aria-label={label}
        aria-valuetext={`${inches(value)} inches`}
        onChange={(e) => {
          setNote("");
          onChange(Number(e.target.value));
        }}
        style={{ "--at": `${((value - range[0]) / (range[1] - range[0])) * 100}%` } as React.CSSProperties}
      />
      <div className="-mt-1 flex min-h-[44px] items-center justify-between gap-3">
        <p id={`${id}-note`} role="status" className="font-display text-[0.92rem] leading-snug text-[#E8B59B]">
          {note}
        </p>
        <button
          type="button"
          disabled={half ? value - 0.5 < range[0] : value + 0.5 > range[1]}
          onClick={() => {
            setNote("");
            onChange(half ? value - 0.5 : value + 0.5);
          }}
          className="plan-press min-h-[44px] shrink-0 font-display text-[0.95rem] text-ivory/85 underline underline-offset-4 disabled:opacity-40"
        >
          {half ? "Take off 1/2 in" : "Add 1/2 in"}
        </button>
      </div>
    </div>
  );
}

/** One more size, in place: minus, the number, plus. */
export function Amount({ label, value, min, max, step = 1, unit = "in", onChange }: { label: string; value: number; min: number; max: number; step?: number; unit?: string; onChange: (v: number) => void }) {
  return (
    <div role="group" aria-label={label} className="flex items-center justify-between gap-3">
      <span className="font-display text-[0.98rem] leading-snug text-ivory">{label}</span>
      <span className="flex shrink-0 items-center gap-2">
        <RoundButton label={`${label}: less`} disabled={value <= min} onClick={() => onChange(Math.max(min, value - step))}>
          <Minus className="h-5 w-5" aria-hidden="true" />
        </RoundButton>
        <output className="plan-figures min-w-[4.2rem] text-center font-display text-[1.05rem] text-ivory">
          {inches(value)}
          {unit && ` ${unit}`}
        </output>
        <RoundButton label={`${label}: more`} disabled={value >= max} onClick={() => onChange(Math.min(max, value + step))}>
          <Plus className="h-5 w-5" aria-hidden="true" />
        </RoundButton>
      </span>
    </div>
  );
}

export function SizeStep() {
  const design = useVanity((s) => s.design);
  const set = useVanity((s) => s.set);
  const setWalls = useVanity((s) => s.setWalls);
  const setWidth = useVanity((s) => s.setWidth);
  const setCabinet = useVanity((s) => s.setCabinet);
  const [more, setMore] = useState(false);
  const [help, setHelp] = useState(false);
  const mirror = design.piece === "cabinet";
  const width = mirror ? design.cabinet.width : design.width;
  const change = mirror ? (w: number) => setCabinet({ width: w }) : setWidth;
  const range: [number, number] = mirror ? [18, 60] : WIDTH;
  const style = styleOf(design.style);
  const what = mirror ? "mirror cabinet" : "vanity";

  return (
    <div>
      <StepTitle title={`How wide is your ${what}?`} keep hint="Not sure? A guess is fine. We measure before we build." />
      <BigNumber label={`Width of the ${what}`} value={width} range={range} onChange={change} />
      <Pills label="Common sizes" hideLabel className="mt-1 [&_button]:min-w-[calc(33.333%-0.34rem)] [&_button]:justify-center one:min-[480px]:[&_button]:min-w-0" value={width} options={(mirror ? MIRROR_SIZES : SIZES).map((v) => ({ value: v, name: `${v} in` }))} onPick={change} />
      {!mirror && (
        <Pills
          className="mt-6"
          label="Is there a wall right beside it?"
          hint={design.wallLeft || design.wallRight ? "Give us the space. We make the cabinet a little smaller, so it fits." : undefined}
          value={design.wallLeft ? (design.wallRight ? "both" : "left") : design.wallRight ? "right" : "none"}
          options={[
            { value: "none", name: "No" },
            { value: "left", name: "On the left" },
            { value: "right", name: "On the right" },
            { value: "both", name: "Both sides" },
          ]}
          onPick={(v) => setWalls(v === "left" || v === "both", v === "right" || v === "both")}
        />
      )}
      <button type="button" className="lux-btn-ghost mt-6 w-full" onClick={() => setHelp(true)}>
        Help me measure
      </button>
      <div className="mt-5 border-t border-white/10 pt-3">
        <button type="button" aria-expanded={more} onClick={() => setMore(!more)} className="plan-press flex min-h-[52px] w-full items-center justify-between gap-3 text-left font-display text-[0.98rem] text-ivory">
          <span>{mirror ? `${isFlatMirror(design.cabinet) ? "Height" : `Depth ${inches(design.cabinet.depth)} in, height`} ${inches(design.cabinet.height)} in` : `Depth ${inches(design.depth)} in, height ${inches(design.height)} in`}</span>
          <span className="text-brass underline underline-offset-4">{more ? "Close" : "Change"}</span>
        </button>
        {more && (
          <div className="space-y-4 pb-2 pt-2">
            {mirror ? (
              <>
                {!isFlatMirror(design.cabinet) && <Amount label="Depth, wall to front" value={design.cabinet.depth} min={4} max={6} step={0.5} onChange={(depth) => setCabinet({ depth })} />}
                <Amount label="Height" value={design.cabinet.height} min={26} max={40} onChange={(height) => setCabinet({ height })} />
              </>
            ) : (
              <>
                <Amount label="Depth, wall to front" value={design.depth} min={style.id === "powder" ? 16 : DEPTH[0]} max={DEPTH[1]} step={0.5} onChange={(depth) => set({ depth })} />
                {design.mount === "floating" && <Amount label="Cabinet height" value={design.height} min={heightRange(design)[0]} max={heightRange(design)[1]} onChange={(height) => set({ height })} />}
                <Amount label="Floor to the stone top" value={design.counterHeight} min={design.sink === "vessel" ? 28 : 32} max={design.sink === "vessel" ? 31 : 36} step={0.5} onChange={(counterHeight) => set({ counterHeight })} />
              </>
            )}
            <p className="font-display text-[0.92rem] text-ivory/70">Depth and height do not change the price.</p>
          </div>
        )}
      </div>
      <HelpMeasure key={help ? "open" : "shut"} open={help} onClose={() => setHelp(false)} width={width} range={range} onUse={change} what={what} />
    </div>
  );
}

const LINE = { fill: "none", stroke: "#F2ECE2", strokeWidth: 2.5, strokeLinecap: "round", strokeLinejoin: "round" } as const;
const ARROW = { ...LINE, stroke: "#C6A15B", strokeWidth: 3 } as const;
function Arrow({ x1, x2, y }: { x1: number; x2: number; y: number }) {
  return <path {...ARROW} d={`M${x1} ${y}H${x2}M${x1 + 7} ${y - 6}l-7 6l7 6M${x2 - 7} ${y - 6}l7 6l-7 6`} />;
}
const WAYS: Array<{ art: JSX.Element; title: string; text: string }> = [
  {
    title: "I have a vanity now",
    text: "Measure the cabinet from left side to right side. Do not measure the stone top.",
    art: (
      <>
        <path {...LINE} d="M14 30H106M22 30V74H98V30M22 52H98M52 41h16M52 63h16" />
        <Arrow x1={22} x2={98} y={88} />
      </>
    ),
  },
  {
    title: "It goes between two walls",
    text: "Measure wall to wall at the back and at the front. Use the smaller number. We make the cabinet a little smaller, so it fits.",
    art: (
      <>
        <path {...LINE} d="M14 12V92M106 12V92M14 92H106" />
        <path {...LINE} strokeDasharray="5 6" d="M14 60H106" />
        <Arrow x1={19} x2={101} y={38} />
      </>
    ),
  },
  {
    title: "One side is open",
    text: "Measure from the wall to where you want it to stop. Check that the door can still open. Stop 15 inches or more from the middle of the toilet, and keep 21 inches free in front.",
    art: (
      <>
        <path {...LINE} d="M14 12V92H112M14 60H80V92" />
        <Arrow x1={19} x2={80} y={40} />
      </>
    ),
  },
];

function HelpMeasure({ open, onClose, width, range, onUse, what }: { open: boolean; onClose: () => void; width: number; range: [number, number]; onUse: (v: number) => void; what: string }) {
  const [sheets, setSheets] = useState(Math.max(range[0] / 11, Math.round((width / 11) * 2) / 2));
  // the brass button never brings in a number nobody counted
  const [counted, setCounted] = useState(false);
  const count = (by: number) => {
    setCounted(true);
    setSheets(sheets + by);
  };
  const about = Math.min(range[1], Math.max(range[0], Math.round(sheets * 11)));
  return (
    <ResponsiveSheet
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title="Help me measure"
      footer={
        <div className="flex flex-col items-center gap-1">
          <button
            type="button"
            className="lux-btn w-full"
            onClick={() => {
              if (counted) onUse(about);
              onClose();
            }}
          >
            {counted ? `Use ${about} in` : "Done"}
          </button>
          {counted && (
            <button type="button" className="plan-press min-h-[44px] px-3 font-display text-[0.95rem] text-ivory/80 underline underline-offset-4" onClick={onClose}>
              Keep {inches(width)} in
            </button>
          )}
        </div>
      }
    >
      <ul className="space-y-3">
        {WAYS.map((w) => (
          <li key={w.title} className="flex items-center gap-4 rounded-2xl border border-white/12 p-3.5">
            <svg viewBox="0 0 120 100" className="h-20 w-24 shrink-0" aria-hidden="true">
              {w.art}
            </svg>
            <p className="font-display text-[0.95rem] leading-snug text-ivory/80">
              <span className="mb-0.5 block text-[1rem] font-medium text-ivory">{w.title}</span>
              {w.text}
            </p>
          </li>
        ))}
      </ul>
      <div className="mt-6">
        <h3 className="font-lux text-[1.5rem] text-ivory">No tape measure?</h3>
        <p className="mt-1 font-display text-[0.95rem] leading-snug text-ivory/80">Use a sheet of letter paper. The long side is 11 in. How many sheets fit across your {what}?</p>
        <div className="mt-4 flex items-center justify-between gap-3">
          <RoundButton label="Half a sheet less" disabled={sheets * 11 <= range[0]} onClick={() => count(-0.5)} className="!h-14 !w-14">
            <Minus className="h-5 w-5" aria-hidden="true" />
          </RoundButton>
          <p className="text-center font-display text-ivory" aria-live="polite">
            <span className="plan-figures block text-[1.6rem] font-semibold leading-tight">
              {inches(sheets)} {sheets === 1 ? "sheet" : "sheets"}
            </span>
            <span className="text-[0.95rem] text-ivory/80">About {about} in</span>
          </p>
          <RoundButton label="Half a sheet more" disabled={sheets * 11 >= range[1]} onClick={() => count(0.5)} className="!h-14 !w-14">
            <Plus className="h-5 w-5" aria-hidden="true" />
          </RoundButton>
        </div>
      </div>
    </ResponsiveSheet>
  );
}
