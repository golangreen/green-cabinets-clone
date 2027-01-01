// The room from above, nothing but its outline and the lengths the person
// typed: big words, easy to read on a phone while the sizes change.
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Area, AreaLayout, PieceKind, Run } from "@plans/types.ts";
import { formatLength } from "@/lib/plans/units";
import { cn } from "@/lib/utils";

/** Room for a length written beside a cabinet run, in px. */
const PAD = { x: 64, y: 26 };

interface Shape {
  id: string;
  /** Corners in inches. */
  points: Array<[number, number]>;
  label: string;
  /** Middle of the side the length is written on, and the way out from it. */
  at: [number, number];
  out: [number, number];
  island: boolean;
  /** A kitchen matched to its plan: every piece on the floor, with the sink, the stove and the fridge marked. */
  pieces: Array<{ id: string; points: Array<[number, number]>; mark?: "sink" | "range" | "fridge"; inner: Array<[number, number]> }>;
}

const MARKS: Partial<Record<PieceKind, "sink" | "range" | "fridge">> = { "sink-base": "sink", range: "range", fridge: "fridge" };

/** The length the person typed for a run (walls are measured to the corner), not what is left after it. */
function typedLength(area: Area, run: Run, i: number): number {
  const walls = area.kitchen?.walls ?? area.closet?.walls;
  return (!run.island && walls?.[i]) || run.length;
}

function shapesOf(area: Area, layout: AreaLayout): Shape[] {
  return layout.runs.map((run, i) => {
    const a = (run.angle * Math.PI) / 180;
    const along: [number, number] = [Math.round(Math.cos(a) * 1000) / 1000, Math.round(Math.sin(a) * 1000) / 1000];
    // Cabinets stand on the run's right-hand side, in the room.
    const into: [number, number] = [-along[1], along[0]];
    const depth = Math.max(...run.pieces.map((p) => p.depth), run.counter?.depth ?? 0, 4);
    const [x, y] = run.origin;
    const p = (l: number, d: number): [number, number] => [x + along[0] * l + into[0] * d, y + along[1] * l + into[1] * d];
    const island = Boolean(run.island);
    return {
      id: run.id,
      points: [p(0, 0), p(run.length, 0), p(run.length, depth), p(0, depth)],
      label: formatLength(typedLength(area, run, i)),
      at: island ? p(run.length / 2, depth / 2) : p(run.length / 2, 0),
      out: island ? [0, 0] : [-into[0], -into[1]],
      island,
      pieces: !area.kitchen?.drawn
        ? []
        : run.pieces
            .filter((q) => !q.elevation && q.kind !== "filler" && q.kind !== "end-panel")
            .map((q) => {
              const [l, r, d, m] = [q.x, q.x + q.width, Math.min(q.depth, depth), Math.min(6, q.width / 5)];
              return { id: q.id, mark: MARKS[q.kind], points: [p(l, 0), p(r, 0), p(r, d), p(l, d)], inner: [p(l + m, m), p(r - m, m), p(r - m, d - m), p(l + m, d - m)] };
            }),
    };
  });
}

export function RoomOutline({ area, layout, className }: { area: Area; layout: AreaLayout | null; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 320, h: 130 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => el.clientWidth && setBox({ w: el.clientWidth, h: el.clientHeight });
    read();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // Bigger words where the outline has a page of its own.
  const big = box.h > 240;
  const FONT = big ? 17 : 14;
  const pad = big ? { x: 84, y: 52 } : PAD;
  const shapes = useMemo(() => (layout ? shapesOf(area, layout) : []), [area, layout]);
  const pts = shapes.flatMap((s) => s.points);
  const min = [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1]))];
  const max = [Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))];
  const w = Math.max(1, max[0] - min[0]);
  const h = Math.max(1, max[1] - min[1]);
  const scale = Math.min((box.w - pad.x * 2) / w, (box.h - pad.y * 2) / h);
  const ox = (box.w - w * scale) / 2;
  const oy = (box.h - h * scale) / 2;
  const at = ([x, y]: [number, number]): [number, number] => [ox + (x - min[0]) * scale, oy + (y - min[1]) * scale];
  return (
    <div ref={ref} className={cn("w-full", className)}>
      {shapes.length > 0 && scale > 0 && (
        <svg
          width={box.w}
          height={box.h}
          viewBox={`0 0 ${box.w} ${box.h}`}
          role="img"
          aria-label={`${area.name || "Room"} from above: ${shapes.map((s) => s.label).join(", ")}`}
          className="block"
        >
          {shapes.map((s) => (
            <polygon
              key={s.id}
              points={s.points
                .map((p) =>
                  at(p)
                    .map((v) => v.toFixed(1))
                    .join(","),
                )
                .join(" ")}
              fill="rgba(242,236,226,0.1)"
              stroke="#C6A15B"
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
          ))}
          {shapes.flatMap((s) =>
            s.pieces.map((q) => {
              const line = (pts: Array<[number, number]>) => pts.map((p) => at(p).map((v) => v.toFixed(1)).join(",")).join(" ");
              const [a, b, c, d] = q.inner.map(at);
              return (
                <g key={q.id} fill="none" stroke="#F2ECE2" strokeOpacity="0.55" strokeWidth="1" strokeLinejoin="round">
                  <polygon points={line(q.points)} strokeOpacity="0.28" />
                  {q.mark === "sink" && <polygon points={line(q.inner)} strokeWidth="1.4" strokeOpacity="0.8" />}
                  {q.mark === "fridge" && <path d={`M${a} L${c} M${b} L${d}`} />}
                  {q.mark === "range" && q.inner.map((p, i) => <circle key={i} cx={(at(p)[0] * 3 + (a[0] + c[0]) / 2) / 4} cy={(at(p)[1] * 3 + (a[1] + c[1]) / 2) / 4} r={Math.max(1.6, scale * 3)} strokeOpacity="0.8" />)}
                </g>
              );
            }),
          )}
          {shapes.map((s) => {
            const [x, y] = at(s.at);
            const [dx, dy] = s.out;
            return (
              <text
                key={s.id}
                x={x + dx * 10}
                y={y + dy * 9 + (dy < 0 ? 0 : dy > 0 ? FONT * 0.8 : FONT * 0.35)}
                textAnchor={dx < 0 ? "end" : dx > 0 ? "start" : "middle"}
                fontSize={FONT}
                fontFamily="Outfit, sans-serif"
                fill="#F2ECE2"
              >
                {s.label}
              </text>
            );
          })}
        </svg>
      )}
    </div>
  );
}

export default RoomOutline;
