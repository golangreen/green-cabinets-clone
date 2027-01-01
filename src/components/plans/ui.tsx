// Price my plans: small building blocks every step uses. Big targets (44 px
// and up), labels on everything, keyboard friendly, calm.
import { useCallback, useContext, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { ArrowLeft, Check, Minus, Plus, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Drawer, DrawerClose, DrawerContent, DrawerDescription, DrawerTitle } from "@/components/ui/drawer";
import { cn } from "@/lib/utils";
import { formatLength, lengthFieldText, parseLength, type LengthUnit } from "@/lib/plans/units";
import { FIELD, SizesAsked, fieldEdge } from "./fields";
import { useBackCloses } from "./flowHistory";
import "./plans.css";

// ------------------------------------------------------------ screen shapes

/** Any phone held sideways, and a folding phone open sideways: two pages. */
export const BOOK = "(min-width: 560px) and (max-width: 1023.98px) and (orientation: landscape)";
/** A folding phone open upright: a page above, a page below. */
export const STACK = "(min-width: 600px) and (max-width: 767.98px) and (orientation: portrait)";

export function useMedia(query: string): boolean {
  const on = useCallback(
    (fn: () => void) => {
      const m = typeof window.matchMedia === "function" ? window.matchMedia(query) : null;
      m?.addEventListener?.("change", fn);
      return () => m?.removeEventListener?.("change", fn);
    },
    [query],
  );
  return useSyncExternalStore(on, () => Boolean(window.matchMedia?.(query)?.matches), () => false);
}

/** True when a sheet has a page of its own for its picture. */
export function useSheetPages(): boolean {
  return useMedia(`${BOOK}, ${STACK}`);
}

/**
 * Sheets are drawers on phones, and on folding phones in every position. Chosen as the
 * sheet opens and kept until it closes, so folding the phone never restarts the form in it.
 */
export function useDrawer(open: boolean): boolean {
  const now = useMedia(`(max-width: 767.98px), ${BOOK}`);
  const kept = useRef(now);
  if (!open) kept.current = now;
  return kept.current;
}

/** True while the on-screen keyboard covers part of the page. */
function useKeyboardUp(): boolean {
  const on = useCallback((fn: () => void) => {
    const v = window.visualViewport;
    v?.addEventListener("resize", fn);
    return () => v?.removeEventListener("resize", fn);
  }, []);
  const read = () => {
    const v = window.visualViewport;
    return Boolean(v && window.innerHeight - v.height * v.scale > 100);
  };
  return useSyncExternalStore(on, read, () => false);
}

/** A dialog whose middle scrolls while its Close button (44 px, its X on the line of the right padding) stays. On a folding phone it keeps to the right page (plans.css). */
export const DIALOG =
  "plan-dialog flex max-h-[calc(100dvh-24px)] flex-col gap-0 overflow-hidden rounded-3xl border-white/10 bg-ink-2 p-0 text-ivory sm:p-0 [&>button:last-child]:right-3 [&>button:last-child]:top-5 sm:[&>button:last-child]:right-[18px] sm:[&>button:last-child]:top-[27px] [&>button:last-child]:flex [&>button:last-child]:h-11 [&>button:last-child]:w-11 [&>button:last-child]:items-center [&>button:last-child]:justify-center [&>button:last-child]:rounded-full [&>button:last-child]:!bg-transparent [&>button:last-child]:text-ivory";
/** The part of it that scrolls. */
export const DIALOG_BODY = "plan-dialog-body min-h-0 overflow-y-auto overscroll-contain p-6 sm:p-8";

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
      <h2 ref={ref} tabIndex={-1} className="font-lux [text-wrap:balance] text-[2rem] leading-[1.05] text-ivory outline-none focus-visible:!outline-none sm:text-[2.6rem]">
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
              {o.hint && <span className="mt-0.5 block font-display text-sm leading-snug text-stone">{o.hint}</span>}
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
        "plan-press inline-flex h-[min(2.75rem,52px)] w-[min(2.75rem,52px)] shrink-0 items-center justify-center rounded-full border border-white/20 text-ivory transition-colors hover:border-white/50 disabled:opacity-30",
        className,
      )}
    >
      {children}
    </button>
  );
}

