// A small front view of a vanity in the chosen wood: the same sizes the 3D and the shop use.
import { useId } from "react";
import { finishOf, tileOf } from "@/lib/vanity/catalog";
import { layoutVanity } from "@/lib/vanity/layout";
import type { VanityDesign } from "@/lib/vanity/types";

const METAL = { brass: "#B08A52", black: "#26231F", nickel: "#B5B0A8", chrome: "#D3D6D8" } as const;

/** span: inches the picture is wide, so cards next to each other keep one scale. */
export function StylePicture({ design, span, className }: { design: VanityDesign; span: number; className?: string }) {
  const id = useId();
  const L = layoutVanity(design);
  const f = finishOf(design.finish);
  const tile = f && tileOf(f);
  const top = L.counterTop + (design.sink === "vessel" ? 16 : 10);
  const bottom = Math.min(L.y0 - 3, L.y0 - 1);
  const H = top - bottom;
  const y = (v: number) => top - v;
  const fill = tile ? `url(#${id})` : (f?.hex ?? "#C9B79C");
  const metal = METAL[design.metal];
  const up = design.grain === "up";
  return (
    <svg viewBox={`${-span / 2} 0 ${span} ${H}`} className={className} aria-hidden="true" preserveAspectRatio="xMidYMid meet">
      {tile && (
        <defs>
          <pattern id={id} patternUnits="userSpaceOnUse" width="24" height="24" patternTransform={up ? undefined : "rotate(90)"}>
            <image href={tile} width="24.1" height="24.1" preserveAspectRatio="xMidYMid slice" />
          </pattern>
        </defs>
      )}
      <rect x={-L.W / 2} y={y(L.y1)} width={L.W} height={L.y1 - L.y0} fill="#241C15" />
      {[-L.W / 2, L.W / 2 - L.t].map((x) => (
        <rect key={x} x={x} y={y(L.y1)} width={L.t} height={L.y1 - L.y0} fill={fill} />
      ))}
      <rect x={-L.W / 2} y={y(L.y0 + L.t)} width={L.W} height={L.t} fill={fill} />
      {L.bays.map((b) => (
        <g key={b.x0}>
          <rect x={b.x0} y={y(b.y1)} width={b.x1 - b.x0} height={b.y1 - b.y0} fill={fill} />
          <rect x={b.x0} y={y(b.y1)} width={b.x1 - b.x0} height={b.y1 - b.y0} fill="rgba(20,14,8,.5)" />
          {b.shelves.map((s) => (
            <rect key={s} x={b.x0} y={y(s + 0.4)} width={b.x1 - b.x0} height={0.8} fill={fill} />
          ))}
        </g>
      ))}
      {L.fronts.map((p, i) => (
        <rect key={i} x={p.x0} y={y(p.y1)} width={p.x1 - p.x0} height={p.y1 - p.y0} fill={fill} />
      ))}
      {L.toeKick > 0 && <rect x={-L.W / 2 + 0.5} y={y(L.y0)} width={L.W - 1} height={L.toeKick} fill="#1a1512" />}
      <rect x={-L.W / 2 - L.overLeft} y={y(L.counterTop)} width={L.W + L.overLeft + L.overRight} height={L.counterT} fill="#F1EFEA" />
      {L.sinks.map((s) => (
        <g key={s.x}>
          {design.sink === "vessel" && <path d={`M${s.x - 7.5} ${y(L.counterTop + 5)} h15 q-1 5 -5 5 h-5 q-4 0 -5 -5z`} fill="#F7F5F1" />}
          <rect x={s.x - 0.6} y={y(L.counterTop + (design.sink === "vessel" ? 12 : 6))} width={1.2} height={design.sink === "vessel" ? 12 : 6} fill={metal} rx={0.3} />
          <rect x={s.x - 0.6} y={y(L.counterTop + (design.sink === "vessel" ? 12 : 6))} width={2.6} height={1} fill={metal} rx={0.3} />
        </g>
      ))}
    </svg>
  );
}
