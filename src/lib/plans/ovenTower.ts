// The wall oven cabinet of a kitchen that follows a plan (layout label OV...): drawers below, the
// oven at elbow height, doors above. 3D and drawings split it the same way.

interface Tall {
  kind: string;
  label?: string;
  height: number;
}

export const isOvenTower = (p: Tall) => p.kind === "tall" && /^OV/i.test(p.label || "");

/** A single wall oven is about this high, and its bottom about this far above the floor. */
const OVEN_H = 28.5;
const OVEN_FROM = 30;

/** The oven's opening, inches above the cabinet's bottom. */
export function ovenZone(height: number): { from: number; to: number } {
  const from = Math.max(12, Math.min(OVEN_FROM, height - OVEN_H - 12));
  return { from, to: Math.min(height - 1, from + OVEN_H) };
}