/** What is wrong with a typed size, in words that say what to do. */
function sizeTrouble(text: string, parsed: number | null, { min, max, unit, optional }: { min: number; max: number; unit: LengthUnit; optional: boolean }): string {
  if (!text.trim()) return optional ? "" : "Tell us this size. A rough one is fine.";
  if (parsed == null) return `We can not read that. A rough size is fine, like ${unit === "ft" ? "10 ft" : "36 in"}.`;
  if (parsed > max) return `That looks too big. Try a size up to ${formatLength(max)}.`;
  if (parsed < min) return `That looks too small. Try ${formatLength(min)} or more.`;
  return "";
}

/**
 * Tapping a box that already holds a size selects it, so the first key replaces
 * it. Phones put the cursor where the finger was after the box has focus, so the
 * selection is made again on the tap, and the first key replaces the size even
 * if the cursor still ended up in the middle of it. A second tap (or an arrow
 * key) is for fixing one number: from then on the cursor is the person's.
 */
function useTypeOver(ref: RefObject<HTMLInputElement>, replace: (text: string) => void) {
  const fresh = useRef(false);
  const put = useRef(replace);
  put.current = replace;
  const selectAll = () => {
    const el = ref.current;
    if (!el || !fresh.current || document.activeElement !== el || !el.value) return;
    const { selectionStart: from, selectionEnd: to } = el;
    // Dragged over part of it: that is what they want to change.
    if (from !== to && !(from === 0 && to === el.value.length)) return;
    try {
      el.setSelectionRange(0, el.value.length);
    } catch {
      /* not every browser lets us */
    }
  };
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const before = (e: InputEvent) => {
      const first = fresh.current;
      fresh.current = false;
      if (!first || !e.data || !e.cancelable || !/^insert(Text|ReplacementText|FromPaste)$/.test(e.inputType) || !el.value) return;
      if (el.selectionStart !== el.selectionEnd) return; // the browser replaces what is selected
      e.preventDefault();
      put.current(e.data);
    };
    el.addEventListener("beforeinput", before);
    return () => el.removeEventListener("beforeinput", before);
  }, [ref]);
  return {
    onPointerDown: () => {
      if (document.activeElement === ref.current) fresh.current = false;
    },
    onFocus: () => {
      fresh.current = true;
      selectAll();
      requestAnimationFrame(selectAll);
    },
    onClick: () => {
      selectAll();
      window.setTimeout(selectAll, 60);
    },
    onKeyDown: (e: KeyboardEvent) => {
      if (/^(Arrow|Home|End)/.test(e.key)) fresh.current = false;
    },
  };
}

