// A room's drawings on the whole screen, each drawn for the screen it is on, with words of
// 12 px or more from the start. Drag to look around, pinch or use + and - to zoom, double
// tap for a closer look. On a folding phone the drawing has a page of its own and the
// buttons are on the other one. Back, Esc or Done leaves it.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent, type WheelEvent as RWheelEvent } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Minus, Plus, X } from "lucide-react";
import { svgSize } from "@/lib/plans/drawings";
import { cn } from "@/lib/utils";
import { useBackCloses } from "./flowHistory";
import { useReturnFocus } from "./ui";

/** One drawing: its name ("From above") and how to draw it at a width (its text keeps its size). */
export interface DrawingItem {
  key: string;
  label: string;
  make: (width: number) => string;
}

/** The smallest words in a drawing, in its own units. */
const SMALLEST = 9;
/** And on the screen, in px. */
export const LEAST_WORDS = 12;
/** The drawing is enlarged at least this much. */
const LEAST_ZOOM = LEAST_WORDS / SMALLEST;
const AIR = 12;
const MAX = 5;

export interface Fitted {
  svg: string;
  w: number;
  h: number;
  /** The zoom it opens at: it fills the stage, and its words are LEAST_WORDS or more. */
  start: number;
  /** The zoom that shows all of it. */
  all: number;
}

/** Draw it for a stage: as wide as its words allow, then narrower when it would be too tall. */
export function fitDrawing(make: DrawingItem["make"], stage: { w: number; h: number }): Fitted {
  const w = Math.max(160, stage.w - AIR * 2);
  const h = Math.max(120, stage.h - AIR * 2);
  let width = Math.round(Math.min(1100, Math.max(260, w / LEAST_ZOOM)));
  let svg = make(width);
  let size = svgSize(svg);
  for (let i = 0; i < 3 && size.h * LEAST_ZOOM > h && width > 300; i++) {
    width = Math.max(300, Math.floor((width * h) / (size.h * LEAST_ZOOM)));
    svg = make(width);
    size = svgSize(svg);
  }
  const all = Math.min(w / size.w, h / size.h);
  return { svg, ...size, all: Math.min(all, LEAST_ZOOM * 2), start: Math.min(LEAST_ZOOM * 2, Math.max(all, LEAST_ZOOM)) };
}

interface View {
  s: number;
  x: number;
  y: number;
}

