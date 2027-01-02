// Price my plans (server only): things the owner should look at before sending a final price.

import { DRAWN_ISLAND, DRAWN_PENINSULA, drawnCheck, usesDrawn } from "../plans/drawn.ts";
import { layoutArea } from "../plans/layout.ts";
import type { ProjectSpec } from "../plans/types.ts";

export interface Flag {
  areaId: string;
  area: string;
  kind: "check" | "confidence" | "nkba" | "default-size";
  text: string;
}

const LOW_CONFIDENCE = 0.6;

export function quoteFlags(spec: ProjectSpec): Flag[] {
  const out: Flag[] = [];
  for (const a of spec.areas || []) {
    if (a.check) out.push({ areaId: a.id, area: a.name, kind: "check", text: a.check });
    if (typeof a.confidence === "number" && a.confidence < LOW_CONFIDENCE) {
      out.push({ areaId: a.id, area: a.name, kind: "confidence", text: `Plan read confidence ${Math.round(a.confidence * 100)}%` });
    }
    const hasSpec = Boolean(a.kitchen || a.vanity || a.closet || a.paneling || a.builtin || a.bar);
    if (!hasSpec) out.push({ areaId: a.id, area: a.name, kind: "default-size", text: "No sizes given, priced at the default size" });
    const k = a.kitchen;
    if (k && usesDrawn(k)) {
      const where = (w: number) => (w === DRAWN_ISLAND ? "island" : w === DRAWN_PENINSULA ? "peninsula" : `wall ${w + 1}`);
      for (const i of drawnCheck(k)) out.push({ areaId: a.id, area: a.name, kind: "check", text: `Plan, ${where(i.wall)}: ${i.text}` });
      if (k.island) out.push({ areaId: a.id, area: a.name, kind: "check", text: "The plan does not say how far the island stands from the cabinets. We put it where every walkway is comfortable: check its place" });
    }
    try {
      for (const c of layoutArea(a).checks || []) {
        if (!c.ok) out.push({ areaId: a.id, area: a.name, kind: "nkba", text: c.why ? `${c.text}: ${c.why}` : c.text });
      }
    } catch {
      out.push({ areaId: a.id, area: a.name, kind: "check", text: "The layout could not be built from these sizes" });
    }
  }
  return out;
}
