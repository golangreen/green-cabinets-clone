// The build sheet for the shop, its plain text, and the short warnings a customer sees.
// Every size comes from layoutVanity(), so the sheet, the drawings and the 3D describe one vanity.
// Shop rules: Blum 563H slides, Kohler K-20000 bowl, 1 1/4 in P-trap, 2022 NYC Plumbing Code.
import { LED_THICK, isFlatMirror, layoutCabinet } from "./cabinet";
import { OWN_TOP, finishOf, stoneName, stoneOf } from "./catalog";
import { SLIDES, TWO_PIECES_OVER, countFronts, handleCount, layoutVanity } from "./layout";
import { bowlCut, mirrorParts, panelCut, railCut, vanityParts, type Part } from "./parts";
import { PIPE_W, pipeZone, type PipeZone } from "./pipes";
import { dollars, inches, type Price } from "./price";
import { APRON_T, SINK_TO_SINK, SINK_TO_WALL, VESSEL_H, styleOf } from "./rules";
import { finishKind, notInPrice } from "./say";
import type { FrontPart, VanityDesign, VanityLayout } from "./types";

export type Row = [label: string, value: string];
export interface Section {
  title: string;
  rows: Row[];
}
export interface ShopSheet {
  title: string;
  sections: Section[];
  notes: string[];
}

export { TWO_PIECES_OVER, pipeZone, type PipeZone };

const TRAP_CUT = 6;
const VALVES = 4; // kept free behind a drawer box under a sink
const STONE_LB = 18; // pounds a square foot, 3 cm
const SPLASH_H = 4;

const up8 = (v: number) => Math.ceil(v * 8 - 1e-6) / 8;
const down16 = (v: number) => Math.floor(v * 16 + 1e-6) / 16;
const up16 = (v: number) => Math.ceil(v * 16 - 1e-6) / 16;
/** Parts that go inside something are rounded down, never up. */
const fits = (v: number) => inches(down16(v));
const pieces = (n: number) => (n === 1 ? "1 piece" : `${n} pieces`);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// ---------------------------------------------------------------- pipes and drawer boxes

/** A cut in a drawer box, open at the back. x from the middle of the vanity. */
export interface Cut {
  around: "bowl" | "trap";
  sink: number;
  x0: number;
  x1: number;
  d: number;
}
export interface ShopBox {
  front: FrontPart;
  name: string;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  length: number;
  /** Back of the box out from the finished wall. */
  behind: number;
  cuts: Cut[];
}

/**
 * The drawer boxes as the shop builds them. The pipe of a bowl sink or a stone sink also runs down
 * through the boxes under it, so any box it meets is cut, and is short enough to clear the valves.
 */
export function shopBoxes(L: VanityLayout): ShopBox[] {
  const z = pipeZone(L);
  const names = frontNames(L);
  const out: ShopBox[] = [];
  for (const front of L.fronts) {
    const b = front.box;
    if (!b) continue;
    let length = b.length;
    const cuts: Cut[] = b.notches.map((n) => ({ around: n.around, sink: n.x, x0: Math.max(b.x0, n.x - n.w / 2), x1: Math.min(b.x1, n.x + n.w / 2), d: n.d }));
    for (const s of L.sinks) {
      const [x0, x1] = [Math.max(b.x0, s.x - TRAP_CUT / 2), Math.min(b.x1, s.x + TRAP_CUT / 2)];
      if (x1 - x0 < 0.5 || cuts.some((c) => Math.abs(c.sink - s.x) < 1)) continue;
      if (b.y1 <= z.trapBottom - 0.5 || b.y0 >= L.y1 - s.h) continue;
      length = SLIDES.find(([l]) => l <= b.length && L.D - L.t - l >= VALVES)?.[0] ?? 9;
      cuts.push({ around: "trap", sink: s.x, x0, x1, d: 0 });
    }
    const behind = L.D - L.t - length;
    for (const c of cuts) if (!c.d) c.d = Math.min(length - 1.25, up8(z.fromWall + 2 - behind));
    out.push({ front, name: names.get(front) ?? "Drawer", x0: b.x0, x1: b.x1, y0: b.y0, y1: b.y1, length, behind, cuts });
  }
  return out;
}

/** A sink in the middle of two drawers: its pipe comes down right on the upright between them. */
export const drainOnUpright = (L: VanityLayout) => L.dividers.some((x) => L.sinks.some((s) => Math.abs(s.x - x) < TRAP_CUT / 2 + L.t / 2));

/** "Top left", "Bottom", "Middle right": how the shop calls each front. */
function frontNames(L: VanityLayout): Map<FrontPart, string> {
  const key = (f: FrontPart) => Math.round((f.x0 + f.x1) * 8);
  const out = new Map<FrontPart, string>();
  for (const group of [L.fronts.filter((f) => f.kind === "door"), L.fronts.filter((f) => f.kind !== "door")]) {
    const cols = [...new Set(group.map(key))].sort((a, b) => a - b);
    const rows = Math.max(0, ...group.map((f) => f.row)) + 1;
    const side = [[], [""], ["left", "right"], ["left", "middle", "right"]][cols.length];
    for (const f of group) {
      const i = cols.indexOf(key(f));
      const word = rows === 1 ? "" : f.row === 0 ? "top" : f.row === rows - 1 ? "bottom" : "middle";
      const where = side ? side[i] : `no. ${i + 1} from the left`;
      const kind = f.kind === "door" ? "door" : f.kind === "fixed" ? "fixed front" : "drawer";
      out.set(f, cap([word, side ? where : "", kind, side ? "" : where].filter(Boolean).join(" ")));
    }
  }
  return out;
}

// ---------------------------------------------------------------- words

const MOUNT = { floating: "On the wall (floating)", standing: "On the floor" } as const;
const METAL = { brass: "brass", black: "black", nickel: "nickel", chrome: "chrome" } as const;
const CABINET = { "framed-shelf": "Framed, with open shelves", framed: "Framed", led: "Flat mirror with light, no storage" } as const;
const NOT_MARKED = "Not marked by the customer. Check at the measure.";
const WHERE = { none: "", left: "on the left", right: "on the right", both: "on both sides", middle: "in the middle" } as const;

