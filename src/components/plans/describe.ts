// Plain words for what is in a room: "Cabinets along 2 walls: 12 ft and 9 ft. Island: 8 ft."
import type { Handover } from "@plans/area.ts";
import type { Area, AreaKind, AreaLayout, DoorStyle, HardwareStyle, IslandAdvice, LeftOut, Materials, PriceGroupId, ProjectSpec } from "@plans/types.ts";
import { layoutArea } from "@plans/layout.ts";
import { hasCounter, resolveMaterials } from "@plans/catalog.ts";
import { lookupFinish } from "@/lib/plans/finishLookup";
import { formatLength } from "@/lib/plans/units";

const NUM_WORDS = ["no", "1", "2", "3", "4", "5", "6"];

export function list(parts: string[]): string {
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
  return r.low === r.high ? `About ${formatMoney(r.low)}` : `${formatMoney(r.low)} to ${formatMoney(r.high)}`;
}

/** Who sees the plans, in plain words (the plan reader is Google's AI). */
export const PRIVACY_WORDS = "Your plans are private. Google's AI reads them to find the cabinets; only Green Cabinets sees your plans and details.";

/**
 * The same, while the plan reader runs on Google's free plan: Google may keep the pages, and people
 * there may look at them. Never promise privacy then. Shown before the "Read my plans" tap.
 */
export const PRIVACY_WORDS_FREE = "Google's AI reads your plans to find the cabinets. Google may keep them, and people there may see them.";
/** What a person can do about it, while nothing is sent yet. */
export const PRIVACY_TIP_FREE = "Cover names and addresses first, or type your sizes and only we see your plans.";
/** Once Google has the pages (Send): what still comes only to us. */
export const PRIVACY_CONTACT_FREE = "Your name, email, phone and address come only to Green Cabinets.";

/** The photo look of a room (when we make one) comes from Google's AI, from the 3D view. */
export const PHOTO_AI_WORDS = "When we make a photo look of your room, Google's AI makes it from your 3D view.";

/** Who sees the plans when AI reading is switched off. */
export const PRIVACY_WORDS_NO_AI = "Your plans are private: only Green Cabinets sees your plans and details.";

/** The Plans step of the iPhone app when AI reading is switched off. */
export const READER_OFF_WORDS = "Add your plans, then tell us your rooms and sizes. We check every size against your plans before your final price.";

/** The "I have plans" card: what happens with them, with AI reading off and on. */
export const PLANS_CARD_WORDS = "Send them and we price them for you within 1 business day.";
export const PLANS_CARD_WORDS_AI = "Add them and we find every cabinet, vanity, closet and built-in on them.";

/** What the price covers, the same words as the proposal. */
export const INCLUDED = ["Design and drawings", "Building your cabinets", "Delivery", "Installation"];
/** What it does not, in the order people ask. `for`: only when the job has such a room. */
const NOT_IN_PRICE: Array<{ text: string; for?: AreaKind[] }> = [
  { text: "Appliances", for: ["kitchen", "bar"] },
  { text: "Sinks and faucets", for: ["kitchen", "vanity", "bar"] },
  { text: "Plumbing and gas hookups", for: ["kitchen", "vanity", "bar"] },
  { text: "Electrical" },
  { text: "Wall tile", for: ["kitchen", "vanity", "bar"] },
  { text: "Trim up to the ceiling", for: ["kitchen"] },
  { text: "Removing old cabinets" },
  { text: "Permits" },
  { text: "Sales tax, if any" },
];

/** Our stone in the rooms that have a counter: in all of them, in none, or in some (then each list names its rooms). */
export type CounterIn = "picked" | "none" | { with: string[]; without: string[] };

