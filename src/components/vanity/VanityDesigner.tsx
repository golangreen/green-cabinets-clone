// The bathroom vanity designer: a picture that is always in view, five steps, one brass button.
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { dollars, priceOf } from "@/lib/vanity/price";
import "@/components/plans/plans.css";
import "./vanity.css";
import { ColorStep } from "./ColorStep";
import { SizeStep } from "./SizeStep";
import { Stage, type StageHandle } from "./Stage";
import { StyleStep } from "./StyleStep";
import { TopStep } from "./TopStep";
import { TABS, designLink, useVanity, type Tab } from "./store";
import { say } from "./words";

const QuoteStep = lazy(() => import("./QuoteStep"));
const LookCloser = lazy(() => import("./LookCloser").then((m) => ({ default: m.LookCloser })));
const PriceSheet = lazy(() => import("./PriceSheet").then((m) => ({ default: m.PriceSheet })));

const TAB_NAMES: Record<Tab, string> = { color: "Color", size: "Size", style: "Style", top: "Top", quote: "Quote" };
const NEXT: Record<Exclude<Tab, "quote">, { to: Tab; words: string }> = {
  color: { to: "size", words: "Next: size" },
  size: { to: "style", words: "Next: style" },
  style: { to: "top", words: "Next: top" },
  top: { to: "quote", words: "Get my quote" },
};

export async function copyDesignLink() {
  const url = designLink(useVanity.getState().design);
  try {
    await navigator.clipboard.writeText(url);
    toast("Link copied. Open it on any phone or computer.");
  } catch {
    window.prompt("Copy this link:", url);
  }
}

async function share() {
  const url = designLink(useVanity.getState().design);
  const touch = window.matchMedia("(pointer: coarse)").matches;
  if (touch && navigator.share) {
    try {
      await navigator.share({ title: "My vanity", text: "Look at the vanity I designed.", url });
      return;
    } catch (e) {
      if ((e as Error).name === "AbortError") return;
    }
  }
  await copyDesignLink();
}