const PIPE_WARNING = "We will check this with your plumber. New York City does not allow S-traps.";

/** What the drain question was answered with. */
const doorsAtSink = (style?: VanityDesign["style"]) => style === "doors" || style === "doors-drawers";
export function drainAnswer(d: Pick<VanityDesign, "drain"> & Partial<Pick<VanityDesign, "style">>): string {
  if (d.drain === "wall") return "Comes out of the wall";
  if (d.drain === "floor") return "COMES UP FROM THE FLOOR. Check with the plumber before cutting";
  return `NOT ASKED. Check at the measure before cutting the ${doorsAtSink(d.style) ? "back" : "drawers"}`;
}

const size3 = (w: number, h: number, t: string) => `${fits(w)} x ${fits(h)} x ${t}`;
/** From the left end of the cabinet box. */
const fromLeft = (L: VanityLayout, x: number) => x - L.cabX0;
/** For the plumber, who comes before the cabinet: from a wall when there is one. */
function plumb(L: VanityLayout): string {
  const list = (f: (x: number) => number) => L.sinks.map((s) => inches(f(s.x))).join(" and ");
  if (L.scribeLeft) return `${list((x) => x + L.W / 2)} from the left wall`;
  if (L.scribeRight) return `${list((x) => L.W / 2 - x)} from the right wall`;
  return `${list((x) => x + L.W / 2)} from the left end of the cabinet`;
}
const fixedFronts = (L: VanityLayout) => L.fronts.filter((f) => f.kind === "fixed");
const fixedText = (L: VanityLayout) => {
  const n = fixedFronts(L).length;
  const top = Math.max(0, ...L.fronts.map((f) => f.row)) > 0 ? "top " : "";
  return n > 1 ? `The ${n} ${top}fronts under the sinks are fixed on this size. The sinks are behind them.` : `The ${top}front is fixed on this size. The sink is behind it.`;
};
/** Ends of the vanity where the middle of a sink is too close to a side wall. */
function closeWalls(d: VanityDesign, L: VanityLayout): Array<{ side: "left" | "right"; gap: number }> {
  const out: Array<{ side: "left" | "right"; gap: number }> = [];
  const xs = L.sinks.map((s) => s.x);
  const left = Math.min(...xs) + L.W / 2;
  const right = L.W / 2 - Math.max(...xs);
  if (d.wallLeft && left < SINK_TO_WALL - 0.01) out.push({ side: "left", gap: left });
  if (d.wallRight && right < SINK_TO_WALL - 0.01) out.push({ side: "right", gap: right });
  return out;
}

/** Short, plain warnings for the customer. Only the ones that are true for this design. */
export function checks(d: VanityDesign): string[] {
  const out: string[] = [];
  if (d.piece !== "cabinet") {
    const L = layoutVanity(d);
    const close = closeWalls(d, L);
    if (d.wallLeft && d.wallRight && L.W < 2 * SINK_TO_WALL) out.push(`There are ${inches(L.W)} inches between your walls. The building code asks for ${2 * SINK_TO_WALL} inches between the walls for a sink. We will talk about what is possible.`);
    else for (const w of close) out.push(`The middle of the sink is ${inches(w.gap)} inches from the ${w.side} wall. The building code asks for ${SINK_TO_WALL}. We will talk about what is possible.`);
    if (fixedFronts(L).length) out.push(fixedText(L));
    if (L.split !== null) out.push("A vanity this wide comes in two pieces, so it fits in the elevator.");
    const apart = L.sinks.length > 1 ? L.sinks[1].x - L.sinks[0].x : 0;
    if (apart && apart < 36 && !(d.wallLeft && d.wallRight)) out.push(`The two sinks are ${inches(apart)} inches apart. The building code asks for ${SINK_TO_SINK}. If you have room for a wider vanity, 36 is more comfortable.`);
    if (!pipeZone(L).hidden) out.push(L.base ? "The pipe under the sink will show on the open bottom shelf." : "The pipe under the sink may show under the cabinet.");
    if (d.drain === "floor") out.push(`Your drain pipe comes from the floor. ${PIPE_WARNING}`);
  }
  if (d.piece !== "vanity") {
    if (isFlatMirror(d.cabinet)) out.push("The lighted mirror is flat. There is no storage behind it.", "The light around the mirror needs a power wire in the wall.");
    if (d.cabinet.mount === "recessed") out.push("We must open the wall to set the mirror cabinet into it. We check the studs when we measure.");
  }
  return out;
}

// ---------------------------------------------------------------- the sheet

export function shopSheet(d: VanityDesign): ShopSheet {
  const sections: Section[] = [];
  const notes: string[] = ["Field measure before cutting. Walls in old New York buildings are not square."];
  const vanity = d.piece !== "cabinet";
  const mirror = d.piece !== "vanity";
  const c = d.cabinet;
  const vanityTitle = `${d.qty > 1 ? `${d.qty} vanities` : "Vanity"} ${inches(d.width)} wide x ${inches(d.height)} high x ${inches(d.depth)} deep, ${lookText(d)}`;
  const flat = isFlatMirror(c);
  const mirrorTitle = flat ? `${c.qty > 1 ? `${c.qty} lighted mirrors` : "lighted mirror"} ${inches(c.width)} wide x ${inches(c.height)} high x ${inches(LED_THICK)} thick, no storage` : `${c.qty > 1 ? `${c.qty} mirror cabinets` : "mirror cabinet"} ${inches(c.width)} wide x ${inches(c.height)} high x ${inches(c.depth)} deep`;
  const title = vanity ? (mirror ? `${vanityTitle}, with ${mirrorTitle}` : vanityTitle) : cap(mirrorTitle);

  if (vanity) vanitySections(d, sections, notes);
  else sections.push({ title: "Finish", rows: finishRows(d) });
  if (mirror) mirrorSections(d, sections, notes);
  return { title, sections: sections.filter((s) => s.rows.length), notes };
}

