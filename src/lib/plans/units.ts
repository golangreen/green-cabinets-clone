// Price my plans: lengths typed by people, to and from inches.
//
// Accepts what people actually type: 12' 6", 12'-6", 12 ft 6 in, 12 feet,
// 12 6 (12 ft 6 in), 12.5 (feet by default), 150 in, 150", 6 1/2 in, 3.5 m,
// 350 cm, 3500 mm.
// A bare number uses the field's unit. On a feet field a bare number over 40
// is read as inches (nobody has a 41 ft kitchen wall; 41 in is common).

export type LengthUnit = "ft" | "in";

const IN_PER = { ft: 12, in: 1, m: 39.37007874, cm: 0.3937007874, mm: 0.03937007874 } as const;

function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[‘’′´`]/g, "'") // curly and prime marks
    .replace(/[“”″]/g, '"')
    .replace(/''/g, '"')
    .replace(/½/g, " 1/2")
    .replace(/¼/g, " 1/4")
    .replace(/¾/g, " 3/4")
    .replace(/(\d),(\d{1,2})(?!\d)/g, "$1.$2") // 3,5 m
    .replace(/\s+/g, " ")
    .trim();
}

/** "6", "6.5", "6 1/2", "1/2" -> number */
function readNumber(s: string): number | null {
  const t = s.trim();
  if (!t) return null;
  let m = t.match(/^(\d+(?:\.\d+)?)\s+(\d+)\/(\d+)$/);
  if (m) {
    const d = Number(m[3]);
    return d ? Number(m[1]) + Number(m[2]) / d : null;
  }
  m = t.match(/^(\d+)\/(\d+)$/);
  if (m) {
    const d = Number(m[2]);
    return d ? Number(m[1]) / d : null;
  }
  m = t.match(/^(\d+(?:\.\d+)?|\.\d+)$/);
  if (m) return Number(m[1]);
  return null;
}

const NUM = String.raw`(\d+(?:\.\d+)?(?:\s+\d+\/\d+)?|\d+\/\d+|\.\d+)`;
const FT_WORD = String.raw`(?:'|ft\.?|feet|foot)`;
const IN_WORD = String.raw`(?:"|in\.?|inch|inches)`;

/**
 * Parse a length typed by a person. Returns inches (rounded to 1/16 in), or
 * null when it is not a length we understand or is not above zero.
 */
export function parseLength(text: string, unit: LengthUnit = "ft"): number | null {
  if (text == null) return null;
  const s = normalize(String(text));
  if (!s) return null;
  let inches: number | null = null;

  // Metric: 3.5 m, 350 cm, 3500 mm
  let m = s.match(new RegExp(`^${NUM}\\s*(mm|cm|m|meters?|metres?)$`));
  if (m) {
    const n = readNumber(m[1]);
    const u = m[2].startsWith("mm") ? "mm" : m[2].startsWith("cm") ? "cm" : "m";
    if (n != null) inches = Math.round(n * IN_PER[u] * 4) / 4;
    return finish(inches);
  }

  // Feet with optional inches: 12' 6", 12'-6", 12 ft 6 in, 12ft6, 12' 6 1/2"
  m = s.match(new RegExp(`^${NUM}\\s*${FT_WORD}\\s*(?:-|,|and)?\\s*(?:${NUM}\\s*${IN_WORD}?)?$`));
  if (m) {
    const ft = readNumber(m[1]);
    const inch = m[2] ? readNumber(m[2]) : 0;
    if (ft != null && inch != null) inches = ft * 12 + inch;
    return finish(inches);
  }

  // Inches only: 150 in, 150", 6 1/2 inches
  m = s.match(new RegExp(`^${NUM}\\s*${IN_WORD}$`));
  if (m) return finish(readNumber(m[1]));

  // Architect style without marks: 12-6 means 12 ft 6 in
  m = s.match(/^(\d+)\s*-\s*(\d+(?:\.\d+)?)$/);
  if (m) return finish(Number(m[1]) * 12 + Number(m[2]));

  // Said out loud: "12 6" (or "12 6 1/2") means 12 ft 6 in, when the second number is under a foot.
  m = s.match(/^(\d+)\s+(\d+(?:\.\d+)?(?:\s+\d+\/\d+)?)$/);
  if (m) {
    const inch = readNumber(m[2]);
    if (inch != null && inch < 12) return finish(Number(m[1]) * 12 + inch);
  }

  // Bare number: the field's unit
  const n = readNumber(s);
  if (n == null) return null;
  if (unit === "ft") inches = n > 40 ? n : n * 12;
  else inches = n;
  return finish(inches);
}

function finish(v: number | null): number | null {
  if (v == null || !Number.isFinite(v) || v <= 0) return null;
  return Math.round(v * 16) / 16;
}

const FRACTIONS: Array<[number, string]> = [
  [0.25, "1/4"],
  [0.5, "1/2"],
  [0.75, "3/4"],
];

/** Inches -> "12 ft 6 in", "8 in", "12 ft", "2 ft 6 1/2 in". Rounded to the nearest 1/4 in. */
export function formatLength(inches: number): string {
  if (!Number.isFinite(inches) || inches <= 0) return "0 in";
  const q = Math.round(inches * 4) / 4;
  let ft = Math.floor(q / 12);
  let rest = Math.round((q - ft * 12) * 4) / 4;
  if (rest >= 12) {
    ft += 1;
    rest -= 12;
  }
  const whole = Math.floor(rest);
  const frac = FRACTIONS.find(([f]) => Math.abs(rest - whole - f) < 0.01)?.[1];
  const inText = rest === 0 ? "" : `${whole ? whole : ""}${whole && frac ? " " : ""}${frac || ""} in`.trim();
  if (ft && inText) return `${ft} ft ${inText}`;
  if (ft) return `${ft} ft`;
  return inText || "0 in";
}

/** The text an input shows for a stored length, in a form parseLength reads back. */
export function lengthFieldText(inches: number | undefined, unit: LengthUnit = "ft"): string {
  if (!inches || inches <= 0) return "";
  if (unit === "in" && inches < 60) {
    const q = Math.round(inches * 4) / 4;
    const whole = Math.floor(q);
    const frac = FRACTIONS.find(([f]) => Math.abs(q - whole - f) < 0.01)?.[1];
    return `${whole}${frac ? ` ${frac}` : ""} in`;
  }
  return formatLength(inches);
}
