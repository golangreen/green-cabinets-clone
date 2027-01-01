// Vanity designer: small pieces the steps share. Big targets, plain words, one brass button at a time.
import { useRef, type KeyboardEvent, type ReactNode } from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { tileOf, type Finish } from "@/lib/vanity/catalog";

/** keep: a line people need to read, so it stays on short phones too. */
export function StepTitle({ title, hint, keep }: { title: string; hint?: ReactNode; keep?: boolean }) {
  return (
    <div className="mb-4 lg:mb-6 lg:pt-7">
      <h2 tabIndex={-1} className="font-lux text-[1.75rem] leading-[1.1] text-ivory outline-none focus-visible:!outline-none lg:text-[2rem] xl:text-[2.4rem]">
        {title}
      </h2>
      {hint && <p className={cn(!keep && "vd-hint", "mt-1.5 font-display text-[0.95rem] leading-snug text-ivory/70 [text-wrap:balance]")}>{hint}</p>}
    </div>
  );
}

/** New content starts at its top, with the picture still in view. */
export function toStepTop() {
  requestAnimationFrame(() => {
    const el = document.querySelector<HTMLElement>(".vd");
    if (!el) return;
    // where the tabs stick: under the fixed bar on computers, at the very top on phones
    const head = parseFloat(getComputedStyle(el).getPropertyValue("--head")) || 0;
    const top = el.getBoundingClientRect().top + window.scrollY + head;
    if (window.scrollY > top) window.scrollTo({ top });
    el.querySelector<HTMLElement>(".vd-body h2")?.focus({ preventScroll: true });
  });
}

export function GroupTitle({ children, side, id }: { children: ReactNode; side?: ReactNode; id?: string }) {
  return (
    <div className="mb-2.5 flex items-baseline justify-between gap-3">
      <h3 id={id} className="font-display text-[0.98rem] font-medium text-ivory">
        {children}
      </h3>
      {side && <span className="shrink-0 font-display text-[0.88rem] text-ivory/70">{side}</span>}
    </div>
  );
}

/** Arrow keys walk a radio group made of our own buttons. */
export function useRadioKeys<T>(items: T[], value: T | undefined, pick: (v: T) => void) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const at = items.findIndex((i) => i === value);
  return (i: number) => ({
    ref: (el: HTMLButtonElement | null) => {
      refs.current[i] = el;
    },
    role: "radio" as const,
    "aria-checked": items[i] === value,
    tabIndex: i === at || (at < 0 && i === 0) ? 0 : -1,
    onClick: () => pick(items[i]),
    onKeyDown: (e: KeyboardEvent) => {
      const dir = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
      if (!dir) return;
      e.preventDefault();
      const j = (i + dir + items.length) % items.length;
      refs.current[j]?.focus();
      pick(items[j]);
    },
  });
}

export function Tick() {
  return (
    <span aria-hidden="true" className="absolute right-3 top-3 flex h-7 w-7 items-center justify-center rounded-full bg-brass text-ink shadow">
      <Check className="h-4 w-4" strokeWidth={3} />
    </span>
  );
}

const TILE = "plan-press relative flex min-w-0 flex-col justify-start rounded-2xl border-2 p-1.5 text-left";

export function Photo({ src, hex, alt = "", className }: { src?: string; hex: string; alt?: string; className?: string }) {
  return src ? (
    <img src={src} alt={alt} width={360} height={360} loading="lazy" decoding="async" draggable={false} className={cn("object-cover", className)} style={{ background: hex }} />
  ) : (
    <span aria-hidden={alt ? undefined : "true"} role={alt ? "img" : undefined} aria-label={alt || undefined} className={cn("block", className)} style={{ background: hex }} />
  );
}