function finishRows(d: VanityDesign): Row[] {
  const f = finishOf(d.finish);
  const rows: Row[] = [["Finish", f ? `${f.brand} ${f.name}, ${finishKind(d.finish)}` : `${d.finish} (not in our color list, ask the customer)`]];
  rows.push(["Maker's code", f?.code || "Not listed. Ask the supplier"]);
  rows.push(["Grain", d.grain === "across" ? "Side to side. One sheet runs across all fronts, no flipping" : "Up and down. Top and bottom fronts cut from one sheet, no flipping"]);
  return rows;
}

/** The same places the customer saw them. */
function handlePlace(d: VanityDesign, L: VanityLayout): string {
  const out: string[] = [];
  const drawers = L.fronts.filter((f) => f.kind !== "door");
  if (drawers.length) {
    if (d.handle === "edge") out.push("Drawer fronts: on the top edge, in the middle");
    else {
      const two = d.handle === "knob" ? [...new Set(drawers.map((f) => f.x1 - f.x0).filter((w) => w > 30).map((w) => inches(Math.round(w * 0.22 * 8) / 8)))] : [];
      out.push(`Drawer fronts: half way up, in the middle${two.length ? `. Where there are two, each ${two.join(" or ")} in from its end` : ""}`);
    }
  }
  if (L.fronts.length > drawers.length) out.push(d.handle === "edge" ? "Doors: on the free edge, top end 2 down from the top" : d.handle === "bar" ? "Doors: 1 3/4 in from the free edge, top end 2 down from the top" : "Doors: 1 3/4 in from the free edge, 2 5/8 down from the top");
  return out.join(". ");
}

function hardwareRows(d: VanityDesign, L: VanityLayout): Row[] {
  const metal = METAL[d.metal];
  const wide = (f: FrontPart) => f.x1 - f.x0;
  const count = (sizes: string[]) => [...new Set(sizes)].map((s) => `${sizes.filter((x) => x === s).length} at ${s}`).join(", ");
  const rows: Row[] = [];
  if (d.handle === "channel") rows.push(["Handles", "None. Finger channel above each row, 1 high and 1 clear behind the fronts, same finish"]);
  else if (d.handle === "push") rows.push(["Handles", "None. Push to open slides and hinges"]);
  else if (d.handle === "bar")
    rows.push(["Handles", `Bar pulls, 3/8 bar, ${metal}: ${count(L.fronts.map((f) => (f.kind === "door" ? "5 long, upright" : `${inches(wide(f) <= 24 ? 5 : wide(f) <= 36 ? 9 : 12.5)} long`)))}`]);
  else if (d.handle === "knob") rows.push(["Handles", `Knobs, 1 1/4, ${metal}: ${handleCount(d)} in all (two on a front over 30 wide)`]);
  else rows.push(["Handles", `Edge pulls, ${metal}: ${handleCount(d)} in all`]);
  if (d.handle === "bar" || d.handle === "knob" || d.handle === "edge") rows.push(["Where the handles go", handlePlace(d, L)]);
  rows.push(["Metal color", `${cap(metal)}, for the faucet and the pipes you can see too`]);
  return rows;
}

/** "2 drawers", "4 doors and 2 drawers", "1 drawer and 1 fixed front". Counted from the parts, not from the style's name. */
/** What it is, in a title: the real count, because "Two drawers" has one in a small size and three on the floor. */
export const lookText = (d: VanityDesign) => `${d.style === "stone-apron" ? "stone front, " : ""}${frontsText(d)}`;
export function frontsText(d: VanityDesign): string {
  const n = countFronts(d);
  const many = (k: number, one: string) => (k ? [`${k} ${one}${k > 1 ? "s" : ""}`] : []);
  return [...many(n.doors, "door"), ...many(n.drawers, "drawer"), ...many(n.fixedFronts, "fixed front")].join(" and ");
}

/** Rows for a cut list: the same name on one row, the same size counted together. */
function grouped(parts: Part[], note: (name: string) => string, which?: (p: Part) => string): Row[] {
  return [...new Set(parts.map((p) => p.name))].map((name): Row => {
    const sizes = new Map<string, number>();
    for (const p of parts.filter((q) => q.name === name)) {
      const k = `${size3(...p.size)}|${which?.(p) ?? ""}`;
      sizes.set(k, (sizes.get(k) ?? 0) + 1);
    }
    const text = [...sizes].map(([k, n]) => `${k.split("|")[0]}, ${pieces(n)}${k.split("|")[1]}`).join("; ");
    return [name, `${text}${note(name) ? `. ${note(name)}` : ""}`];
  });
}

