// Price my plans drawings: lengths in words and in shop notation.
// All inputs are inches. No em dashes anywhere.

const FRACTIONS: Record<number, string> = { 1: "1/8", 2: "1/4", 3: "3/8", 4: "1/2", 5: "5/8", 6: "3/4", 7: "7/8" };

/** Whole inches plus a reduced fraction to the nearest 1/8 in: 34.5 -> "34 1/2", 0.25 -> "1/4", 0 -> "0". */
function inchText(eighths: number): string {
  const whole = Math.floor(eighths / 8);
  const frac = eighths % 8;
  if (!frac) return String(whole);
  return whole ? `${whole} ${FRACTIONS[frac]}` : FRACTIONS[frac];
}

function eighthsOf(inches: number): number {
  return Math.round(Math.abs(Number.isFinite(inches) ? inches : 0) * 8);
}

/** Feet and inches to the nearest 1/8 in: 126 -> `10' 6"`, 86.75 -> `7' 2 3/4"`, 72.5 -> `6' 0 1/2"`, 9 -> `9"`. */
export function formatFtIn(inches: number): string {
  const e = eighthsOf(inches);
  const sign = inches < 0 && e > 0 ? "-" : "";
  const ft = Math.floor(e / 96);
  const rest = e - ft * 96;
  if (!ft) return `${sign}${inchText(rest)}"`;
  return `${sign}${ft}' ${rest > 0 && rest < 8 ? "0 " : ""}${inchText(rest)}"`;
}

/** Inches only, nearest 1/8 in: 34.5 -> `34 1/2"`, 90 -> `90"`. */
export function formatIn(inches: number): string {
  const e = eighthsOf(inches);
  const sign = inches < 0 && e > 0 ? "-" : "";
  return `${sign}${inchText(e)}"`;
}

/** Cabinet-size notation: inches under 5 ft (`24"`, `15 3/4"`), feet and inches above (`7' 2"`). */
export function formatSize(inches: number): string {
  return Math.abs(inches) < 60 ? formatIn(inches) : formatFtIn(inches);
}

/** Customer words, nearest half foot: 168 -> "14 ft", 30 -> "2 1/2 ft". Under a foot: "9 in". */
export function plainLength(inches: number): string {
  const v = Math.abs(Number.isFinite(inches) ? inches : 0);
  if (v < 12) return `${Math.round(v)} in`;
  const halves = Math.round(v / 6);
  const ft = Math.floor(halves / 2);
  return `${ft}${halves % 2 ? " 1/2" : ""} ft`;
}
