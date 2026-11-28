// Price my plans: small building blocks every step uses. Big targets (44 px
// and up), labels on everything, keyboard friendly, calm.
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Check, Minus, Plus, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Drawer, DrawerClose, DrawerContent, DrawerDescription, DrawerTitle } from "@/components/ui/drawer";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import { formatLength, lengthFieldText, parseLength, type LengthUnit } from "@/lib/plans/units";
import { useBackCloses } from "./flowHistory";

/** Toast buttons big enough for every finger (44 px), in the site's colors. */
export const TOAST_BUTTONS = {
  actionButton: "!h-11 !min-h-[44px] !rounded-full !px-4 !font-display !text-[0.9rem] !bg-brass !text-ink",
  cancelButton: "!h-11 !min-h-[44px] !rounded-full !px-4 !font-display !text-[0.9rem] !bg-white/10 !text-ivory",
} as const;

// ------------------------------------------------------------ headings

/** A step's heading. Takes focus when the step opens, so screen readers and keyboards start at the top. */
export function StepHeading({
  eyebrow,
  title,
  lede,
  focus,
  className,
}: {
  eyebrow?: string;
  title: ReactNode;
  lede?: ReactNode;
  focus?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focus) ref.current?.focus({ preventScroll: true });
  }, [focus]);
  return (
    <div className={cn("mb-7 sm:mb-9", className)}>
      {eyebrow && <p className="lux-eyebrow mb-3">{eyebrow}</p>}
      <h2 ref={ref} tabIndex={-1} className="font-lux text-[2rem] leading-[1.05] text-ivory outline-none focus-visible:!outline-none sm:text-[2.6rem]">
        {title}
      </h2>
      {lede && <p className="mt-3 max-w-2xl font-display text-[1.02rem] leading-relaxed text-ivory/70">{lede}</p>}
    </div>
  );
}

export function SectionTitle({ children, hint, id }: { children: ReactNode; hint?: ReactNode; id?: string }) {
  return (
    <div className="mb-4">
      <h3 id={id} className="font-display text-[1.05rem] font-medium text-ivory">
        {children}
      </h3>
      {hint && <p className="mt-1 font-display text-sm text-stone">{hint}</p>}
    </div>
  );
}

// ------------------------------------------------------------ choices

export interface ChoiceOption<T extends string> {
  value: T;
  title: ReactNode;
  hint?: ReactNode;
  visual?: ReactNode;
  disabled?: boolean;
}

/**
 * A row or grid of big choice cards that behaves like radio buttons
 * (arrow keys move, the picked one is the tab stop).
 */