/** The cut list, in the order the cabinet goes together. */
const PART_ORDER = [
  "Ends", "Uprights at the joint", "Uprights between fronts", "Uprights beside open shelves", "Bottom", "Panel over the bottom shelf", "Stiffener under the bottom",
  "Hanging rail, top", "Hanging rail, bottom", "Back", "Channel rails", "Front top rail", "Cleats for the fixed front", "Top of the open shelves", "Open shelves",
  "Toe kick", "Back board of the base", "Cross pieces in the base", "Frame boards", "Frame cross pieces", "Scribe strip", "Scribe strip at the toe kick",
];
/** What each part is for, and where it goes. */
function partRows(d: VanityDesign, L: VanityLayout): Row[] {
  const z = pipeZone(L);
  const channel = d.handle === "channel";
  const standing = L.toeKick > 0;
  const shows = Boolean(L.base || L.bays.length);
  const at = L.sinks.length > 1 ? "at each sink" : "at the sink";
  const cut = panelCut(L);
  const note: Record<string, string> = {
    Ends: `Finished face and front edge, flush with the fronts.${standing ? ` They run to the floor. Toe notch at the front, 3 deep x ${inches(L.toeKick)} high` : " Fronts go between them"}`,
    Bottom: `Between the ends.${L.base ? " Finished, flush with the front" : L.bays.length ? " Finished where the shelf is open, cut back 3/4 behind the fronts" : " The bottom fronts cover its edge"}`,
    "Hanging rail, top": `On edge behind the back, flush with the top: the back of the stone rests on it. No flat rail at the back, the faucet and the sink need that place.${railCut(L) > 0 ? ` Cut out of its lower edge ${PIPE_W} wide x ${inches(up8(railCut(L)))} high ${at}, for the pipes` : ""}`,
    "Hanging rail, bottom": "On edge behind the back, flush with the bottom",
    Back: `In front of the hanging rails. Hole for the pipes ${at}, ${PIPE_W} wide x ${inches(z.y1 - z.y0)} high, its lower edge ${inches(z.y0 - L.y0)} over the bottom of the cabinet${shows ? ". Finished where a shelf is open" : ""}`,
    "Panel over the bottom shelf": `Finished both sides.${L.bays.length ? " Flush at the open shelves, 3/4 back behind the fronts" : " The drawer fronts cover its edge"}${z.hidden ? "" : `. Cut out for the trap ${at}, ${cut.w} wide x ${inches(cut.d)} deep from the back`}`,
    "Stiffener under the bottom": "On edge under the bottom, 2 behind the front edge, same finish. It keeps the open shelf straight",
    "Toe kick": "Same finish. Set back 3",
    "Back board of the base": "Under the back of the bottom",
    "Cross pieces in the base": "Front to back under the bottom. None right under a sink",
    "Uprights at the joint": "Full height. Bolt the two together, 4 connector bolts",
    "Uprights between fronts": "Screwed through the back and the hanging rails",
    "Uprights beside open shelves": "Finished, flush with the front. Screwed through the back and the hanging rails",
    "Channel rails": "Same finish. One over each row, its face 1 behind the back of the fronts, 7/8 down behind them",
    "Front top rail": channel
      ? `On edge, glued and screwed behind the top channel rail.${d.sink === "undermount" ? ` Left out ${inches(bowlCut(L.sinks[0].w))} wide ${at}` : ""}`
      : `On edge, flush with the top, ${L.apron ? "3/4" : "1/8"} behind the fronts. The front of the stone rests on it`,
    "Cleats for the fixed front": "One on each side, 3/4 behind the face",
    "Top of the open shelves": "Finished",
    "Open shelves": "Finished",
    "Frame boards": `On edge on top of the cabinet. One against the wall, screwed to the studs: it is the wall cleat. One ${inches(2.25)} behind the face of the cabinet, on the ${channel ? "channel rail" : "front top rail"}`,
    "Frame cross pieces": "Front to back between the two boards: at both ends and on both sides of each sink",
    "Scribe strip": "Loose, same finish. Cut it 1 wide, trim it to the wall, then screw it from inside through the end, flush with the front",
    "Scribe strip at the toe kick": "The same, in line with the toe kick",
  };
  const halves = ["Bottom", "Hanging rail, top", "Hanging rail, bottom", "Back", "Panel over the bottom shelf", "Stiffener under the bottom", "Toe kick", "Back board of the base", "Frame boards"];
  const which = (p: Part) => (L.split === null || !halves.includes(p.name) ? "" : p.solids[0].x0 < L.split - 0.01 ? " for the left piece" : " for the right piece");
  const parts = vanityParts(d, L).sort((a, b) => PART_ORDER.indexOf(a.name) - PART_ORDER.indexOf(b.name));
  return grouped(parts, (name) => (note[name] ?? "").replace(/\.$/, ""), which);
}

function buildRows(d: VanityDesign, L: VanityLayout): Row[] {
  const rows: Row[] = [
    ["Fronts", `Inset: they go between the ends, flush with them. 1/8 gap at each end${L.openings.length > 1 || L.fronts.some((f) => f.kind === "door" && L.fronts.some((g) => g !== f && Math.abs(g.x0 - f.x1) < 0.2)) ? " and between two side by side" : ""}, ${d.handle === "channel" ? "1 over each row" : "1/8 over each row"}. ${L.openings.length > 1 ? "Side by side fronts meet in the middle of the upright" : L.base ? "The bottom edge is flush with the lower face of the shelf panel" : "The bottom edge is flush with the cabinet bottom"}`],
    ["Panels", "3/4, in the finish above, both faces: the customer saw the inside in this color too. Band every edge that shows, same color"],
    ["Wood nobody sees", "3/4 plywood. The back is a 1/4 panel in the finish above"],
  ];
  if (L.fronts.some((f) => f.box)) rows.push(["Drawer boxes", "5/8 birch plywood, clear coat. Bottom set up 1/2 for the undermount slides"]);
  return rows;
}

/** How each door sits at the side it hangs on. */
function hingeRows(d: VanityDesign, L: VanityLayout): Row[] {
  const doors = L.fronts.filter((f) => f.kind === "door");
  if (!doors.length) return [];
  const kind = (f: FrontPart) => {
    const edge = f.hinge === "left" ? f.x0 : f.x1;
    const u = L.uprights.find((q) => edge > q.x - L.t / 2 - 0.01 && edge < q.x + L.t / 2 + 0.01);
    return !u ? "inset, at an end" : u.joint ? "full overlay, at the joint" : "half overlay, at an upright";
  };
  const kinds = doors.map(kind);
  const rows: Row[] = [["Hinges", `Soft close${d.handle === "push" ? ", push to open" : ""}, 2 on each door, ${doors.length * 2} in all: ${[...new Set(kinds)].map((k) => `${kinds.filter((q) => q === k).length * 2} ${k}`).join("; ")}`]];
  const tight = d.handle === "bar" || d.handle === "knob" ? doors.filter((f) => (L.scribeLeft && f.hinge === "left" && f.x0 < L.cabX0 + 1) || (L.scribeRight && f.hinge === "right" && f.x1 > L.cabX1 - 1)) : [];
  if (tight.length) rows.push(["Door beside a wall", "Hinge with an 85 degree stop, so the handle does not hit the wall"]);
  rows.push(["Shelf inside", "None. The sink and its pipes take the room"]);
  return rows;
}

