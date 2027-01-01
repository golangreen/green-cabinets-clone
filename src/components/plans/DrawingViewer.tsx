// A drawing on the whole screen: pinch or use + and - to zoom, drag to look
// around, double tap to zoom in and out. Back or Close leaves it.
import { useEffect, useRef, useState, type PointerEvent as RPointerEvent, type WheelEvent as RWheelEvent } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Minus, Plus, X } from "lucide-react";
import { useBackCloses } from "./flowHistory";
import { useReturnFocus } from "./ui";

const MIN = 1;
const MAX = 5;

interface View {
  s: number;
  x: number;
  y: number;
}

export function DrawingViewer({
  open,
  onClose,
  title,
  svg,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  /** Built for the screen's width (text at its own size); zoom makes it bigger. */
  svg: string;
}) {
  useBackCloses(open, onClose);
  // Esc, Close or Back: focus goes back to the drawing that opened it.
  const closeFocus = useReturnFocus(open);
  const stage = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>({ s: 1, x: 0, y: 0 });
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ d: number; s: number; cx: number; cy: number; x: number; y: number } | null>(null);
  const pan = useRef<{ x: number; y: number; vx: number; vy: number } | null>(null);
  const lastTap = useRef(0);

  useEffect(() => {
    if (open) setView({ s: 1, x: 0, y: 0 });
  }, [open, svg]);

  /** Zoom to scale s keeping the point (px, py) (relative to the stage center) still. */
  const zoomAt = (s: number, px = 0, py = 0, from: View = view): View => {
    const next = Math.min(MAX, Math.max(MIN, s));
    const k = next / from.s;
    const x = px - (px - from.x) * k;
    const y = py - (py - from.y) * k;
    return clamp({ s: next, x, y });
  };

  const clamp = (v: View): View => {
    const el = stage.current;
    if (!el || v.s <= 1) return { s: Math.max(1, v.s), x: 0, y: 0 };
    const w = el.clientWidth;
    const h = el.clientHeight;
    const mx = ((v.s - 1) * w) / 2;
    const my = ((v.s - 1) * h) / 2;
    return { s: v.s, x: Math.min(mx, Math.max(-mx, v.x)), y: Math.min(my, Math.max(-my, v.y)) };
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
      if (now - lastTap.current < 300) {
        const p = local(e);
        setView((v) => (v.s > 1.2 ? { s: 1, x: 0, y: 0 } : zoomAt(2.5, p.x, p.y, v)));
        lastTap.current = 0;
      } else lastTap.current = now;
    }
  };

  const onMove = (e: RPointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch.current && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      const p = pinch.current;
      setView(zoomAt((p.s * d) / p.d, p.cx, p.cy, { s: p.s, x: p.x, y: p.y }));
    } else if (pan.current && view.s > 1) {
      const p = pan.current;
      setView(clamp({ s: view.s, x: p.vx + (e.clientX - p.x), y: p.vy + (e.clientY - p.y) }));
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

  const pct = Math.round(view.s * 100);
  return (
    <DialogPrimitive.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/90" />
        <DialogPrimitive.Content className="plan-viewer fixed inset-0 z-50 flex flex-col bg-[#0f0e0d] text-ivory outline-none" aria-describedby={undefined} onCloseAutoFocus={closeFocus}>
          <div className="plan-viewer-head flex items-center gap-2 border-b border-white/10 px-3 pb-2 pt-[calc(0.5rem+env(safe-area-inset-top,0px))] sm:px-5">
            <DialogPrimitive.Title className="min-w-0 flex-1 truncate font-lux text-[1.35rem] text-ivory sm:text-[1.6rem]">{title}</DialogPrimitive.Title>
            <DialogPrimitive.Close
              aria-label="Close"
              className="plan-press inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-white/20 text-ivory hover:border-white/50"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </DialogPrimitive.Close>
          </div>
          <div
            ref={stage}
            className="plan-viewer-stage relative min-h-0 flex-1 touch-none select-none overflow-hidden"
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
            onWheel={onWheel}
          >
            <div className="absolute inset-0 flex items-center justify-center p-3 sm:p-6">
              <div
                role="img"
                aria-label={`${title} drawing with sizes`}
                className="plan-svg plan-viewer-svg max-h-full w-full max-w-[1100px] origin-center"
                style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.s})` }}
                // Built by our own drawing code from numbers only.
                dangerouslySetInnerHTML={{ __html: svg }}
              />
            </div>
          </div>
          <div className="plan-viewer-foot flex items-center justify-center gap-3 border-t border-white/10 px-4 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom,0px))]">
            <button
              type="button"
              aria-label="Zoom out"
              disabled={view.s <= MIN}
              onClick={() => setView((v) => zoomAt(v.s / 1.5, 0, 0, v))}
              className="plan-press inline-flex h-11 w-11 items-center justify-center rounded-full border border-white/20 disabled:opacity-30"
            >
              <Minus className="h-5 w-5" aria-hidden="true" />
            </button>
            <output aria-live="polite" className="min-w-[4.5rem] text-center font-display text-[0.95rem] text-ivory/80">
              {pct}%
            </output>
            <button
              type="button"
              aria-label="Zoom in"
              disabled={view.s >= MAX}
              onClick={() => setView((v) => zoomAt(v.s * 1.5, 0, 0, v))}
              className="plan-press inline-flex h-11 w-11 items-center justify-center rounded-full border border-white/20 disabled:opacity-30"
            >
              <Plus className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
          <p className="sr-only">Pinch or use the zoom buttons to see the sizes up close.</p>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

export default DrawingViewer;
