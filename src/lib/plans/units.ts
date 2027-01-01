// Price my plans: lengths typed by people, to and from inches.
//
// Accepts what people actually type: 12' 6", 12'-6", 12 ft 6 in, 12 feet,
// 12 6 (12 ft 6 in), 12.5 (feet by default), 150 in, 150", 6 1/2 in, 3.5 m,
// 350 cm, 3500 mm. And the way people say it: about 10 feet, 10 feet or so,
// ten feet, ten and a half, ten foot six.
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

// ------------------------------------------------------------ said in words

const ONES: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
};
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };

/** "twenty one feet" -> "21 feet", "a hundred and twenty inches" -> "120 inches", "ten six" -> "10 6". */
function numbersFromWords(s: string): string {
  const words = s.split(" ");
  const out: string[] = [];
  for (let i = 0; i < words.length; i++) {
    let n: number | null = null;
    const hundred = (at: number) => /^hundreds?$/.test(words[at] || "");
    if (hundred(i)) n = 100;
    else if ((words[i] === "a" || ONES[words[i]]) && hundred(i + 1)) {
      n = (ONES[words[i]] || 1) * 100;
      i++;
    }
    const big = n != null;
    const next = big && words[i + 1] === "and" ? i + 2 : big ? i + 1 : i;
    const w = words[next];
    if (TENS[w]) {
      n = (n || 0) + TENS[w];
      i = next;
      const one = ONES[words[i + 1]];
      if (one && one < 10) {
        n += one;
        i++;
      }
    } else if (ONES[w]) {
      n = (n || 0) + ONES[w];
      i = next;
    }
    out.push(n == null ? words[i] : String(n));
  }
  return out.join(" ");
}

/** Words that do not change the size. */
const FILLER =
  /\b(?:about|around|approximately|approx|appr|roughly|maybe|probably|nearly|almost|circa|like|just|exactly|i think|i guess|i believe|it is|it's|its|is|or so|or about|give or take|more or less|in total|total|wide|width|long|length|high|tall|height|deep|depth|ish)\b\.?/g;

/** A size said out loud, put the way the number rules below read it. */
function fromSpeech(s: string): string {
  let t = s
    .replace(/(\d)\s*ish\b/g, "$1")
    .replace(FILLER, " ")
    .replace(/[~?!+]/g, " ")
    .replace(/([a-z])-([a-z])/g, "$1 $2")
    .replace(/(\d|[a-z])[.,;:](?=\s|$)/g, "$1")
    .replace(/\b(?:feets|foots|fts|fet|f)\b/g, "feet")
    .replace(/(\d)f\b/g, "$1 feet")
    .replace(/\b(?:inchs|inchess|inche)\b/g, "inches")
    .replace(/\s+/g, " ")
    .trim();
  t = numbersFromWords(t)
    // "10 feet and a half" is 10 and a half feet, not 10 feet and half an inch.
    .replace(/^(\d+) ?(?:ft|feet|foot|') (?:and )?(?:a )?half$/, "$1 1/2 feet")
    .replace(/^(?:a )?foot and (?:a )?half$/, "1 1/2 feet")
    .replace(/^half (?:a |of a )?(foot|inch)$/, "1/2 $1")
    .replace(/ (?:and )(?:a )?half\b/g, " 1/2")
    .replace(/ (?:and )(?:a |1 )?quarter\b/g, " 1/4")
    .replace(/ (?:and )3 quarters?\b/g, " 3/4")
    .replace(/^a (foot|inch)$/, "1 $1");
  return t;
}

/**
 * Parse a length typed by a person. Returns inches (rounded to 1/16 in), or
 * null when it is not a length we understand or is not above zero.
 */
export function parseLength(text: string, unit: LengthUnit = "ft"): number | null {
  if (text == null) return null;
  const s = normalize(String(text));
  if (!s) return null;
  const plain = readLength(s, unit);
  if (plain != null) return plain;
  const said = fromSpeech(s);
  return said && said !== s ? readLength(said, unit) : null;
}

function readLength(s: string, unit: LengthUnit): number | null {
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