function faucetRows(d: VanityDesign, L: VanityLayout): Row[] {
  if (d.faucet === "deck") return [["Faucet", "On the stone, one hole"]];
  const rim = L.counterTop + (d.sink === "vessel" ? VESSEL_H : 0);
  const out = L.drain.fromWall;
  return [
    ["Faucet", "On the wall. The plumber checks these numbers with the faucet sheet"],
    ["Spout height", `${inches(rim + 4)} to ${inches(rim + 6)} above the floor, that is 4 to 6 over the ${d.sink === "vessel" ? "rim of the bowl" : "stone"}`],
    ["Spout reach", `${inches(up16(out - 2))} to ${inches(down16(out + 2))} out from the finished wall. The drain is at ${inches(out)}`],
  ];
}

const weightOf = (L: VanityLayout) => Math.round(((stoneFeet(L) + sinkFeet(L)) * STONE_LB + L.W * 3.5 + 30 * L.sinks.length) / 10) * 10;

function wallRows(d: VanityDesign, L: VanityLayout): Row[] {
  const z = pipeZone(L);
  const { H, y0, y1 } = L;
  // boards that catch both hanging rails, whatever the height of the cabinet
  const [size, from, deep] = L.apron ? ["2x10", y1 + 4.625, 9.25] : H <= 11 ? ["2x12", y1, 11.25] : H < 13.5 ? ["2x8", y1, 7.25] : ["2x10", y1, 9.25];
  const open = (a: number, b: number) => (d.faucet === "wall" || (z.y1 > a + 0.25 && z.y0 < b - 0.25) ? `. Leave it open ${PIPE_W} wide ${L.sinks.length > 1 ? "at each sink" : "at the sink"} for the pipes` : "");
  const rows: Row[] = [["Blocking at the top", `${size} flat in the wall, full width, from ${inches(from)} down to ${inches(from - deep)} above the floor${open(from - deep, from)}`]];
  if (L.apron || H > 11) rows.push(["Blocking at the bottom", `2x6 flat in the wall, full width, centered ${inches(y0 + 1.5)} above the floor, behind the bottom rail`]);
  rows.push(["Screws", `5/16 x 3 lags with washers, through the back and both hanging rails, 3 1/2 long over tile. Top rail: one every 12, 4 or more${L.split !== null ? " in each piece" : ""}${railCut(L) > 0 ? ", 2 of them on each side of every pipe cut" : ""}. Bottom rail: one every 16, 2 or more${L.split !== null ? " in each piece" : ""}. Never drywall anchors`]);
  rows.push(["Weight to hold", `About ${weightOf(L)} lb with stone, sink and full drawers`]);
  return rows;
}

const floorRows = (L: VanityLayout): Row[] => [
  ["Setting", "Take the wall baseboard off behind it. Level and shim under the ends and the base, then screw the top hanging rail to the studs"],
  ["Weight", `About ${weightOf(L)} lb with stone, sink and full drawers`],
];

