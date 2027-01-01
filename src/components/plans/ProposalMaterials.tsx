// Price my plans: the picked materials of one area, with supplier swatches.
import { useState } from "react";
import type { MaterialRow } from "./ProposalFormat";
import { swatchUrl } from "@/lib/plans/finishLookup";

/** A small drawn door: flat, slim frame or classic frame. */
function DoorGlyph({ style }: { style: NonNullable<MaterialRow["door"]> }) {
  const inset = style === "shaker" ? 7 : style === "slim-shaker" ? 4 : 0;
  return (
    <span aria-hidden="true" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border border-border bg-foreground/[0.04]">
      <svg viewBox="0 0 28 40" className="h-8 w-auto text-foreground/80" fill="none" stroke="currentColor" strokeWidth="1.4">
        <rect x="1" y="1" width="26" height="38" rx="1" />
        {inset > 0 && <rect x={1 + inset} y={1 + inset} width={26 - inset * 2} height={38 - inset * 2} rx="0.5" />}
        <line x1="22" y1="17" x2="22" y2="23" strokeWidth="1.8" strokeLinecap="round" className="text-primary" stroke="currentColor" />
      </svg>
    </span>
  );
}

function Swatch({ row }: { row: MaterialRow }) {
  const [missing, setMissing] = useState(0);
  if (row.door) return <DoorGlyph style={row.door} />;
  const src = [row.look, swatchUrl(row.image, 240)].filter(Boolean)[missing];
  if (src) {
    return (
      <img
        src={src}
        alt=""
        className="h-12 w-12 shrink-0 rounded-lg border border-border bg-foreground/[0.06] object-cover"
        loading="lazy"
        decoding="async"
        onError={() => setMissing((n) => n + 1)}
      />
    );
  }
  if (row.hex) {
    return <span aria-hidden="true" className="h-12 w-12 shrink-0 rounded-lg border border-border" style={{ background: row.hex }} />;
  }
  return (
    <span aria-hidden="true" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border border-border bg-foreground/[0.04] font-lux text-lg text-muted-foreground">
      {row.label.charAt(0)}
    </span>
  );
}

export function MaterialsList({ rows, columns = 1, printColumns }: { rows: MaterialRow[]; columns?: 1 | 2; printColumns?: 1 | 2 }) {
  const print = (printColumns ?? columns) === 2 ? "print:grid-cols-2" : "print:grid-cols-1";
  return (
    <ul className={`grid gap-x-6 gap-y-4 ${columns === 2 ? "sm:grid-cols-2" : ""} ${print}`}>
      {rows.map((r) => (
        <li key={r.role} className="pp-avoid flex items-center gap-4">
          <Swatch row={r} />
          <div className="min-w-0">
            <p className="font-display text-[0.7rem] uppercase tracking-[0.18em] text-muted-foreground">{r.label}</p>
            <p className="mt-0.5 font-display text-[0.98rem] leading-snug text-foreground">{r.name}</p>
            {r.detail && <p className="font-display text-[0.82rem] leading-snug text-muted-foreground">{r.detail}</p>}
          </div>
        </li>
      ))}
    </ul>
  );
}