/**
 * A length people type the way they say it ("12 ft 6 in", 12' 6", "about ten
 * feet", 150 in, 3.5 m). Shows back what we understood. Minus and plus nudge it.
 * What we can not read stays in the box with a red line under it: it is never
 * swapped for another size.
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
  onClear,
  start,
}: {
  label: string;
  value: number | undefined;
  onChange: (inches: number) => void;
  /** An optional size: emptying the field forgets it. */
  onClear?: () => void;
  /** Where plus and minus begin while the field is empty. */
  start?: number;
  unit?: LengthUnit;
  /** Inches per minus / plus tap. */
  step?: number;
  min?: number;
  max?: number;
  hint?: string;
}) {
  const id = useId();
  const box = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(() => lengthFieldText(value, unit));
  const [focused, setFocused] = useState(false);
  /** The person left the box with a problem in it: say so in red until it is fixed. */
  const [left, setLeft] = useState(false);
  const asked = useContext(SizesAsked);
  const parsed = parseLength(text, unit);
  const trouble = sizeTrouble(text, parsed, { min, max, unit, optional: Boolean(onClear) });
  const tooBig = parsed != null && parsed > max;
  // Calm while the words are still being typed ("about t"); a size that is too big says so at once.
  const red = Boolean(trouble) && (left || asked || tooBig);
  const nudge = step ?? (unit === "ft" ? 6 : 1);

  // Follow the size only when it changes somewhere else (another shape, minus and plus), never
  // because the box lost focus: that would swap unreadable words for the old size in silence.
  const known = useRef(value);
  useEffect(() => {
    if (known.current === value) return;
    known.current = value;
    setText(lengthFieldText(value, unit));
    setLeft(false);
  }, [value, unit]);

  const give = (v: number) => {
    known.current = v;
    onChange(v);
  };
  const commit = (t: string) => {
    setText(t);
    const v = parseLength(t, unit);
    if (!t.trim() && onClear) {
      known.current = undefined;
      onClear();
    }
    if (v == null || v < min || v > max) return;
    setLeft(false);
    give(v);
  };
  const bump = (dir: 1 | -1) => {
    const base = parsed ?? value ?? 0;
    const next = !base && start ? start : Math.min(max, Math.max(min, Math.round((base + dir * nudge) / nudge) * nudge || base + dir * nudge));
    setText(lengthFieldText(next, unit));
    setLeft(false);
    give(next);
  };
  const typeOver = useTypeOver(box, commit);

  const line = red ? trouble : focused && !trouble && parsed != null ? `We read that as ${formatLength(parsed)}` : focused && trouble ? "A rough size is fine." : hint;
  return (
    <div>
      <label htmlFor={id} className="mb-2 block font-display text-[0.95rem] text-ivory">
        {label} {onClear && <span className="text-stone">(optional)</span>}
      </label>
      <div className="flex items-center gap-2">
        <RoundButton label={`Shorter: ${label}`} onClick={() => bump(-1)} disabled={!(start && !parsed) && (parsed ?? value ?? 0) <= min}>
          <Minus className="h-5 w-5" aria-hidden="true" />
        </RoundButton>
        <input
          ref={box}
          id={id}
          type="text"
          inputMode="text"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          enterKeyHint="done"
          value={text}
          aria-invalid={red || undefined}
          aria-describedby={`${id}-echo`}
          data-size-trouble={trouble ? label : undefined}
          onPointerDown={typeOver.onPointerDown}
          onClick={typeOver.onClick}
          onFocus={() => {
            setFocused(true);
            typeOver.onFocus();
          }}
          onBlur={() => {
            setFocused(false);
            if (trouble) setLeft(true);
            else if (parsed != null) setText(lengthFieldText(parsed, unit));
          }}
          onChange={(e) => commit(e.target.value)}
          onKeyDown={(e) => {
            typeOver.onKeyDown(e);
            // "Done" on the phone keyboard puts the keyboard away.
            if (e.key === "Enter") e.currentTarget.blur();
          }}
          placeholder={unit === "ft" ? "12 ft 6 in" : "36 in"}
          className={cn(FIELD, "min-w-0 flex-1 !px-1 text-center text-[1.05rem]", fieldEdge(red))}
        />
        <RoundButton label={`Longer: ${label}`} onClick={() => bump(1)} disabled={(parsed ?? value ?? 0) >= max}>
          <Plus className="h-5 w-5" aria-hidden="true" />
        </RoundButton>
      </div>
      {/* Never empty: taking its words away as focus leaves makes the sheet's focus guard pull focus back to the top. */}
      <p id={`${id}-echo`} aria-live="polite" className={cn("mt-1.5 min-h-[1.25rem] text-center font-display text-sm leading-5", red ? "text-[#E9AE93]" : "text-stone")}>
        {line || "\u00a0"}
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

/** Large text on a small screen: when the title and the buttons would leave no room between them, the whole sheet scrolls. */
function useTight(open: boolean): { ref: RefObject<HTMLDivElement>; tight: boolean } {
  const ref = useRef<HTMLDivElement>(null);
  const [tight, setTight] = useState(false);
  useIsoLayoutEffect(() => {
    if (!open) return;
    const measure = () => {
      const el = ref.current;
      if (!el) return;
      const h = (sel: string) => el.querySelector<HTMLElement>(sel)?.offsetHeight ?? 0;
      setTight(h(".plan-sheet-head") + h(".plan-sheet-foot") > window.innerHeight * 0.55);
    };
    measure();
    const t = window.setTimeout(measure, 300);
    window.addEventListener("resize", measure);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("resize", measure);
    };
  }, [open]);
  return { ref, tight };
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
  picture,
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
  /** Goes on a page of its own on phones held sideways and folding phones (see useSheetPages). */
  picture?: ReactNode;
  /** Extra classes for the scrolling body (e.g. scroll padding under a sticky drawing). */
  bodyClassName?: string;
  /** Where focus goes when the sheet closes (call preventDefault to take over). */
  onCloseAutoFocus?: (e: Event) => void;
}) {
  const mobile = useDrawer(open);
  const typing = useKeyboardUp();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const { ref: mainRef, tight } = useTight(open && mobile);
  // The phone's Back button closes the sheet before it leaves the step.
  useBackCloses(open, () => onOpenChange(false));
  const closeFocus = useReturnFocus(open, onCloseAutoFocus);
  if (mobile) {
    return (
      // autoFocus: focus moves into the sheet (to its title) and Tab stays inside.
      <Drawer open={open} onOpenChange={onOpenChange} shouldScaleBackground={false} autoFocus>
        <DrawerContent
          className="plan-sheet max-h-[92dvh] [&>div:first-child]:shrink-0 overflow-hidden border-white/10 bg-ink-2 text-ivory focus:outline-none"
          data-pages={picture ? "" : undefined}
          data-typing={typing ? "" : undefined}
          onCloseAutoFocus={closeFocus}
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            titleRef.current?.focus({ preventScroll: true });
          }}
        >
          {picture ? <div className="plan-sheet-picture">{picture}</div> : null}
          <div ref={mainRef} data-tight={tight || undefined} data-vaul-no-drag={tight || undefined} className="plan-sheet-main relative flex min-h-0 flex-1 flex-col">
            <DrawerClose
              aria-label="Close"
              className="plan-press plan-sheet-close absolute right-2 top-2 z-20 inline-flex h-11 w-11 items-center justify-center rounded-full text-ivory/70 hover:text-ivory"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </DrawerClose>
            <div className="plan-sheet-head px-5 pb-2 pr-14 pt-3">
              <DrawerTitle ref={titleRef} tabIndex={-1} className="plan-sheet-title font-lux text-[1.75rem] font-medium leading-tight text-ivory outline-none">
                {title}
              </DrawerTitle>
              {description ? (
                <DrawerDescription className="plan-sheet-desc mt-1 font-display text-sm text-stone">{description}</DrawerDescription>
              ) : (
                <DrawerDescription className="sr-only">{typeof title === "string" ? title : "Details"}</DrawerDescription>
              )}
            </div>
            <div className={cn("plan-sheet-body min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-4", bodyClassName)} data-vaul-no-drag>
              {children}
            </div>
            {footer && <div className="plan-sheet-foot border-t border-white/10 bg-ink-2 px-5 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))]">{footer}</div>}
          </div>
        </DrawerContent>
      </Drawer>
    );
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        onCloseAutoFocus={closeFocus}
        className={cn(
          DIALOG,
          "max-h-[88dvh] w-[calc(100%-3rem)]",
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

/** A bar taller than this part of the screen (large text) scrolls with the page instead of covering it. */
const BAR_MOST = 0.36;
/** The same with a note on top of it, which is there for a moment only. */
const BAR_MOST_NOTE = 0.5;

/**
 * Keeps the page clear of the bar: tells the page how tall it is, lets go of the bottom of the
 * screen when it would cover too much of it, and brings a focused control out from behind it
 * (or from under the header and the 3D, which stay at the top on phones).
 */
function useBarRoom(ref: RefObject<HTMLDivElement>): boolean {
  const [tall, setTall] = useState(false);
  useIsoLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const root = document.documentElement;
    const measure = () => {
      const h = el.offsetHeight;
      const note = (el.firstElementChild as HTMLElement | null)?.offsetHeight ?? 0;
      const t = h - note > window.innerHeight * BAR_MOST || h > window.innerHeight * (note ? BAR_MOST_NOTE : BAR_MOST);
      setTall(t);
      root.style.setProperty("--plan-bar", t ? "0px" : `${h}px`);
    };
    measure();
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    ro?.observe(el);
    window.addEventListener("resize", measure);
    // Only for the keyboard: moving the page under a finger that is pressing would lose the tap.
    let keys = false;
    const onKey = () => (keys = true);
    const onPointer = () => (keys = false);
    const onFocus = (e: FocusEvent) => {
      const t = e.target;
      if (!keys || !(t instanceof HTMLElement) || !t.closest(".plan-wrap") || el.contains(t)) return;
      requestAnimationFrame(() => {
        if (document.activeElement !== t) return;
        const r = t.getBoundingClientRect();
        const floor = (window.getComputedStyle(el).position === "sticky" ? Math.min(el.getBoundingClientRect().top, window.innerHeight) : window.innerHeight) - 12;
        let roof = 12;
        for (const x of document.querySelectorAll<HTMLElement>("header.fixed, .plan-wrap .plan-stick")) {
          const b = x.getBoundingClientRect();
          const over = b.left < r.right && b.right > r.left && !x.contains(t);
          if (over && /fixed|sticky/.test(window.getComputedStyle(x).position) && b.top < 120) roof = Math.max(roof, b.bottom + 12);
        }
        if (r.bottom > floor) window.scrollBy({ top: Math.min(r.bottom - floor, Math.max(0, r.top - roof)), behavior: "auto" });
        else if (r.top < roof && r.bottom > 0) window.scrollBy({ top: r.top - roof, behavior: "auto" });
      });
    };
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onPointer, true);
    document.addEventListener("focusin", onFocus);
    return () => {
      ro?.disconnect();
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onPointer, true);
      window.removeEventListener("resize", measure);
      document.removeEventListener("focusin", onFocus);
      root.style.removeProperty("--plan-bar");
    };
  }, [ref]);
  return tall;
}