/** Undefined when no room of the job ever has a countertop. */
export function counterIn(spec: ProjectSpec): CounterIn | undefined {
  const rooms = spec.areas.filter((a) => hasCounter(a.kind));
  if (!rooms.length) return undefined;
  const ours = (a: Area) => !["none", "own"].includes(resolveMaterials(spec, a).counter);
  const names = (some: Area[]) => [...new Set(some.map((a) => a.name.toLowerCase()))];
  const [yes, no] = [names(rooms.filter(ours)), names(rooms.filter((a) => !ours(a)))];
  return !no.length ? "picked" : !yes.length ? "none" : { with: yes, without: no };
}

/**
 * The same lists for this job: what they do not want from us (installation, delivery when they
 * pick it up) moves to "not included". `how`: true and false mean installed and delivered. A
 * countertop is listed where it belongs. Leave `counter` out for rooms that never have one.
 * `kinds` are the rooms of the job (a closet says nothing about sinks); left out, all lines show.
 * `away`: it goes outside New York City, where the delivery price is told after we look at the distance.
 */
export function includedFor(how: Handover | boolean, counter?: CounterIn, kinds?: AreaKind[], away = false): { included: string[]; notIncluded: string[] } {
  const some = typeof counter === "object" ? counter : undefined;
  const top = some ? `Countertop: ${list(some.with)}` : counter === "picked" ? "Countertop" : "";
  const noTop = some ? `Countertop: ${list(some.without)}` : counter === "none" ? "Countertop" : "";
  const included = top ? [...INCLUDED.slice(0, 2), top, ...INCLUDED.slice(2)] : INCLUDED;
  const rest = NOT_IN_PRICE.filter((t) => !kinds || !t.for || t.for.some((k) => kinds.includes(k))).map((t) => t.text);
  const notIncluded = noTop ? [noTop, ...rest] : rest;
  if (how === true || how === "install") return { included, notIncluded };
  const pickup = how === "pickup";
  return {
    included: included.filter((t) => t !== "Installation" && !((away || pickup) && t === "Delivery")),
    notIncluded: [...(pickup ? ["Delivery"] : away ? [AWAY_DELIVERY] : []), "Installation", ...notIncluded],
  };
}

/** Under "Included", before they say where it goes. */
export const PLACE_WORDS = "We deliver and install in New York City. Somewhere else in the USA we deliver only, after a check with us.";

/** Without our stone the 3D still shows a top, so the sink has something to sit in. */
export const PLAIN_TOP_WORDS = "The plain top in the picture is not in the price.";

/** They pick it up: there is no shop to walk into, so a day is always set first. */
export { PICKUP_WORDS } from "@plans/area.ts";

/** The same, when there is a stone top in the job. */
export const PICKUP_STONE_WORDS = "A stone top is heavy, so we plan that part with you.";

/** In the "not included" list of a job outside the city. */
export const AWAY_DELIVERY = "Delivery outside New York City, we tell you its price first";

/**
 * Natural and mineral slabs: each one has its own price, and the estimate uses one stone price.
 * Empty for quartz and printed stone.
 */
export function stoneNote(counter: string | undefined): string {
  const c = counter && counter !== "none" && counter !== "own" ? lookupFinish(counter) : undefined;
  return c && /natural|mineral/i.test(c.category || "") ? "Every slab of this stone is different, so its price can be higher. We confirm it in your final price." : "";
}

/** The total in plain groups. */
export const GROUP_WORDS: Record<PriceGroupId, string> = {
  cabinets: "Cabinets",
  counter: "Countertop",
  handles: "Handles",
  install: "Installation",
  delivery: "Design and delivery",
};

/** One group's name on the estimate; `hardware` is what the rooms of the job use. */
export function groupWords(id: PriceGroupId, hardware: HardwareStyle[]): string {
  const push = hardware.includes("push");
  if (id !== "handles" || !push) return GROUP_WORDS[id];
  return hardware.every((h) => h === "push") ? "Push to open hardware" : "Handles and push to open";
}

/** One line of the estimate's groups. */
export interface GroupLine {
  id: PriceGroupId;
  words: string;
  low: number;
  high: number;
}