function vanitySections(d: VanityDesign, sections: Section[], notes: string[]) {
  const L = layoutVanity(d);
  const { W, H, D, t } = L;
  const z = pipeZone(L);
  const boxes = shopBoxes(L);
  const names = frontNames(L);
  const sinksAt = L.sinks.map((s) => inches(fromLeft(L, s.x))).join(" and ");
  const box = L.cabX1 - L.cabX0;
  const walls = [L.scribeLeft ? "left" : "", L.scribeRight ? "right" : ""].filter(Boolean);

  // overall
  const overall: Row[] = [];
  if (walls.length) overall.push(["Space the customer gave", `${inches(W)} wide. The price is for this width`]);
  overall.push(["Cabinet", `${inches(box)} wide x ${inches(H)} high x ${inches(D)} deep, fronts included, without the stone`]);
  if (walls.length) overall.push(["Scribe strips", `${inches(L.scribeLeft || L.scribeRight)} wide at the ${walls.join(" and the ")} wall, loose. ${[L.scribeLeft, box, L.scribeRight].filter(Boolean).map(inches).join(" + ")} = ${inches(W)}`]);
  overall.push(
    ["Quantity", d.qty > 1 ? `${d.qty}. Everything below is for one` : "1"],
    ["Style", styleOf(d.style).name],
    ["On the front", frontsText(d)],
    ["Base", d.mount === "standing" ? `${MOUNT.standing}. Toe kick ${inches(L.toeKick)} high, set back 3` : MOUNT.floating],
    ["Left end", d.wallLeft ? "Against a wall" : `${NOT_MARKED} Made as a finished end`],
    ["Right end", d.wallRight ? "Against a wall" : `${NOT_MARKED} Made as a finished end`],
  );
  if (L.bays.length) overall.push(["Open shelves", `${cap(WHERE[d.shelf])}, ${inches(d.shelfWidth)} clear`]);
  if (L.base) overall.push(["Open shelf at the bottom", `${inches(L.base.y1 - L.base.y0)} clear, full width`]);
  if (L.split !== null) overall.push(["Two pieces", `Left piece ${inches(fromLeft(L, L.split))} wide, right piece ${inches(L.cabX1 - L.split)} wide. Two uprights meet there, held with 4 connector bolts`]);
  sections.push({ title: "Overall", rows: overall });

  // heights
  const heights: Row[] = [];
  if (d.sink === "vessel") heights.push(["Rim of the bowl", `About ${inches(L.counterTop + VESSEL_H)}`]);
  heights.push(["Top of the stone", inches(L.counterTop)], ["Top of the cabinet", inches(L.y1)], ["Bottom of the cabinet", inches(L.y0)]);
  if (L.toeKick) heights.push(["Toe kick", `0 to ${inches(L.toeKick)}`]);
  else heights.push(["Clear under the cabinet", inches(down16(L.y0))]);
  sections.push({ title: "Heights above the finished floor", rows: heights });

  sections.push({ title: "Finish and hardware", rows: [...finishRows(d), ...hardwareRows(d, L)] });
  sections.push({ title: "How it is built (shop standard)", rows: buildRows(d, L) });

  // fronts, the same ones together
  const groups = new Map<string, { label: string; text: string; bottom: string; n: number }>();
  for (const f of L.fronts) {
    const size = `${fits(f.x1 - f.x0)} x ${fits(f.y1 - f.y0)}`;
    const rows = L.fronts.filter((g) => g.kind !== "door").reduce((n, g) => Math.max(n, g.row), 0) + 1;
    const row = f.kind === "door" ? `Door, hinge ${f.hinge}` : `${rows === 1 ? "" : f.row === 0 ? "Top " : f.row === rows - 1 ? "Bottom " : "Middle "}${f.kind === "fixed" ? "fixed front" : "drawer front"}`;
    const k = `${row}|${size}|${inches(f.y0)}`;
    const g = groups.get(k);
    if (g) g.n++;
    else groups.set(k, { label: cap(row), text: size, bottom: inches(f.y0), n: 1 });
  }
  sections.push({ title: "Fronts (width x height)", rows: [...groups.values()].map((g): Row => [g.label, `${g.text}, ${pieces(g.n)}, bottom edge ${g.bottom} above the floor`]) });

  sections.push({ title: "Cabinet parts to cut", rows: partRows(d, L) });

  // drawer boxes
  const list: Row[] = [];
  for (const b of boxes) {
    const w = b.x1 - b.x0;
    list.push([b.name, `Box ${fits(w)} wide x ${fits(b.y1 - b.y0)} high x ${inches(b.length)} long outside, 5/8 sides, ${w >= 36 ? "1/2 bottom, side stabilizer, 100 lb slides" : "1/4 bottom"}. It sits ${inches(b.y0 - b.front.y0)} over the lower edge of its front${b.cuts.length ? "" : ". No cut"}`.trim()]);
    for (const k of b.cuts) {
      const pockets = [k.x0 - b.x0, b.x1 - k.x1].map((v) => v - 1.25);
      const corner = pockets.findIndex((v) => v < 0);
      const strip = b.length - k.d;
      list.push([
        `${b.name}, cut`,
        corner >= 0
          ? `Back ${corner ? "right" : "left"} corner cut out around the trap, ${fits(k.x1 - k.x0)} wide x ${inches(k.d)} deep`
          : `U around the ${k.around}, ${inches(k.x1 - k.x0)} wide x ${inches(k.d)} deep, open at the back, center ${inches(fromLeft(L, k.sink))} from the left end. Strip left in front ${fits(strip)}. Pockets ${fits(pockets[0])} and ${fits(pockets[1])}`,
      ]);
    }
  }
  for (const f of fixedFronts(L)) list.push([names.get(f) ?? "Fixed front", "No drawer. The sink is behind it. Screw it from inside to its two cleats"]);
  if (boxes.length) {
    const lengths = [...new Set(boxes.map((b) => b.length))].sort((a, b) => b - a);
    list.push(["Slides", `${lengths.map((l) => `${inches(l)} long, ${boxes.filter((b) => b.length === l).length} pair`).join("; ")}. Undermount, ${d.handle === "push" ? "push to open" : "soft close"} (Blum 563H sizes)`]);
  }
  list.push(...hingeRows(d, L));
  if (drainOnUpright(L)) list.push(["CHECK BEFORE CUTTING", `The drain lands on an upright. Ask the stone shop to move the drain over the middle of a drawer, or cut the upright back around the trap`]);
  sections.push({ title: "Drawers and doors", rows: list });

  // sink
  const s0 = L.sinks[0];
  sections.push({
    title: "Sink and faucet",
    rows: [
      ["Sink", d.sink === "vessel" ? `Bowl on top of the stone, about ${inches(s0.w)} across x ${VESSEL_H} high` : d.sink === "stone" ? `Cut into the stone, ${fits(s0.w)} x ${inches(s0.d)} inside` : `Undermount, drawn for a bowl ${inches(s0.w)} x ${inches(s0.d)} inside, ${inches(s0.h)} high`],
      ["Model", d.sink === "stone" ? "Made by the stone shop" : "To confirm with the customer"],
      [L.sinks.length > 1 ? "Sink centers" : "Sink center", `${sinksAt} from the left end of the cabinet`],
      ...faucetRows(d, L),
    ],
  });

  // pipes
  const pipes: Row[] = [["Drain pipe", `${drainAnswer(d)}${d.drain === "unsure" ? ". Everything here is drawn for a pipe in the wall" : ""}`]];
  const zone = `${inches(up16(Math.min(z.low, z.high)))} to ${inches(down16(z.high))} above the floor`;
  pipes.push(["Drain center, allowed", z.hidden ? zone : `${inches(down16(z.high))} above the floor or lower. The trap shows ${L.base ? "on the open shelf" : "under the cabinet"}`]);
  pipes.push(["Drain center, best", `${inches(z.at)} above the floor${boxes.some((b) => b.cuts.length) ? ". The drawer cuts are made for this height" : ""}`]);
  pipes.push(["Drain out from the wall, at the sink", inches(z.fromWall)]);
  pipes.push(["Hot and cold", `${VALVES} each side of the drain, ${inches(z.water)} above the floor${z.water > z.at ? ". That is over the shelf panel, not in it" : ""}`]);
  pipes.push(["Side to side", plumb(L)]);
  pipes.push(["Keep all pipes", `Inside ${PIPE_W} wide, centered on the sink, and ${VALVES} or less out from the wall`]);
  pipes.push(["Trap", `1 1/4 P-trap. Lowest point ${inches(z.trapBottom)} above the floor`]);
  sections.push({ title: "Pipes, for the plumber", rows: pipes });

  stoneSection(d, L, sections);

  sections.push(d.mount === "floating" ? { title: "On the wall", rows: wallRows(d, L) } : { title: "On the floor", rows: floorRows(L) });

  // notes that apply
  if (walls.length) notes.push(`The space is ${inches(W)} and the cabinet ${inches(box)}: a loose 1/2 scribe strip goes at the ${walls.join(" and the ")} wall. Cut the stone from a template after the cabinet is set.`);
  if (L.split !== null) notes.push(`Over ${TWO_PIECES_OVER} wide: built in two pieces. Check the elevator and the stairs for the stone too.`);
  notes.push("P-trap only. No S-trap or bottle trap (NYC PC 1002.3).");
  if (d.drain === "floor") notes.push("Drain from the floor: do not cut until the plumber confirms how the P-trap connects.");
  if (d.drain === "unsure") notes.push(`Drain pipe NOT ASKED: check at the measure before cutting the ${doorsAtSink(d.style) ? "back" : "drawers"}.`);
  if (boxes.some((b) => b.cuts.length)) notes.push("Sink drawers must lift out so the trap can be reached (PC 405.8).");
  if (boxes.some((b) => b.cuts.some((k) => k.around === "bowl"))) notes.push("The cut is for a straight sided bowl. Cut only after the real sink sheet arrives.");
  if (fixedFronts(L).length) notes.push(fixedText(L));
  if (!z.hidden) notes.push(L.base ? "The trap hangs down onto the open bottom shelf. Cut the panel over the shelf for it and use a finished metal trap. Tell the customer." : "The trap shows under the cabinet. Tell the customer.");
  for (const w of closeWalls(d, L)) notes.push(`Sink center is ${inches(w.gap)} from the ${w.side} wall. Code asks for ${SINK_TO_WALL} (PC 405.3.1).${d.wallLeft && d.wallRight && W < 2 * SINK_TO_WALL ? ` ${inches(W)} between two walls can not meet it.` : ""} DO NOT BUILD before the office answers.`);
  notes.push("21 inches clear in front of the sink, 30 is better (PC 405.3.1).");
  if (d.sink !== "undermount") notes.push("Sink without an overflow: open grid drain, no stopper (PC 416.3). Plumber to confirm the trap size.");
}