/** A group of color tiles that behaves like radio buttons. */
export function ColorTiles({ finishes, value, onPick, extra, labelledBy, wide }: { finishes: Finish[]; value: string; onPick: (id: string) => void; extra?: (f: Finish) => string; labelledBy?: string; wide?: boolean }) {
  const ids = finishes.map((f) => f.id);
  const radio = useRadioKeys(ids, value, onPick);
  return (
    <div role="radiogroup" aria-labelledby={labelledBy} aria-label={labelledBy ? undefined : "Colors"} className={cn("-mx-2 grid gap-2 lg:gap-x-3", wide ? "grid-cols-3 one:min-[480px]:grid-cols-4" : "grid-cols-3")}>
      {finishes.map((f, i) => {
        const on = f.id === value;
        const more = extra?.(f);
        return (
          <button key={f.id} type="button" {...radio(i)} aria-label={`${f.name}, ${f.hint}${more ? `, ${more}` : ""}`} className={cn(TILE, on ? "border-brass bg-[#1F1C19]" : "border-transparent hover:bg-white/[0.04]")}>
            <Photo src={tileOf(f)} hex={f.hex} className="vd-tile aspect-[5/4] w-full rounded-[0.65rem] ring-1 ring-inset ring-white/10" />
            {on && <Tick />}
            <span className="mt-1.5 block break-words font-display text-[0.9rem] font-medium leading-tight text-ivory">{f.name}</span>
            <span className="mt-0.5 block pb-0.5 font-display text-[0.875rem] leading-tight text-ivory/70">{f.hint}</span>
            {more && <span className="block pb-0.5 font-display text-[0.875rem] leading-tight text-ivory/70">{more}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** A row of short choices: pill buttons that behave like radio buttons. */
export function Pills<T extends string | number>({ label, hideLabel, hint, value, options, onPick, className }: { label: string; hideLabel?: boolean; hint?: ReactNode; value: T; options: Array<{ value: T; name: ReactNode; sub?: string; swatch?: string }>; onPick: (v: T) => void; className?: string }) {
  const radio = useRadioKeys(
    options.map((o) => o.value),
    value,
    onPick,
  );
  return (
    <div className={className}>
      <p className={cn("mb-2 font-display text-[0.98rem] font-medium text-ivory", hideLabel && "sr-only")}>{label}</p>
      <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2">
        {options.map((o, i) => {
          const on = o.value === value;
          return (
            <button
              key={String(o.value)}
              type="button"
              {...radio(i)}
              className={cn(
                "plan-press inline-flex min-h-[48px] items-center gap-2.5 rounded-full border-2 px-4 py-1.5 text-left font-display text-[0.95rem] leading-tight",
                on ? "border-brass bg-[#1F1C19] text-ivory" : "border-white/15 text-ivory/90 hover:border-white/35",
              )}
            >
              {o.swatch && <span aria-hidden="true" className="h-5 w-5 rounded-full ring-1 ring-white/25" style={{ background: o.swatch }} />}
              <span>
                {o.name}
                {o.sub && <span className="block text-[0.8rem] text-ivory/70">{o.sub}</span>}
              </span>
            </button>
          );
        })}
      </div>
      {hint && <p className="mt-2 font-display text-[0.88rem] leading-snug text-ivory/70">{hint}</p>}
    </div>
  );
}

export function Switch({ title, sub, on, onChange }: { title: ReactNode; sub?: ReactNode; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)} className={cn("plan-press flex min-h-[64px] w-full items-center justify-between gap-4 rounded-2xl border-2 px-4 py-3 text-left", on ? "border-brass bg-[#1F1C19]" : "border-white/15 hover:border-white/35")}>
      <span>
        <span className="block font-display text-[1rem] font-medium leading-snug text-ivory">{title}</span>
        {sub && <span className="mt-0.5 block font-display text-[0.88rem] leading-snug text-ivory/70">{sub}</span>}
      </span>
      <span aria-hidden="true" className={cn("relative h-8 w-[3.25rem] shrink-0 rounded-full transition-colors duration-200", on ? "bg-brass" : "bg-white/20")}>
        <span className={cn("absolute left-1 top-1 h-6 w-6 rounded-full transition-transform duration-200", on ? "translate-x-5 bg-ink" : "bg-ivory")} />
      </span>
    </button>
  );
}