export function DrawingViewer({
  open,
  onClose,
  room,
  items,
  start,
  picture,
}: {
  open: boolean;
  onClose: () => void;
  /** "Kitchen" */
  room: string;
  items: DrawingItem[];
  /** The key of the drawing that was tapped. */
  start: string | null;
  /** Show the drawing as a picture (private pages: nothing in it can run as markup). */
  picture?: boolean;
}) {
  useBackCloses(open, onClose);
  // Esc, Done or Back: focus goes back to the drawing that opened it.
  const closeFocus = useReturnFocus(open);
  return (
    <DialogPrimitive.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/90" />
        <DialogPrimitive.Content className="plan-viewer fixed inset-0 z-50 flex flex-col bg-[#0f0e0d] text-ivory outline-none" aria-describedby={undefined} onCloseAutoFocus={closeFocus}>
          <Viewer room={room} items={items} start={start} picture={picture} />
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function Viewer({ room, items, start, picture }: { room: string; items: DrawingItem[]; start: string | null; picture?: boolean }) {
  const stage = useRef<HTMLDivElement>(null);
  const [key, setKey] = useState(start ?? items[0]?.key);
  const item = items.find((i) => i.key === key) ?? items[0];
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);

  // Follows the screen: a fold or a turn draws it again for the new page.
  useLayoutEffect(() => {
    const el = stage.current;
    if (!el) return;
    const read = () => setBox((b) => (b && b.w === el.clientWidth && b.h === el.clientHeight ? b : { w: el.clientWidth, h: el.clientHeight }));
    read();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const fit = useMemo(() => {
    if (!box || !item) return null;
    try {
      return fitDrawing(item.make, box);
    } catch {
      return null;
    }
  }, [box, item]);

  const [view, setView] = useState<View>({ s: 1, x: 0, y: 0 });
  useLayoutEffect(() => {
    if (fit) setView({ s: fit.start, x: 0, y: 0 });
  }, [fit]);

  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ d: number; s: number; cx: number; cy: number; x: number; y: number } | null>(null);
  const pan = useRef<{ x: number; y: number; vx: number; vy: number } | null>(null);
  const lastTap = useRef(0);

  const min = fit ? Math.min(fit.all, fit.start) : 1;
  const max = fit ? fit.start * MAX : MAX;

  /** Never further than the drawing's own edge. */
  const clamp = (v: View): View => {
    if (!box || !fit) return v;
    const mx = Math.max(0, (fit.w * v.s + AIR * 2 - box.w) / 2);
    const my = Math.max(0, (fit.h * v.s + AIR * 2 - box.h) / 2);
    return { s: v.s, x: Math.min(mx, Math.max(-mx, v.x)), y: Math.min(my, Math.max(-my, v.y)) };
  };
  /** Zoom to scale s keeping the point (px, py) (relative to the stage center) still. */
  const zoomAt = (s: number, px = 0, py = 0, from: View = view): View => {
    const next = Math.min(max, Math.max(min, s));
    const k = next / from.s;
    return clamp({ s: next, x: px - (px - from.x) * k, y: py - (py - from.y) * k });
  };
  const local = (e: { clientX: number; clientY: number }) => {
    const r = stage.current!.getBoundingClientRect();
    return { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top - r.height / 2 };
  };

  const onDown = (e: RPointerEvent) => {
    stage.current?.setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      const mid = local({ clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 });
      pinch.current = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, s: view.s, cx: mid.x, cy: mid.y, x: view.x, y: view.y };
      pan.current = null;
    } else if (pointers.current.size === 1) {
      pan.current = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y };
      const now = Date.now();
      if (now - lastTap.current < 300 && fit) {
        const p = local(e);
        setView((v) => (v.s > fit.start * 1.2 ? { s: fit.start, x: 0, y: 0 } : zoomAt(fit.start * 2, p.x, p.y, v)));
        lastTap.current = 0;
      } else lastTap.current = now;
    }
  };
  const onMove = (e: RPointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch.current && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      const p = pinch.current;
      setView(zoomAt((p.s * (Math.hypot(a.x - b.x, a.y - b.y) || 1)) / p.d, p.cx, p.cy, { s: p.s, x: p.x, y: p.y }));
    } else if (pan.current) {
      const p = pan.current;
      setView((v) => clamp({ s: v.s, x: p.vx + (e.clientX - p.x), y: p.vy + (e.clientY - p.y) }));
    }
  };
  const onUp = (e: RPointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    if (pointers.current.size === 1) {
      const [p] = [...pointers.current.values()];
      pan.current = { x: p.x, y: p.y, vx: view.x, vy: view.y };
    } else if (!pointers.current.size) pan.current = null;
  };
  const onWheel = (e: RWheelEvent) => {
    const p = local(e);
    setView((v) => zoomAt(v.s * (e.deltaY < 0 ? 1.15 : 1 / 1.15), p.x, p.y, v));
  };

  // Keyboard: the arrows look around too.
  const moved = useRef(setView);
  moved.current = setView;
  useEffect(() => {
    const el = stage.current;
    const onKey = (e: KeyboardEvent) => {
      const d = { ArrowLeft: [60, 0], ArrowRight: [-60, 0], ArrowUp: [0, 60], ArrowDown: [0, -60] }[e.key];
      if (!d) return;
      e.preventDefault();
      moved.current((v) => clampRef.current({ s: v.s, x: v.x + d[0], y: v.y + d[1] }));
    };
    el?.addEventListener("keydown", onKey);
    return () => el?.removeEventListener("keydown", onKey);
  }, []);
  const clampRef = useRef(clamp);
  clampRef.current = clamp;

  const big = Boolean(fit && box && (fit.w * view.s + AIR * 2 > box.w + 1 || fit.h * view.s + AIR * 2 > box.h + 1));
  const alt = `${room}, ${item?.label.charAt(0).toLowerCase()}${item?.label.slice(1)}: drawing with sizes`;
  const size = fit ? { width: fit.w * view.s, height: fit.h * view.s, transform: `translate(calc(-50% + ${view.x}px), calc(-50% + ${view.y}px))` } : undefined;
  return (
    <>
      <div className="plan-viewer-head flex items-center gap-2 px-4 pb-2 pt-[calc(0.5rem+env(safe-area-inset-top,0px))] sm:px-5">
        <DialogPrimitive.Title className="min-w-0 flex-1 font-lux text-[1.35rem] leading-tight text-ivory sm:text-[1.6rem]">{room}</DialogPrimitive.Title>
        <DialogPrimitive.Close aria-label="Close" className="plan-press -mr-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ivory/70 hover:text-ivory">
          <X className="h-5 w-5" aria-hidden="true" />
        </DialogPrimitive.Close>
      </div>
      <div
        ref={stage}
        tabIndex={0}
        role="group"
        aria-label="The drawing. Use the arrow keys to look around."
        className={cn("plan-viewer-stage relative min-h-0 flex-1 touch-none select-none overflow-hidden bg-[#141311]", big && "cursor-grab active:cursor-grabbing")}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onWheel={onWheel}
      >
        {fit &&
          (picture ? (
            <img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(fit.svg)}`} alt={alt} draggable={false} className="pointer-events-none absolute left-1/2 top-1/2 max-w-none" style={size} />
          ) : (
            // Built by our own drawing code from numbers only.
            <div role="img" aria-label={alt} className="plan-svg absolute left-1/2 top-1/2" style={size} dangerouslySetInnerHTML={{ __html: fit.svg }} />
          ))}
      </div>
      <div className="plan-viewer-foot flex flex-col gap-3 px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] sm:px-5">
        {items.length > 1 && (
          <div role="group" aria-label="Drawings" className="plan-viewer-list flex flex-wrap gap-2">
            {items.map((d) => (
              <button
                key={d.key}
                type="button"
                aria-pressed={d.key === item.key}
                onClick={() => setKey(d.key)}
                className={cn(
                  "plan-press min-h-[44px] rounded-full border px-4 font-display text-[0.92rem]",
                  d.key === item.key ? "border-ivory bg-ivory text-ink" : "border-white/25 text-ivory/90",
                )}
              >
                {d.label}
              </button>
            ))}
          </div>
        )}
        <p className="plan-viewer-hint hidden font-display text-[0.95rem] text-ivory/75">{big ? "Drag the drawing to look around." : "Use + to see it closer."}</p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label="Zoom out"
            disabled={view.s <= min + 0.001}
            onClick={() => setView((v) => zoomAt(v.s / 1.5, 0, 0, v))}
            className="plan-press inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-white/25 disabled:opacity-30"
          >
            <Minus className="h-5 w-5" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="Zoom in"
            disabled={view.s >= max - 0.001}
            onClick={() => setView((v) => zoomAt(v.s * 1.5, 0, 0, v))}
            className="plan-press inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-white/25 disabled:opacity-30"
          >
            <Plus className="h-5 w-5" aria-hidden="true" />
          </button>
          <DialogPrimitive.Close className="lux-btn ml-auto !min-h-[52px] min-w-[120px]">Done</DialogPrimitive.Close>
        </div>
      </div>
    </>
  );
}

export default DrawingViewer;
