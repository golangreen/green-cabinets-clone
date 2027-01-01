// A full list (finishes, countertops) beside the 3D, not over it: every pick shows in the
// room at once and the list stays open until "Done". On a folding phone it takes the right
// page (or the lower page), on a computer the right column, on a tall phone the space under
// the 3D. Only on a small phone it takes the whole screen.
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { useBackCloses } from "./flowHistory";

/** Less room than this under the 3D and the list takes the whole screen. */
const LEAST = 340;
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), [tabindex="0"]';
/** What stays in use next to the list: the 3D and its buttons. */
const picture = () => document.querySelector<HTMLElement>(".plan-wrap .plan-stick");

export function LiveList({
  open,
  onClose,
  title,
  description,
  children,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description: string;
  children: ReactNode;
  /** Beside "Done": the price. */
  footer?: ReactNode;
}) {
  if (!open || typeof document === "undefined") return null;
  return createPortal(
    <Panel onClose={onClose} title={title} description={description} footer={footer}>
      {children}
    </Panel>,
    document.body,
  );
}

function Panel({ onClose, title, description, children, footer }: Omit<Parameters<typeof LiveList>[0], "open">) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [top, setTop] = useState<number | null>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useBackCloses(true, onClose);

  // The page behind holds still, so the 3D stays where it is.
  useLayoutEffect(() => {
    const root = document.documentElement;
    const gap = window.innerWidth - root.clientWidth;
    const before = { overflow: root.style.overflow, pad: document.body.style.paddingRight };
    const measure = () => {
      const under = Math.round(picture()?.getBoundingClientRect().bottom ?? 0);
      setTop(under > 0 && window.innerHeight - under >= LEAST ? under : null);
    };
    measure();
    root.style.overflow = "hidden";
    if (gap > 0) document.body.style.paddingRight = `${gap}px`;
    // After a fold the page lays itself out first.
    let t = 0;
    const again = () => {
      measure();
      window.clearTimeout(t);
      t = window.setTimeout(measure, 300);
    };
    window.addEventListener("resize", again);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("resize", again);
      root.style.overflow = before.overflow;
      document.body.style.paddingRight = before.pad;
    };
  }, []);

  // Focus starts on the title, Tab goes around the list and the 3D buttons, and closing gives it back.
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    heading.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) {
        e.preventDefault();
        close.current();
      }
      if (e.key !== "Tab" || !box.current) return;
      const all = [box.current, picture()].flatMap((el) => (el ? [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.tabIndex >= 0 && x.getClientRects().length > 0) : []));
      if (!all.length) return;
      const at = all.indexOf(document.activeElement as HTMLElement);
      const next = at < 0 ? (e.shiftKey ? all.length - 1 : 0) : (at + (e.shiftKey ? -1 : 1) + all.length) % all.length;
      e.preventDefault();
      all[next].focus();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);

  return (
    <div
      ref={box}
      role="dialog"
      aria-modal="false"
      aria-labelledby={`${id}-t`}
      aria-describedby={`${id}-d`}
      className="plan-live"
      style={top != null ? ({ "--live-top": `${top}px` } as React.CSSProperties) : undefined}
      data-full={top == null ? "" : undefined}
    >
      <div className="plan-live-head relative px-5 pb-2 pr-14 pt-3">
        <h2 id={`${id}-t`} ref={heading} tabIndex={-1} className="font-lux text-[1.6rem] font-medium leading-tight text-ivory outline-none focus-visible:!outline-none">
          {title}
        </h2>
        <p id={`${id}-d`} className="plan-live-desc mt-0.5 font-display text-sm text-stone">
          {description}
        </p>
        <button type="button" aria-label="Close" onClick={onClose} className="plan-press absolute right-2 top-1.5 inline-flex h-11 w-11 items-center justify-center rounded-full text-ivory/70 hover:text-ivory">
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>
      <div className="plan-live-body px-5 pb-5 pt-1">{children}</div>
      <div className="plan-live-foot border-t border-white/10 px-5 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] pt-3">
        {footer}
        <button type="button" onClick={onClose} className="plan-live-done lux-btn !min-h-[52px] !px-8">
          Done
        </button>
      </div>
    </div>
  );
}

export default LiveList;