/**
 * The bar at the bottom of a step with its one main action. Sticks to the
 * bottom of the screen while the step scrolls, full width, content lined up
 * with the step (narrow for most steps, wide for materials and design).
 */
export function ActionBar({
  children,
  className,
  wide,
  top,
  note,
}: {
  children: ReactNode;
  className?: string;
  wide?: boolean;
  /** Phones only: a line above the buttons. */
  top?: ReactNode;
  /** What just changed, with a way back (BarNote): right above the buttons, near the thumb. */
  note?: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const tall = useBarRoom(ref);
  const width = wide ? "max-w-[1152px]" : "max-w-3xl";
  return (
    <div
      ref={ref}
      data-tall={tall || undefined}
      className={cn(
        "plan-bar sticky bottom-0 z-30 mx-[calc(50%-50vw)] mt-8 border-t border-white/10 bg-ink px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] sm:px-6",
        className,
      )}
    >
      {/* Always here, so a screen reader hears the note when it comes. */}
      <div role="status" className={cn("mx-auto", width)}>
        {note}
      </div>
      {top && <div className="plan-bar-top mb-3 sm:hidden">{top}</div>}
      <div className={cn("plan-bar-in mx-auto flex items-center gap-3", width)}>{children}</div>
    </div>
  );
}

/** Something just changed, with plain buttons to take it back. Stays until the next thing is done. */
export function BarNote({ children, actions, bare }: { children: ReactNode; actions: Array<{ label: string; onClick: () => void }>; /** One plain line, where room is short. */ bare?: boolean }) {
  return (
    <div className={cn("flex flex-wrap items-center gap-x-4", bare ? "-mt-2 mb-1" : "mb-3 rounded-2xl border border-white/20 bg-ink-2 px-4 py-0.5")}>
      <p className={cn("min-w-0 flex-1 py-1 font-display text-[0.92rem] leading-snug text-ivory", bare ? "basis-[9rem]" : "basis-[13rem]")}>{children}</p>
      <div className="flex flex-wrap gap-x-4">
        {actions.map((a) => (
          <button key={a.label} type="button" onClick={a.onClick} className="plan-press plan-link min-w-[44px] justify-center font-display text-[0.92rem] text-ivory">
            {a.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Back in the action bar: an arrow alone on phones, so the main button always fits. */
export function BackButton({ onClick, to }: { onClick: () => void; /** "to your rooms" */ to?: string }) {
  return (
    <button type="button" onClick={onClick} aria-label={to ? `Back ${to}` : "Back"} className="plan-back lux-btn-ghost !min-h-[52px] shrink-0 !px-4">
      <ArrowLeft className="h-5 w-5" aria-hidden="true" />
      <span className="plan-long">Back</span>
    </button>
  );
}

/** A calm note with what to do about it. */
export function Note({ children, className, role }: { children: ReactNode; className?: string; role?: "status" | "alert" }) {
  return (
    <div role={role} className={cn("rounded-2xl border border-brass/40 bg-brass/[0.07] px-4 py-3 font-display text-[0.95rem] leading-relaxed text-ivory", className)}>
      {children}
    </div>
  );
}

export function Shimmer({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cn("plan-shimmer rounded-2xl", className)} />;
}