export function ChoiceGroup<T extends string>({
  label,
  labelledBy,
  value,
  onChange,
  options,
  className,
  cardClassName,
  layout = "row",
}: {
  label?: string;
  labelledBy?: string;
  value: T | undefined;
  onChange: (v: T) => void;
  options: ChoiceOption<T>[];
  className?: string;
  cardClassName?: string;
  /** row: title next to the visual; tile: visual on top. */
  layout?: "row" | "tile";
}) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const enabled = options.filter((o) => !o.disabled);
  const current = options.findIndex((o) => o.value === value);
  const onKey = (e: KeyboardEvent, i: number) => {
    const dir = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!dir) return;
    e.preventDefault();
    let j = i;
    for (let k = 0; k < options.length; k++) {
      j = (j + dir + options.length) % options.length;
      if (!options[j].disabled) break;
    }
    refs.current[j]?.focus();
    onChange(options[j].value);
  };
  return (
    <div role="radiogroup" aria-label={label} aria-labelledby={labelledBy} className={cn("grid gap-3", className)}>
      {options.map((o, i) => {
        const on = o.value === value;
        const tabStop = on || (current < 0 && enabled[0]?.value === o.value);
        return (
          <button
            key={o.value}
            ref={(el) => (refs.current[i] = el)}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={o.disabled}
            tabIndex={tabStop ? 0 : -1}
            onClick={() => onChange(o.value)}
            onKeyDown={(e) => onKey(e, i)}
            className={cn(
              "plan-press group relative flex min-h-[56px] rounded-2xl border text-left transition-[border-color,background-color] duration-200",
              layout === "tile" ? "flex-col items-stretch gap-3 p-3" : "items-center gap-4 px-4 py-3",
              on ? "border-brass bg-brass/[0.08]" : "border-white/[0.12] bg-white/[0.025] hover:border-white/30",
              o.disabled && "cursor-not-allowed opacity-40",
              cardClassName,
            )}
          >
            {o.visual}
            <span className="min-w-0 flex-1">
              <span className="block font-display text-[0.98rem] font-medium leading-snug text-ivory">{o.title}</span>
              {o.hint && <span className="mt-0.5 block font-display text-[0.85rem] leading-snug text-stone">{o.hint}</span>}
            </span>
            {layout === "tile" ? (
              on && (
                <span aria-hidden="true" className="absolute right-2 top-2 flex h-5 w-5 items-center justify-center rounded-full bg-brass text-ink">
                  <Check className="h-3.5 w-3.5" strokeWidth={3} />
                </span>
              )
            ) : (
              <span
                aria-hidden="true"
                className={cn(
                  "flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors",
                  on ? "border-brass bg-brass" : "border-white/30 bg-transparent",
                )}
              >
                {on && <span className="h-2 w-2 rounded-full bg-ink" />}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** Yes / no as two big buttons (clearer than a tiny switch for everyone). */
export function YesNo({
  label,
  hint,
  value,
  onChange,
  yes = "Yes",
  no = "No",
}: {
  label: string;
  hint?: string;
  value: boolean;
  onChange: (v: boolean) => void;
  yes?: string;
  no?: string;
}) {
  const id = useId();
  return (
    <div>
      <p id={id} className="mb-2 font-display text-[0.95rem] text-ivory">
        {label}
      </p>
      {hint && <p className="-mt-1 mb-2 font-display text-sm text-stone">{hint}</p>}
      <ChoiceGroup
        labelledBy={id}
        value={value ? "yes" : "no"}
        onChange={(v) => onChange(v === "yes")}
        className="grid-cols-2"
        options={[
          { value: "yes", title: yes },
          { value: "no", title: no },
        ]}
      />
    </div>
  );
}

// ------------------------------------------------------------ numbers and lengths

export function Stepper({
  label,
  value,
  min,
  max,
  onChange,
  format = (v) => String(v),
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
  format?: (v: number) => string;
}) {
  const id = useId();
  return (
    <div>
      <p id={id} className="mb-2 font-display text-[0.95rem] text-ivory">
        {label}
      </p>
      <div role="group" aria-labelledby={id} className="flex items-center gap-3">
        <RoundButton label={`Fewer: ${label}`} disabled={value <= min} onClick={() => onChange(Math.max(min, value - 1))}>
          <Minus className="h-5 w-5" aria-hidden="true" />
        </RoundButton>
        <output aria-live="polite" className="min-w-[4.5rem] text-center font-display text-lg text-ivory">
          {format(value)}
        </output>
        <RoundButton label={`More: ${label}`} disabled={value >= max} onClick={() => onChange(Math.min(max, value + 1))}>
          <Plus className="h-5 w-5" aria-hidden="true" />
        </RoundButton>
      </div>
    </div>
  );
}

export function RoundButton({
  label,
  onClick,
  disabled,
  children,
  className,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "plan-press inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-white/20 text-ivory transition-colors hover:border-white/50 disabled:opacity-30",
        className,
      )}
    >
      {children}
    </button>
  );
}

/**
 * A length people type the way they say it ("12 ft 6 in", 12' 6", 150 in,
 * 3.5 m). Shows back what we understood. Minus and plus nudge it.
 */
export function LengthField({
  label,
  value,
  onChange,
  unit = "ft",
  step,
  min = 1,
  max = 1200,
  hint,
  flagged,
}: {
  label: string;
  value: number | undefined;
  onChange: (inches: number) => void;
  unit?: LengthUnit;
  /** Inches per minus / plus tap. */
  step?: number;
  min?: number;
  max?: number;
  hint?: string;
  /** Show the "please check" color. */
  flagged?: boolean;
}) {
  const id = useId();
  const [text, setText] = useState(() => lengthFieldText(value, unit));
  const [focused, setFocused] = useState(false);
  const parsed = parseLength(text, unit);
  const bad = text.trim() !== "" && (parsed == null || parsed < min || parsed > max);
  const nudge = step ?? (unit === "ft" ? 6 : 1);

  // Follow outside changes (minus / plus, shape changes) when not typing.
  useEffect(() => {
    if (!focused) setText(lengthFieldText(value, unit));
  }, [value, unit, focused]);

  const commit = (t: string) => {
    setText(t);
    const v = parseLength(t, unit);
    if (v != null && v >= min && v <= max) onChange(v);
  };
  const bump = (dir: 1 | -1) => {
    const base = parsed ?? value ?? 0;
    const next = Math.min(max, Math.max(min, Math.round((base + dir * nudge) / nudge) * nudge || base + dir * nudge));
    setText(lengthFieldText(next, unit));
    onChange(next);
  };

  return (
    <div>
      <label htmlFor={id} className="mb-2 block font-display text-[0.95rem] text-ivory">
        {label}
      </label>
      <div className="flex items-center gap-2">
        <RoundButton label={`Shorter: ${label}`} onClick={() => bump(-1)} disabled={(parsed ?? value ?? 0) <= min}>
          <Minus className="h-5 w-5" aria-hidden="true" />
        </RoundButton>
        <input
          id={id}
          type="text"
          inputMode="text"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          enterKeyHint="done"
          value={text}
          aria-invalid={bad || undefined}
          aria-describedby={`${id}-echo`}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false);
            if (!bad && parsed != null) setText(lengthFieldText(parsed, unit));
          }}
          onChange={(e) => commit(e.target.value)}
          placeholder={unit === "ft" ? "12 ft 6 in" : "36 in"}
          className={cn(
            "h-12 min-w-0 flex-1 rounded-xl border bg-white/[0.04] px-4 text-center font-display text-[1.05rem] text-ivory placeholder:text-ivory/30 focus:outline-none focus-visible:outline-2 focus-visible:outline-brass",
            bad ? "border-[#E39B7B]" : flagged ? "border-brass/70" : "border-white/15",
          )}
        />
        <RoundButton label={`Longer: ${label}`} onClick={() => bump(1)} disabled={(parsed ?? value ?? 0) >= max}>
          <Plus className="h-5 w-5" aria-hidden="true" />
        </RoundButton>
      </div>
      <p id={`${id}-echo`} aria-live="polite" className={cn("mt-1.5 min-h-[1.25rem] text-center font-display text-[0.82rem]", bad ? "text-[#E9AE93]" : "text-stone")}>
        {bad
          ? parsed != null && parsed > max
            ? `That looks too big. Try a size up to ${formatLength(max)}.`
            : `Try a size like ${unit === "ft" ? "12 ft 6 in" : "36 in"}`
          : focused && parsed != null
            ? `We read that as ${formatLength(parsed)}`
            : hint || ""}
      </p>
    </div>
  );
}

// ------------------------------------------------------------ sheets

const useIsoLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

/**
 * Focus goes back where it was when a sheet or dialog closes (Esc, Close, Back),
 * even when nothing "triggered" it. Remembers the focused element as the sheet
 * opens (before the sheet moves focus inside) and returns it on close, unless
 * the caller's own onCloseAutoFocus took over (preventDefault).
 */
export function useReturnFocus(open: boolean, onCloseAutoFocus?: (e: Event) => void): (e: Event) => void {
  const opener = useRef<HTMLElement | null>(null);
  useIsoLayoutEffect(() => {
    if (!open || typeof document === "undefined") return;
    const a = document.activeElement;
    opener.current = a instanceof HTMLElement && a !== document.body ? a : null;
  }, [open]);
  return (e: Event) => {
    onCloseAutoFocus?.(e);
    const el = opener.current;
    opener.current = null;
    if (e.defaultPrevented) return;
    if (el && el.isConnected) {
      e.preventDefault();
      el.focus({ preventScroll: true });
    }
  };
}

/**
 * A bottom sheet on phones (drag down or tap Close), a centered dialog on
 * bigger screens. The footer stays put while the body scrolls.
 */
export function ResponsiveSheet({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  wide,
  bodyClassName,
  onCloseAutoFocus,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
  /** Extra classes for the scrolling body (e.g. scroll padding under a sticky drawing). */
  bodyClassName?: string;
  /** Where focus goes when the sheet closes (call preventDefault to take over). */
  onCloseAutoFocus?: (e: Event) => void;
}) {
  const mobile = useIsMobile();
  const titleRef = useRef<HTMLHeadingElement>(null);
  // The phone's Back button closes the sheet before it leaves the step.
  useBackCloses(open, () => onOpenChange(false));
  const closeFocus = useReturnFocus(open, onCloseAutoFocus);
  if (mobile) {
    return (
      // autoFocus: focus moves into the sheet (to its title) and Tab stays inside.
      <Drawer open={open} onOpenChange={onOpenChange} shouldScaleBackground={false} autoFocus>
        <DrawerContent
          className="max-h-[92dvh] border-white/10 bg-ink-2 text-ivory focus:outline-none"
          onCloseAutoFocus={closeFocus}
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            titleRef.current?.focus({ preventScroll: true });
          }}
        >
          <DrawerClose
            aria-label="Close"
            className="plan-press absolute right-3 top-4 inline-flex h-11 w-11 items-center justify-center rounded-full text-ivory/70 hover:text-ivory"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </DrawerClose>
          <div className="px-5 pb-2 pr-14 pt-3">
            <DrawerTitle ref={titleRef} tabIndex={-1} className="font-lux text-[1.75rem] font-medium leading-tight text-ivory outline-none">
              {title}
            </DrawerTitle>
            {description ? (
              <DrawerDescription className="mt-1 font-display text-sm text-stone">{description}</DrawerDescription>
            ) : (
              <DrawerDescription className="sr-only">{typeof title === "string" ? title : "Details"}</DrawerDescription>
            )}
          </div>
          <div className={cn("plan-sheet-body min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-4", bodyClassName)} data-vaul-no-drag>
            {children}
          </div>
          {footer && <div className="border-t border-white/10 bg-ink-2 px-5 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))]">{footer}</div>}
        </DrawerContent>
      </Drawer>
    );
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        onCloseAutoFocus={closeFocus}
        className={cn(
          "flex max-h-[88vh] flex-col gap-0 overflow-hidden rounded-3xl border-white/10 bg-ink-2 p-0 text-ivory [&>button:last-child]:right-5 [&>button:last-child]:top-5",
          wide ? "max-w-4xl" : "max-w-2xl",
        )}
      >
        <div className="px-8 pb-3 pt-7 pr-14">
          <DialogTitle className="font-lux text-[2rem] font-medium leading-tight text-ivory">{title}</DialogTitle>
          {description ? (
            <DialogDescription className="mt-1 font-display text-sm text-stone">{description}</DialogDescription>
          ) : (
            <DialogDescription className="sr-only">{typeof title === "string" ? title : "Details"}</DialogDescription>
          )}
        </div>
        <div className={cn("plan-sheet-body min-h-0 flex-1 overflow-y-auto overscroll-contain px-8 pb-6", bodyClassName)}>{children}</div>
        {footer && <div className="border-t border-white/10 px-8 py-4">{footer}</div>}
      </DialogContent>
    </Dialog>
  );
}

// ------------------------------------------------------------ action bar

/**
 * The bar at the bottom of a step with its one main action. Sticks to the
 * bottom of the screen while the step scrolls, full width, content lined up
 * with the step (narrow for most steps, wide for materials and design).
 */
export function ActionBar({ children, className, wide }: { children: ReactNode; className?: string; wide?: boolean }) {
  return (
    <div
      className={cn(
        "sticky bottom-0 z-30 mx-[calc(50%-50vw)] mt-10 border-t border-white/10 bg-ink px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] sm:px-6",
        className,
      )}
    >
      <div className={cn("mx-auto flex items-center gap-3", wide ? "max-w-[1152px]" : "max-w-3xl")}>{children}</div>
    </div>
  );
}

export function Shimmer({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cn("plan-shimmer rounded-2xl", className)} />;
}