/** The estimate's groups by name. `brought`: a delivery is in the price; without one that line is the design alone. */
export function groupLines(groups: Array<{ id: PriceGroupId; low: number; high: number }>, hardware: HardwareStyle[], brought = true): GroupLine[] {
  return groups.map((g) => ({ id: g.id, words: g.id === "delivery" && !brought ? "Design and drawings" : groupWords(g.id, hardware), low: g.low, high: g.high }));
}

/** Our homepage ranges are for cabinets alone; this tool prices the whole job. */
export const CABINETS_ONLY_WORDS = "The ranges on our Pricing page are for cabinets only.";

/** Heights of the cabinets above the counter. */
export const HEIGHT_CHOICES = [
  { value: "30", title: "Shorter", hint: "30 in" },
  { value: "36", title: "Standard", hint: "36 in" },
  { value: "42", title: "Tall", hint: "42 in" },
] as const;

/** On a 3D picture: exact when we have the supplier's photo of the finish, honest when we do not. */
export const EXACT_WORDS = "Exact materials, 3D";
export const CLOSE_WORDS = "Color is close. We bring the real sample.";

/** Do we have the supplier's own photo of everything this room shows in color? */
export function exactColors(m: Materials, kind: AreaKind): boolean {
  const ids = [m.finish, ...(hasCounter(kind) && m.counter !== "none" && m.counter !== "own" ? [m.counter] : [])];
  return ids.every((id) => lookupFinish(id)?.realPhoto);
}

// ------------------------------------------------------------ what does not fit

const LEFT_OUT_WORDS: Partial<Record<LeftOut, string>> = { sink: "the sink", dishwasher: "the dishwasher", range: "the stove", fridge: "the fridge", tall: "the tall pantry" };

/** "This kitchen is tight. We left out the dishwasher for now ..." Empty when nothing is missing. */
export function tightWords(items: LeftOut[]): string {
  const names = items.map((i) => LEFT_OUT_WORDS[i]).filter(Boolean) as string[];
  return names.length ? `This kitchen is tight. We left out ${list(names)} for now and will work it out with you.` : "";
}

/** What the person asked for that is not in the room. */
export function leftOutOf(area: Area, layout: AreaLayout = layoutArea(area)): LeftOut[] {
  if (layout.leftOut) return layout.leftOut;
  const app = area.kitchen?.appliances;
  if (!app) return [];
  const kinds = new Set(layout.runs.flatMap((r) => r.pieces.map((p) => p.kind)));
  const asked: Array<[LeftOut, boolean, boolean]> = [
    ["sink", app.sink, kinds.has("sink-base")],
    ["dishwasher", app.dishwasher, kinds.has("dishwasher")],
    ["range", app.range, kinds.has("range")],
    ["fridge", app.fridge, kinds.has("fridge")],
  ];
  return asked.filter(([, want, has]) => want && !has).map(([id]) => id);
}

/** Why an island does not fit, and what to do about it. */
export function islandWords(advice: IslandAdvice): string {
  if (advice.reason === "facing") return "We can not tell yet if an island fits between your two walls. Tell us how far apart they are, or leave it out.";
  const where = advice.reason === "across" ? "between your cabinets and the wall across" : "between your cabinets";
  return advice.fits
    ? `This island is too big for the space ${where}. Try a smaller one, or leave it out.`
    : `There is not enough space for an island ${where}. Leave it out, or send it as it is and we will work it out with you.`;
}

export const PENINSULA_WORDS = "This peninsula does not fit here. Leave it out, or send it as it is and we will work it out with you.";
export const DEPTH_WORDS = "The cabinets on one side wall are longer than the room is deep. Please check the sizes.";
const SIZES_WORDS = "Some of these sizes do not fit together. Please check them, and we will go over them with you.";