/** Square feet of 3 cm stone: the top, and for a stone front its face and open ends too. Without the sinks. */
function stoneFeet(L: VanityLayout): number {
  const w = L.W + L.overLeft + L.overRight;
  const dp = L.D + L.overFront;
  const ends = (L.overLeft ? 1 : 0) + (L.overRight ? 1 : 0);
  return (w * dp + (L.apron ? w * APRON_T + ends * dp * APRON_T : 0)) / 144;
}
/** The bottom and four walls of the sinks that the stone shop makes from the same slab. */
function sinkFeet(L: VanityLayout): number {
  if (!L.apron) return 0;
  const [deep, wall] = [4.9, 2 * 1.1875];
  return L.sinks.reduce((n, s) => n + ((s.w + wall) * (s.d + wall) + 2 * (s.w + wall) * deep + 2 * s.d * deep) / 144, 0);
}

function stoneSection(d: VanityDesign, L: VanityLayout, sections: Section[]) {
  const w = L.W + L.overLeft + L.overRight;
  const dp = L.D + L.overFront;
  const ends = [L.overLeft ? "left end" : "", L.overRight ? "right end" : ""].filter(Boolean);
  const centers = L.sinks.map((s) => inches(s.x + L.W / 2 + L.overLeft)).join(" and ");
  const rows: Row[] = [["Stone", d.counter === OWN_TOP ? "The customer brings their own top" : stoneOf(d.counter) ? `Raphael Stone ${stoneName(d.counter)}` : `${d.counter} (not in our stone list, ask the customer)`]];
  rows.push(["Top", `${inches(w)} x ${inches(dp)} x 1 3/16`]);
  if (L.apron) {
    rows.push(["Stone front", `${inches(w)} x ${inches(APRON_T)}, mitred to the top`]);
    if (ends.length) rows.push(["Stone ends", `${inches(dp)} x ${inches(APRON_T)}, ${pieces(ends.length)}, mitred`]);
  }
  rows.push(["Square feet", L.apron ? `${(stoneFeet(L) + sinkFeet(L)).toFixed(2)}: ${stoneFeet(L).toFixed(2)} for the top, front and ends, ${sinkFeet(L).toFixed(2)} for the sink${L.sinks.length > 1 ? "s" : ""}` : `${stoneFeet(L).toFixed(2)}${d.sink === "vessel" ? "" : ", without the backsplash"}`]);
  rows.push(["Past the cabinet", `Front ${inches(L.overFront)}, left ${L.scribeLeft ? "to the wall" : inches(L.overLeft)}, right ${L.scribeRight ? "to the wall" : inches(L.overRight)}`]);
  if (L.scribeLeft || L.scribeRight) rows.push(["At the walls", "Cut from a template, after the cabinet is set"]);
  const s = L.sinks[0];
  const hole = d.sink === "vessel" ? "1 3/4 round drain hole" : d.sink === "stone" ? `Sink ${fits(s.w)} x ${inches(s.d)}, 1 3/4 round drain hole` : `${inches(s.w)} x ${inches(s.d)}, from the real sink template`;
  rows.push([L.sinks.length > 1 ? "Cutouts" : "Cutout", `${hole}${L.sinks.length > 1 ? `, ${L.sinks.length} of them` : ""}`]);
  rows.push([L.sinks.length > 1 ? "Cutout centers" : "Cutout center", `${centers} from the left end of the stone, ${inches(s.z)} out from the wall`]);
  rows.push(["Faucet holes", d.faucet === "wall" ? "None. The faucet is on the wall" : `${L.sinks.length}, 1 3/8 round, 2 1/4 out from the wall, in line with the sink`]);
  if (d.sink !== "vessel" && !L.apron) rows.push(["Backsplash", `${inches(w)} x ${SPLASH_H} x 3/4`]);
  rows.push(["Polished edges", ["Front", ...ends].join(", ")]);
  sections.push({ title: "Stone", rows });
}

