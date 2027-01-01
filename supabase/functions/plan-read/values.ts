// Price my plans: reading single values out of a model answer that may hold anything. Pure TypeScript.

export type Raw = Record<string, unknown>;

export function obj(v: unknown): Raw | undefined {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Raw) : undefined;
}

/** A finite number from a number or a numeric string ("36", "36.5"). */
export function num(v: unknown): number | undefined {
  if (typeof v === "number") return Number.isFinite(v) ? v : undefined;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v.trim());
    if (Number.isFinite(n)) return n;
    const inches = parseFeetInches(v);
    if (inches !== undefined) return inches;
  }
  return undefined;
}

/** Parses 4'-10", 2'-1 1/2", 10' 6", 139", 3' and 36 1/2 into inches. */
export function parseFeetInches(s: string): number | undefined {
  const t = s.trim().replace(/[’′]/g, "'").replace(/[”″]/g, '"').replace(/''/g, '"');
  const frac = (x: string | undefined) => {
    if (!x) return 0;
    const m = x.trim().match(/^(\d+)\s*\/\s*(\d+)$/);
    return m && Number(m[2]) ? Number(m[1]) / Number(m[2]) : 0;
  };
  let m = t.match(/^(\d+(?:\.\d+)?)\s*'\s*-?\s*(?:(\d+(?:\.\d+)?)(?:\s+(\d+\s*\/\s*\d+))?|(\d+\s*\/\s*\d+))?\s*"?$/);
  if (m) {
    const ft = Number(m[1]);
    const inch = m[2] ? Number(m[2]) + frac(m[3]) : frac(m[4]);
    return ft * 12 + inch;
  }
  m = t.match(/^(\d+(?:\.\d+)?)(?:\s+(\d+\s*\/\s*\d+))?\s*"$/);
  if (m) return Number(m[1]) + frac(m[2]);
  m = t.match(/^(\d+)\s+(\d+\s*\/\s*\d+)$/);
  if (m) return Number(m[1]) + frac(m[2]);
  return undefined;
}

export function bool(v: unknown, dflt: boolean): boolean {
  if (typeof v === "boolean") return v;
  if (v === "true" || v === "yes") return true;
  if (v === "false" || v === "no") return false;
  return dflt;
}

export function str(v: unknown, max: number): string {
  if (typeof v !== "string") return "";
  return v
    .replace(/[\u2013\u2014]/g, ", ") // no long dashes in customer text
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/ ,/g, ",")
    .trim()
    .slice(0, max)
    .trim();
}

export function oneOf<T extends string>(v: unknown, list: readonly T[], dflt: T): T {
  if (typeof v === "string") {
    const hit = list.find((x) => x.toLowerCase() === v.trim().toLowerCase());
    if (hit) return hit;
  }
  return dflt;
}