export default function VanityDesigner() {
  const { design, tab, notice, sent, go, load, clearNote, replace, startOver } = useVanity();
  const root = useRef<HTMLElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const stage = useRef<StageHandle>(null);
  const [sheet, setSheet] = useState<"look" | "price" | null>(null);
  const [spoken, setSpoken] = useState("");
  const total = dollars(priceOf(design).total);

  useEffect(load, [load]);

  const open = useCallback(
    (t: Tab) => {
      go(t);
      // a new step starts at its top, and the picture stays where it is
      requestAnimationFrame(() => {
        const el = root.current;
        if (!el) return;
        const wide = window.matchMedia("(min-width: 1024px)").matches;
        const top = el.getBoundingClientRect().top + window.scrollY - (wide ? 80 : 0);
        if (window.scrollY > top) window.scrollTo({ top, behavior: "auto" });
        body.current?.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
      });
    },
    [go],
  );

  // the change in words, for people who listen to the page
  useEffect(() => {
    const t = window.setTimeout(() => setSpoken(`${say(design)} ${total}, cabinet only.`), 900);
    return () => window.clearTimeout(t);
  }, [design, total]);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(clearNote, notice.undo ? 9000 : 6000);
    return () => window.clearTimeout(t);
  }, [notice, clearNote]);

  const quoting = tab === "quote";
  const welcome = notice?.text.startsWith("Welcome back");

  return (
    <section ref={root} className="vd" data-plain={quoting || undefined} aria-label="Vanity designer">
      <h1 className="vd-h1 pointer-events-none absolute -top-16 left-[4.6rem] z-[60] flex h-16 items-center font-lux text-[1.4rem] leading-none text-ivory sm:left-[5.6rem] md:-top-20 md:h-20 md:text-2xl lg:left-[calc(100%-var(--panel)+2rem)] lg:top-[6.1rem] lg:z-10 lg:h-auto">Design your vanity</h1>

      <div className="vd-stage">
        <Stage ref={stage} className="absolute inset-0" hidden={quoting} onLook={() => setSheet("look")} />
      </div>

      <div className="vd-panel">
        <nav aria-label="Steps" className="vd-tabs border-b border-white/10 bg-ink">
          <ul className="mx-auto flex h-full max-w-[720px] px-1 lg:px-5">
            {TABS.map((t) => (
              <li key={t} className="h-full flex-1">
                <button
                  type="button"
                  aria-current={t === tab ? "step" : undefined}
                  onClick={() => open(t)}
                  className={cn(
                    "relative flex h-full w-full items-center justify-center font-display text-[0.98rem] max-[359px]:text-[0.92rem]",
                    t === tab ? "font-medium text-ivory after:absolute after:inset-x-2 after:bottom-0 after:h-[3px] after:rounded-full after:bg-brass" : "text-ivory/75 hover:text-ivory",
                  )}
                >
                  {TAB_NAMES[t]}
                </button>
              </li>
            ))}
          </ul>
        </nav>

        {quoting ? (
          <Suspense fallback={<div className="vd-body min-h-[60svh]" />}>
            <QuoteStep stage={stage} bodyRef={body} onPrice={() => setSheet("price")} onChange={() => open("color")} />
          </Suspense>
        ) : (
          <>
            <div ref={body} className="vd-body">
              <div key={tab} className="plan-step mx-auto max-w-[720px] px-4 pb-6 pt-5 md:px-6 lg:px-8 lg:pt-8">
                {tab === "color" && <ColorStep />}
                {tab === "size" && <SizeStep />}
                {tab === "style" && <StyleStep />}
                {tab === "top" && <TopStep />}
                <div className="mt-6 flex flex-wrap items-center gap-x-6 border-t border-white/10 pt-3">
                  <button type="button" onClick={share} className="plan-press min-h-[44px] font-display text-[0.95rem] text-ivory/80 underline underline-offset-4 hover:text-ivory">
                    Save or share
                  </button>
                  <button type="button" onClick={startOver} className="plan-press min-h-[44px] font-display text-[0.95rem] text-ivory/80 underline underline-offset-4 hover:text-ivory">
                    Start over
                  </button>
                </div>
              </div>
            </div>
            <div className="vd-bar border-t border-white/10 bg-[#161412]">
              {notice && (
                <div key={notice.key} role="status" className="plan-step absolute inset-x-3 bottom-full mb-3 flex items-center justify-between gap-2 rounded-2xl border border-white/15 bg-[#26221D] py-1.5 pl-4 pr-1.5 font-display text-[0.95rem] leading-snug text-ivory shadow-2xl md:mx-auto md:max-w-[560px]">
                  <span className="py-1.5">{notice.text}</span>
                  <span className="flex shrink-0 items-center">
                    {notice.undo && (
                      <button type="button" className="plan-press min-h-[44px] px-2.5 font-medium text-brass underline underline-offset-4" onClick={() => (welcome ? startOver() : (replace(notice.undo!), clearNote()))}>
                        {welcome ? "Start over" : "Undo"}
                      </button>
                    )}
                    <button type="button" aria-label="Close" className="plan-press inline-flex h-11 w-9 items-center justify-center text-ivory/70" onClick={clearNote}>
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </span>
                </div>
              )}
              <PriceBar total={total} onPrice={() => setSheet("price")}>
                <button type="button" className="lux-btn !min-h-[52px] !px-7 max-[359px]:!px-5" onClick={() => open(NEXT[tab as Exclude<Tab, "quote">].to)}>
                  {NEXT[tab as Exclude<Tab, "quote">].words}
                </button>
              </PriceBar>
            </div>
          </>
        )}
      </div>

      <p className="sr-only" aria-live="polite">
        {sent ? "" : spoken}
      </p>
      <Suspense fallback={null}>
        {sheet === "look" && <LookCloser open onClose={() => setSheet(null)} />}
        {sheet === "price" && (
          <PriceSheet
            open
            onClose={() => setSheet(null)}
            onQuote={() => {
              setSheet(null);
              if (!quoting) window.setTimeout(() => open("quote"), 60);
            }}
          />
        )}
      </Suspense>
    </section>
  );
}

export function PriceBar({ total, onPrice, children }: { total: string; onPrice: () => void; children: React.ReactNode }) {
  return (
    <div className="mx-auto flex max-w-[720px] items-center justify-between gap-3 px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] md:px-6 lg:px-8 lg:py-5">
      <button type="button" onClick={onPrice} aria-label={`${total}, cabinet only. See why`} className="plan-press min-h-[56px] min-w-0 text-left font-display">
        <span className="plan-figures block text-[1.6rem] font-semibold leading-tight text-ivory">{total}</span>
        <span className="block text-[0.86rem] leading-tight text-ivory/75">
          Cabinet only. <span className="underline underline-offset-4">See why</span>
        </span>
      </button>
      <div className="shrink-0">{children}</div>
    </div>
  );
}