function mirrorSections(d: VanityDesign, sections: Section[], notes: string[]) {
  const c = d.cabinet;
  const M = layoutCabinet(c);
  const where: Row = ["Height on the wall", d.piece === "set" ? "Bottom 8 to 10 above the stone, over the faucet. Confirm at the measure" : "Top 72 to 76 above the floor is usual. Confirm at the measure"];
  const quantity: Row = ["Quantity", c.qty > 1 ? `${c.qty}. Sizes are for one` : "1"];
  if (M.led) {
    const feet = (2 * (c.width - 2 + c.height - 2)) / 12;
    const watts = [30, 60, 100, 150].find((w) => w >= feet * 4.4 * 1.25) ?? 150;
    const weight = Math.ceil(((c.width * c.height) / 144) * 5.8 * 1.15 / 5) * 5;
    sections.push({
      title: "Lighted mirror, flat, no storage",
      rows: [
        ["CONFIRM WITH THE OFFICE", "Flat lighted mirror, as written here, or a cabinet with shelves? Get the answer before you order or cut"],
        ["Size", `${inches(c.width)} wide x ${inches(c.height)} high`],
        quantity,
        ["Thickness", `${inches(LED_THICK)} in all: 1/4 mirror, 3/4 panel behind it, 3/4 of room on the wall for the light and the wires`],
        ["Mirror", `1/4 thick, ${inches(c.width)} x ${inches(c.height)}, 1 piece, polished edges, safety backing`],
        ["Panel behind it", `${inches(c.width - 2)} x ${inches(c.height - 2)} x 3/4, 1 piece, in the finish above`],
        ["Light strip", `LED, 24 volt, for damp places. About ${inches(Math.ceil(feet * 2) / 2)} feet, on the back of the panel, all four sides`],
        ["Power supply", `24 volt, ${watts} watts or more, UL listed. It does not fit behind the mirror: put it where it can be reached`],
        ["Power", "Hard-wired by a licensed electrician, on a wall switch. No cord, no plug"],
        ["Hangs on", `A 3/4 plywood cleat, ${inches(c.width - 8)} x 3, in two halves cut at 45 degrees. Lower half to studs or blocking, 4 screws, 1/4 x 3`],
        ["Weight", `About ${weight} lb`],
        where,
      ],
    });
    notes.push("Lighted mirror: power wire in the wall before the mirror goes up. Electrician to run it.");
    return;
  }
  const parts = mirrorParts(c, M);
  const rows: Row[] = [["Size", `${inches(c.width)} wide x ${inches(c.height)} high x ${inches(c.depth)} deep, doors included`], quantity, ["Style", CABINET[c.style]], ["Mount", c.mount === "recessed" ? "Set into the wall" : "On the wall surface"]];
  if (c.mount === "recessed") rows.push(["Hole in the wall", `${inches(c.width + 0.5)} x ${inches(c.height + 0.5)}, ${inches(c.depth - M.proud)} deep. The cabinet stands out ${inches(M.proud)}. Caulk the 1/4 gap`]);
  rows.push(["Panels", "3/4, in the finish above, both faces. Band every edge that shows"]);
  const notesFor: Record<string, string> = {
    Back: "Glued and screwed all around. The cabinet hangs on it",
    Uprights: "Flush with the front",
    "Shelves behind the doors": "On pins, 3 hole positions each",
  };
  rows.push(...grouped(parts, (name) => notesFor[name] ?? ""));
  const doors = M.doors;
  const size = (r: { x0: number; x1: number; y0: number; y1: number }) => `${fits(r.x1 - r.x0)} x ${fits(r.y1 - r.y0)}`;
  const perDoor = doors[0].y1 - doors[0].y0 > 36 ? 3 : 2;
  rows.push(["Mirror doors", `${[...new Set(doors.map(size))].map((q) => `${q}, ${pieces(doors.filter((m) => size(m) === q).length)}`).join("; ")}. Inset, 1/8 gap all around each door. 5/8 panel with 1/8 mirror glued on, 3/4 thick in all`]);
  rows.push(["Hinges", `Inset, soft close, for a 3/4 door, ${perDoor} on each door, ${doors.length * perDoor} in all. Hinge side from the left: ${doors.map((m) => m.hinge).join(", ")}`]);
  rows.push(["Opening the doors", "Push latch, no handle on the mirror"]);
  const bays = M.bays.filter((b) => b.shelves.length);
  if (bays.length) rows.push([`Open shelves ${WHERE[c.shelf]}`, `Opening ${size(bays[0])}${bays.length > 1 ? " on each side" : ""}`]);
  const low = M.bays.find((b) => !b.shelves.length);
  if (low) rows.push(["Open shelf at the bottom", `Opening ${size(low)}`]);
  const feet = (c.width * c.height) / 144;
  const weight = Math.ceil((feet * 5.5 + ((c.width + c.height) * c.depth) / 29 + (c.width / 12) * 12) / 10) * 10;
  const screws = Math.max(4, 2 * Math.ceil(c.width / 16));
  rows.push(["Screws", `${screws}, 1/4 x 3, with washers, through the 1/2 back into studs or blocking: half near the top, half near the bottom. Never drywall anchors`]);
  if (c.mount === "surface") rows.push(["Blocking", "2x6 flat in the wall behind the top and the bottom edge, full width, where there are no studs"]);
  rows.push(["Weight to hold", `About ${weight} lb, full`]);
  rows.push(where);
  sections.push({ title: "Mirror cabinet", rows });
  if (c.mount === "recessed") notes.push("Recessed mirror cabinet: a stud bay is 14 1/2 clear, so a wider one means cutting and framing studs. A 3 5/8 stud wall holds 3 1/2 to 4 deep, the rest stands out. Check for pipes in the wall.");
}

/** The sheet as plain text, for the email and the file. */
export function shopText(d: VanityDesign, price: Price, link: string, note = ""): string {
  const s = shopSheet(d);
  const out: string[] = [s.title.toUpperCase(), "All sizes in inches.", ""];
  out.push("PRICE SHOWN TO THE CUSTOMER");
  for (const l of price.lines) out.push(`  ${l.label}${l.note ? ` (${l.note})` : ""}: ${dollars(l.amount)}`);
  out.push(`  Total: ${dollars(price.total)}. ${note || notInPrice(d.piece)}`, "");
  if (link) out.push("DESIGN LINK", `  ${link}`, "");
  for (const sec of s.sections) {
    out.push(sec.title.toUpperCase());
    for (const [label, value] of sec.rows) out.push(`  ${label}: ${value}`);
    out.push("");
  }
  out.push("NOTES");
  for (const n of s.notes) out.push(`  - ${n}`);
  const told = checks(d);
  if (told.length) out.push("", "THE CUSTOMER WAS TOLD", ...told.map((n) => `  - ${n}`));
  return out.join("\n");
}
