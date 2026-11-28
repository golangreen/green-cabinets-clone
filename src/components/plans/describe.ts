// Plain words for what is in a room: "Cabinets along 2 walls: 12 ft and 9 ft. Island: 8 ft."
import type { Area, AreaKind, DoorStyle, HardwareStyle } from "@plans/types.ts";
import { formatLength } from "@/lib/plans/units";

const NUM_WORDS = ["no", "1", "2", "3", "4", "5", "6"];

function list(parts: string[]): string {
  if (parts.length <= 1) return parts.join("");
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

const len = (v: number | undefined) => (v && v > 0 ? formatLength(v) : "size to check");

export function areaSummary(area: Area): string {
  const n = Math.round(Number((area as Area & { count?: number }).count) || 1);
  const one = oneSummary(area);
  return n > 1 ? `${one} ${n} of these.` : one;
}

function oneSummary(area: Area): string {
  switch (area.kind) {
    case "kitchen": {
      const k = area.kitchen;
      if (!k) return "Kitchen cabinets.";
      const walls = (k.walls || []).filter((w) => w > 0);
      const n = walls.length;
      const along =
        k.shape === "galley"
          ? `Cabinets on 2 facing walls: ${list(walls.map(len))}.`
          : `Cabinets along ${NUM_WORDS[n] || n} wall${n === 1 ? "" : "s"}: ${list(walls.map(len))}.`;
      const parts = [along];
      if (k.island && k.island.length > 0) parts.push(`Island: ${len(k.island.length)}${k.island.seats ? ", with seats" : ""}.`);
      if (k.peninsula && k.peninsula.length > 0 && (k.shape === "one-wall" || k.shape === "L"))
        parts.push(`Peninsula: ${len(k.peninsula.length)}${k.peninsula.seats ? ", with seats" : ""}.`);
      parts.push(k.uppers ? "Wall cabinets above." : "No wall cabinets.");
      if (k.tallUnits > 0) parts.push(`${k.tallUnits} tall pantry unit${k.tallUnits === 1 ? "" : "s"}.`);
      return parts.join(" ");
    }
    case "vanity": {
      const v = area.vanity;
      if (!v) return "Bathroom vanity.";
      return `Vanity ${len(v.width)} wide, ${v.sinks === 2 ? "2 sinks" : "1 sink"}, ${v.mount === "floating" ? "floating on the wall" : "standing on the floor"}.`;
    }
    case "closet": {
      const c = area.closet;
      if (!c) return "Closet.";
      const walls = (c.walls || []).filter((w) => w > 0);
      const kind = c.type === "walk-in" ? `Walk-in closet along ${walls.length} wall${walls.length === 1 ? "" : "s"}: ${list(walls.map(len))}` : `Reach-in closet ${len(walls[0])} wide`;
      return `${kind}, ${len(c.height)} tall, ${c.doors ? "with doors" : "open, no doors"}.`;
    }
    case "paneling": {
      const p = area.paneling;
      if (!p) return "Wall paneling.";
      const style = p.style === "fluted" ? "fluted panels" : p.style === "shaker" ? "framed panels" : "flat panels";
      return `Wall paneling ${len(p.length)} long and ${len(p.height)} tall, ${style}.`;
    }
    case "builtin": {
      const b = area.builtin;
      if (!b) return "Built-in.";
      return `${BUILTIN_WORDS[b.type]} ${len(b.length)} long and ${len(b.height)} tall.`;
    }
    case "bar": {
      const b = area.bar;
      if (!b) return "Bar.";
      const extras = [b.seats ? "seats" : "", b.backBar ? "a back bar" : ""].filter(Boolean);
      return `Bar ${len(b.length)} long${extras.length ? `, with ${list(extras)}` : ""}.`;
    }
  }
}

export const BUILTIN_WORDS: Record<NonNullable<Area["builtin"]>["type"], string> = {
  bookcase: "Bookcase",
  media: "Media wall",
  bench: "Bench",
  desk: "Desk",
  pantry: "Pantry",
  mudroom: "Mudroom",
};

export const DOOR_WORDS: Record<DoorStyle, string> = { slab: "Flat", "slim-shaker": "Slim shaker", shaker: "Shaker" };
export const HARDWARE_WORDS: Record<HardwareStyle, string> = { brass: "Brass", black: "Black", steel: "Steel", push: "Push to open" };

export const KIND_ORDER: AreaKind[] = ["kitchen", "vanity", "closet", "builtin", "paneling", "bar"];

const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
export function formatMoney(v: number): string {
  return money.format(Math.round(v || 0));
}
export function formatRange(r: { low: number; high: number }): string {
  return `${formatMoney(r.low)} to ${formatMoney(r.high)}`;
}

/** Who sees the plans, in plain words (the plan reader is Google's AI). */
export const PRIVACY_WORDS = "Your plans are private. Google's AI reads them to find the cabinets; only Green Cabinets sees your plans and details.";

/** The photo look of a room (when we make one) comes from Google's AI, from the 3D view. */
export const PHOTO_AI_WORDS = "When we make a photo look of your room, Google's AI makes it from your 3D view.";

/** Who sees the plans when AI reading is switched off. */
export const PRIVACY_WORDS_NO_AI = "Your plans are private: only Green Cabinets sees your plans and details.";

/** The Plans step when AI reading is switched off. */
export const READER_OFF_WORDS = "Add your plans, then tell us your rooms and sizes. We check every size against your plans before your final price.";

/** What the price covers, the same words as the proposal. */
export const INCLUDED = ["Design and drawings", "Building your cabinets", "Delivery", "Installation"];
export const NOT_INCLUDED = ["Appliances", "Sinks and faucets", "Plumbing", "Electrical", "Permits"];

/** The same lists for a job with or without installation (delivery only moves it to "not included"). */
export function includedFor(install: boolean): { included: string[]; notIncluded: string[] } {
  if (install) return { included: INCLUDED, notIncluded: NOT_INCLUDED };
  return { included: INCLUDED.filter((t) => t !== "Installation"), notIncluded: ["Installation", ...NOT_INCLUDED] };
}

/** "Engineered Stone" -> "Quartz": countertop kinds in plain words, never repeating the name. */
export function stoneWords(category: string | undefined, name = ""): string {
  const c = (category || "").trim();
  const plain = /engineered/i.test(c) ? "Quartz" : /natural/i.test(c) ? "Natural stone" : /mineral/i.test(c) ? "Mineral stone" : /printed/i.test(c) ? "Printed stone" : c || "Stone";
  const n = name.toLowerCase();
  // "Smokey Engineered Stone" already says it.
  if (n && (n.includes(plain.toLowerCase()) || (c && n.includes(c.toLowerCase())))) return "Countertop";
  return plain;
}

/**
 * The kitchen planning checks in customer words: good news as a short list,
 * anything to improve as a calm sentence with what we do about it. No scores,
 * no guideline names, no decimals.
 */
export function customerChecks(checks: Array<{ id: string; ok: boolean; text: string }>): { good: string[]; fixes: string[] } {
  const FIX: Record<string, string> = {
    sink: "The cabinets look short for a sink. We will suggest a fix.",
    "sink-landing": "The sink has little counter on one side. We will suggest a fix.",
    dw: "The dishwasher is not right next to the sink. We will suggest a fix.",
    range: "The stove needs more counter around it. We will suggest a fix.",
    "range-landing": "The stove has little counter on one side. We will suggest a fix.",
    fridge: "The fridge needs a spot at the end of the cabinets. We will suggest a fix.",
    "fridge-landing": "The fridge has little counter beside it. We will suggest a fix.",
    triangle: "The walk between the sink, stove and fridge could be easier. We will suggest a fix.",
    counter: "This kitchen has a little less counter than most. We will look at it with you.",
    "sink-size": "The sink cabinet is on the small side. We will suggest a fix.",
    tall: "Not every tall pantry cabinet fits next to the appliances. We will suggest a fix.",
    island: "The walkway around the island is tight. We will suggest a fix.",
    peninsula: "The peninsula does not fit on that wall, so we left it out for now. We will look at it with you.",
    seating: "The island seats need a little more knee room. We will suggest a fix.",
    "seating-peninsula": "The peninsula seats need a little more knee room. We will suggest a fix.",
    aisle: "The walkway between the counters is tight. We will suggest a fix.",
    fit: "Some of these sizes do not fit together. Please check them, and we will go over them with you.",
    compact: "This is a small kitchen, so we used a narrower dishwasher and stove to fit everything.",
  };
  const good: string[] = [];
  const fixes: string[] = [];
  for (const c of checks) {
    if (c.ok) good.push(c.text.replace(/(\d+(?:\.\d+)?) ft/g, (_m, v: string) => `${Math.round(Number(v))} ft`));
    else fixes.push(FIX[c.id] || "Something here could work better. We will suggest a fix.");
  }
  return { good, fixes };
}

function sentence(t: string): string {
  const x = t.trim().replace(/\s+/g, " ");
  if (!x) return x;
  const c = x[0].toUpperCase() + x.slice(1);
  return /[.!?]$/.test(c) ? c : `${c}.`;
}

/**
 * The "please check" note on a room, as one clean sentence. The reader's own
 * words are used as they are when they already ask ("Please check the island
 * length."); anything else gets "Please check this size." first.
 */
export function checkWords(area: Pick<Area, "check" | "confidence">): { lead: string; rest: string } | null {
  const check = (area.check || "").trim();
  if (check) {
    if (/^please check\b/i.test(check)) return { lead: sentence(check), rest: "" };
    return { lead: "Please check this size.", rest: sentence(check) };
  }
  if (typeof area.confidence === "number" && area.confidence < 0.6) return { lead: "Please check this size.", rest: "The plan was hard to read here." };
  return null;
}

const TAG_LETTER: Record<AreaKind, string> = { kitchen: "K", vanity: "V", closet: "C", paneling: "P", builtin: "B", bar: "R" };

/** Short tags that link a card to its mark on the plan: K1, V1, V2, C1 ... */
export function areaTags(areas: Area[]): Record<string, string> {
  const n: Partial<Record<AreaKind, number>> = {};
  const out: Record<string, string> = {};
  for (const a of areas) {
    n[a.kind] = (n[a.kind] || 0) + 1;
    out[a.id] = `${TAG_LETTER[a.kind]}${n[a.kind]}`;
  }
  return out;
}