/** Everything the person should know about a room before the price, in plain sentences. */
export function roomNotes(area: Area, layout: AreaLayout): string[] {
  const failed = (id: string) => layout.checks.some((c) => c.id === id && !c.ok);
  return [
    failed("island") ? "The island does not fit as drawn. Edit the sizes to make it smaller or leave it out." : "",
    failed("peninsula") ? PENINSULA_WORDS : "",
    failed("fit") ? SIZES_WORDS : "",
    failed("depth") ? DEPTH_WORDS : "",
    tightWords(leftOutOf(area, layout)),
  ].filter(Boolean);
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

/** The checks that only repeat that a piece is missing. */
const CHECKS_OF: Partial<Record<LeftOut, string[]>> = {
  sink: ["sink", "sink-landing", "sink-size", "dw", "dw-stand", "window"],
  dishwasher: ["dw", "dw-stand"],
  range: ["range", "range-landing"],
  fridge: ["fridge", "fridge-landing"],
  tall: ["tall"],
};

const LANDINGS: Record<string, string> = { "sink-landing": "the sink", "range-landing": "the stove", "fridge-landing": "the fridge" };

/**
 * The kitchen planning checks in customer words: good news as a short list, what could be better
 * as a few calm lines, and one promise to help with them (`closing`, empty when there is nothing
 * to help with). No scores, no guideline names, no decimals.
 */
export function customerChecks(checks: Array<{ id: string; ok: boolean; text: string }>, leftOut: LeftOut[] = []): { good: string[]; fixes: string[]; closing: string } {
  const FIX: Record<string, string> = {
    sink: "The cabinets look short for a sink.",
    dw: "The dishwasher is not right next to the sink.",
    "dw-stand": "It is a little tight to stand at the open dishwasher.",
    range: "The stove needs more counter around it.",
    fridge: "The fridge needs a spot at the end of the cabinets.",
    triangle: "The walk between the sink, stove and fridge could be easier.",
    counter: "This kitchen has a little less counter than most.",
    "sink-size": "The sink cabinet is on the small side.",
    tall: "Not every tall pantry cabinet fits next to the appliances.",
    island: "The walkway around the island is tight.",
    peninsula: "The peninsula does not fit on that wall, so we left it out for now.",
    seating: "The island seats need a little more knee room.",
    "seating-peninsula": "The peninsula seats need a little more knee room.",
    aisle: "The walkway between the counters is tight.",
    depth: DEPTH_WORDS,
    window: "The sink does not line up with the window.",
    "vanity-sinks": "Two sinks need a wider vanity, so we drew one.",
    fit: SIZES_WORDS,
    "drawn-length": "On one wall the pieces add up to more than the wall. Please check the sizes.",
    "drawn-sink": "There is no sink in this kitchen yet. Add one if yours has one.",
    compact: "This is a small kitchen, so we used a narrower dishwasher and stove to fit everything.",
  };
  const good: string[] = [];
  const fixes: string[] = [];
  const tight = tightWords(leftOut);
  if (tight) fixes.push(tight);
  // Something is missing: no "room for everything", and no second line about the missing piece.
  const shown = tight ? checks.filter((c) => !(c.ok ? /^room for everything/i.test(c.text) : leftOut.some((l) => CHECKS_OF[l]?.includes(c.id)))) : checks;
  const short = shown.filter((c) => !c.ok && LANDINGS[c.id]).map((c) => LANDINGS[c.id]);
  let helped = 0;
  for (const c of shown) {
    if (c.ok) good.push(c.text.replace(/(\d+(?:\.\d+)?) ft/g, (_m, v: string) => `${Math.round(Number(v))} ft`));
    else if (LANDINGS[c.id]) {
      if (LANDINGS[c.id] === short[0]) fixes.push(`There is little counter beside ${list(short)}.`);
      helped++;
    } else if (c.id === "counter" && short.length > 1) continue; // the line about the counter beside them says it
    else {
      fixes.push(FIX[c.id] || "Something here could work better.");
      if (!["depth", "fit", "drawn-length", "drawn-sink"].includes(c.id)) helped++; // these are theirs to change
    }
  }
  const lines = fixes.length - (tight ? 1 : 0);
  return { good, fixes, closing: !helped ? "" : lines > 1 ? "We will suggest a fix for these with your price." : "We will suggest a fix with your price." };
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
