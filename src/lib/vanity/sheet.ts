// The build sheet for the shop, its plain text, and the short warnings a customer sees.
// Every size comes from layoutVanity(), so the sheet, the drawings and the 3D describe one vanity.
// Shop rules: Blum 563H slides, Kohler K-20000 bowl, 1 1/4 in P-trap, 2022 NYC Plumbing Code.
import { layoutCabinet } from "./cabinet";
import { OWN_TOP, finishOf, stoneName, stoneOf } from "./catalog";
import { layoutVanity } from "./layout";
import { dollars, inches, type Price } from "./price";
import { APRON_T, SINK_TO_WALL, VESSEL_H, styleOf } from "./rules";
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

/** Over this a cabinet does not go in an elevator in one piece. */
export const TWO_PIECES_OVER = 84;
const TRAP_DROP = 5.3; // drain center to the lowest point of the trap
const TRAP_CUT = 6;
const VALVES = 4; // kept free behind a drawer box under a sink
const SLIDE_LENGTHS = [21, 18, 15, 12, 9];
const BACK = 0.75; // 1/4 back and the 1/2 hanging rail behind it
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

export interface PipeZone {
  /** Drain center out from the finished wall. */
  fromWall: number;
  /** Lowest and highest drain center above the floor, and the height to aim for. */
  low: number;
  high: number;
  at: number;
  trapBottom: number;
  /** The trap stays inside the cabinet, over its bottom. */
  hidden: boolean;
}

/** Where the drain may come out of the wall. With an open shelf at the bottom, the trap has to stay over that shelf. */
export function pipeZone(L: VanityLayout): PipeZone {
  const deck = (L.base ? L.base.y1 : L.y0) + L.t;
  const { fromWall, high } = L.drain;
  const low = Math.max(L.drain.low, deck + TRAP_DROP + 0.25);
  const at = Math.min(high, Math.max(Math.min(low, high), L.drain.at));
  return { fromWall, low, high, at, trapBottom: at - TRAP_DROP, hidden: at - TRAP_DROP >= deck - 0.01 };
}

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
      length = SLIDE_LENGTHS.find((l) => l <= b.length && L.D - L.t - l >= VALVES) ?? 9;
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
const CABINET = { "framed-shelf": "Framed, with open shelves", framed: "Framed", led: "Mirror with light" } as const;
const WHERE = { none: "", left: "on the left", right: "on the right", both: "on both sides", middle: "in the middle" } as const;

const PIPE_WARNING = "We will check this with your plumber. New York City does not allow S-traps.";

/** What the drain question was answered with. */
export function drainAnswer(d: Pick<VanityDesign, "drain">): string {
  return d.drain === "wall" ? "Comes out of the wall" : d.drain === "floor" ? "COMES UP FROM THE FLOOR. Check with the plumber before cutting" : "PIPE NOT CONFIRMED. Ask before cutting";
}

const size3 = (w: number, h: number, t: string) => `${fits(w)} x ${fits(h)} x ${t}`;
const fromLeft = (L: VanityLayout, x: number) => x + L.W / 2;
const fixedFronts = (L: VanityLayout) => L.fronts.filter((f) => f.kind === "fixed");
const fixedText = (L: VanityLayout) => {
  const n = fixedFronts(L).length;
  const top = Math.max(0, ...L.fronts.map((f) => f.row)) > 0 ? "top " : "";
  return n > 1 ? `The ${n} ${top}fronts under the sinks are fixed on this size. The sinks are behind them.` : `The ${top}front is fixed on this size. The sink is behind it.`;
};
/** Where a wide vanity comes apart: the upright nearest the middle. */
function splitAt(L: VanityLayout): number | null {
  if (L.W <= TWO_PIECES_OVER || !L.dividers.length) return null;
  return fromLeft(L, [...L.dividers].sort((a, b) => Math.abs(a) - Math.abs(b))[0]);
}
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
    for (const w of closeWalls(d, L))
      out.push(`The middle of the sink is ${inches(w.gap)} inches from the ${w.side} wall. New York City code asks for ${SINK_TO_WALL}. We will fix this with you before we build.`);
    if (fixedFronts(L).length) out.push(fixedText(L));
    if (L.W > TWO_PIECES_OVER) out.push("A vanity this wide comes in two pieces, so it fits in the elevator.");
    if (!pipeZone(L).hidden) out.push(L.base ? "The pipe under the sink will show on the open bottom shelf." : "The pipe under the sink may show under the cabinet.");
    if (d.drain === "floor") out.push(`Your drain pipe comes from the floor. ${PIPE_WARNING}`);
  }
  if (d.piece !== "vanity") {
    if (d.cabinet.style === "led") out.push("The light around the mirror needs a power wire in the wall.");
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
  const vanityTitle = `${d.qty > 1 ? `${d.qty} vanities` : "Vanity"} ${inches(d.width)} wide x ${inches(d.height)} high x ${inches(d.depth)} deep, ${styleOf(d.style).name.toLowerCase()}`;
  const mirrorTitle = `${c.qty > 1 ? `${c.qty} mirror cabinets` : "mirror cabinet"} ${inches(c.width)} wide x ${inches(c.height)} high x ${inches(c.depth)} deep`;
  const title = vanity ? (mirror ? `${vanityTitle}, with ${mirrorTitle}` : vanityTitle) : cap(mirrorTitle);

  if (vanity) vanitySections(d, sections, notes);
  else sections.push({ title: "Finish", rows: finishRows(d) });
  if (mirror) mirrorSections(d, sections, notes);
  return { title, sections: sections.filter((s) => s.rows.length), notes };
}

function finishRows(d: VanityDesign): Row[] {
  const f = finishOf(d.finish);
  const rows: Row[] = [["Finish", f ? `${f.brand} ${f.name}${f.real ? ", real wood veneer" : ""}` : `${d.finish} (not in our color list, ask the customer)`]];
  rows.push(["Maker's code", f?.code || "Not listed. Ask the supplier"]);
  rows.push(["Grain", d.grain === "across" ? "Side to side. One sheet runs across all fronts, no flipping" : "Up and down. Top and bottom fronts cut from one sheet, no flipping"]);
  return rows;
}

function hardwareRows(d: VanityDesign, L: VanityLayout): Row[] {
  const metal = METAL[d.metal];
  const wide = (f: FrontPart) => f.x1 - f.x0;
  const count = (sizes: string[]) => [...new Set(sizes)].map((s) => `${sizes.filter((x) => x === s).length} at ${s}`).join(", ");
  const rows: Row[] = [];
  if (d.handle === "channel") rows.push(["Handles", "None. Finger channel 1 high x 1 deep above each row, same finish"]);
  else if (d.handle === "push") rows.push(["Handles", "None. Push to open slides and hinges"]);
  else if (d.handle === "bar")
    rows.push(["Handles", `Bar pulls, 3/8 bar, ${metal}: ${count(L.fronts.map((f) => (f.kind === "door" ? "5 long, upright" : `${inches(wide(f) <= 24 ? 5 : wide(f) <= 36 ? 9 : 12.5)} long`)))}`]);
  else if (d.handle === "knob") rows.push(["Handles", `Knobs, 1 1/4, ${metal}: ${L.fronts.reduce((n, f) => n + (f.kind !== "door" && wide(f) > 30 ? 2 : 1), 0)} in all (two on a front over 30 wide)`]);
  else rows.push(["Handles", `Edge pulls, ${metal}: ${L.fronts.length} in all`]);
  rows.push(["Metal color", `${cap(metal)}, for the faucet and the pipes you can see too`]);
  return rows;
}

function vanitySections(d: VanityDesign, sections: Section[], notes: string[]) {
  const L = layoutVanity(d);
  const { W, H, D, t } = L;
  const z = pipeZone(L);
  const boxes = shopBoxes(L);
  const names = frontNames(L);
  const split = splitAt(L);
  const inner = W - 2 * t;
  const sinksAt = L.sinks.map((s) => inches(fromLeft(L, s.x))).join(" and ");

  // overall
  const overall: Row[] = [
    ["Cabinet", `${inches(W)} wide x ${inches(H)} high x ${inches(D)} deep, fronts included, without the stone`],
    ["Quantity", d.qty > 1 ? `${d.qty}. Everything below is for one` : "1"],
    ["Style", styleOf(d.style).name],
    ["Base", d.mount === "standing" ? `${MOUNT.standing}. Toe kick ${inches(L.toeKick)} high, set back 3` : MOUNT.floating],
    ["Left end", d.wallLeft ? "Against a wall" : "Open. Finished end panel"],
    ["Right end", d.wallRight ? "Against a wall" : "Open. Finished end panel"],
  ];
  if (L.bays.length) overall.push(["Open shelves", `${cap(WHERE[d.shelf])}, ${inches(d.shelfWidth)} clear`]);
  if (L.base) overall.push(["Open shelf at the bottom", `${inches(L.base.y1 - L.base.y0)} clear, full width`]);
  if (W > TWO_PIECES_OVER) overall.push(["Two pieces", split === null ? "Built in two pieces" : `Built in two pieces, joined at the upright ${inches(split)} from the left end`]);
  sections.push({ title: "Overall", rows: overall });

  // heights
  const heights: Row[] = [];
  if (d.sink === "vessel") heights.push(["Rim of the bowl", `About ${inches(L.counterTop + VESSEL_H)}`]);
  heights.push(["Top of the stone", inches(L.counterTop)], ["Top of the cabinet", inches(L.y1)], ["Bottom of the cabinet", inches(L.y0)]);
  if (L.toeKick) heights.push(["Toe kick", `0 to ${inches(L.toeKick)}`]);
  else heights.push(["Clear under the cabinet", inches(down16(L.y0))]);
  sections.push({ title: "Heights above the finished floor", rows: heights });

  sections.push({ title: "Finish and hardware", rows: [...finishRows(d), ...hardwareRows(d, L)] });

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

  // parts
  const open = Boolean(L.base || L.bays.length);
  const nextToBay = (x: number) => L.bays.some((b) => Math.abs(b.x0 - x - t / 2) < 0.01 || Math.abs(b.x1 - x + t / 2) < 0.01);
  const uprightH = L.base ? L.y1 - t - (L.base.y1 + t) : H - 2 * t;
  const plain = L.dividers.filter((x) => !nextToBay(x)).length;
  const seen = L.dividers.length - plain;
  const parts: Row[] = [
    ["Ends", `${size3(D, H, "3/4")}, 2 pieces. Finished face and front edge, flush with the fronts`],
    ["Bottom", `${size3(inner, open ? D - BACK : D - t - BACK, "3/4")}, 1 piece${open ? ". Finished where the shelf is open, cut back 3/4 behind the fronts" : ""}`],
    ["Top rails", `${size3(inner, 4, "3/4")}, 2 pieces, flat, front and back`],
    ["Hanging rail", `${size3(inner, 5, "1/2")}, 1 piece, behind the back, screwed to the ends and the top rail`],
    ["Back", `${size3(inner, H, "1/4")}, 1 piece${open ? ". Finished where the shelf is open" : ""}`],
  ];
  if (plain) parts.push(["Uprights between fronts", `${size3(D - t - BACK, uprightH, "3/4")}, ${pieces(plain)}`]);
  if (seen) parts.push(["Uprights beside open shelves", `${size3(D - BACK, uprightH, "3/4")}, ${pieces(seen)}, finished`]);
  if (L.base) parts.push(["Panel over the bottom shelf", `${size3(inner, D - BACK, "3/4")}, 1 piece, finished both sides`]);
  for (const [i, b] of L.bays.entries()) {
    const same = L.bays.length > 1;
    parts.push([`Open shelves${same ? (i ? ", second" : ", first") : ""}`, `${size3(b.x1 - b.x0, D - BACK - 0.375, "3/4")}, ${pieces(b.shelves.length)}. Opening ${fits(b.x1 - b.x0)} x ${fits(b.y1 - b.y0)}`]);
  }
  if (L.toeKick) parts.push(["Toe kick", `${size3(inner, L.toeKick, "3/4")}, 1 piece, same finish`]);
  sections.push({ title: "Cabinet parts to cut", rows: parts });

  // drawer boxes
  const list: Row[] = [];
  for (const b of boxes) {
    const w = b.x1 - b.x0;
    list.push([b.name, `Box ${fits(w)} wide x ${fits(b.y1 - b.y0)} high x ${inches(b.length)} long outside, 5/8 sides${w >= 36 ? ", 1/2 bottom, side stabilizer, 100 lb slides" : ""}. ${b.cuts.length ? "" : "No cut"}`.trim()]);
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
  for (const f of fixedFronts(L)) list.push([names.get(f) ?? "Fixed front", "No drawer. The sink is behind it"]);
  if (boxes.length) {
    const lengths = [...new Set(boxes.map((b) => b.length))].sort((a, b) => b - a);
    list.push(["Slides", `${lengths.map((l) => `${inches(l)} long, ${boxes.filter((b) => b.length === l).length} pair`).join("; ")}. Undermount, ${d.handle === "push" ? "push to open" : "soft close"} (Blum 563H sizes)`]);
  }
  if (L.fronts.some((f) => f.kind === "door")) list.push(["Hinges", `Soft close, 2 on each door, ${L.fronts.filter((f) => f.kind === "door").length * 2} in all`]);
  if (drainOnUpright(L)) list.push(["CHECK BEFORE CUTTING", `The drain lands on an upright. Ask the stone shop to move the drain over the middle of a drawer, or cut the upright back ${inches(up8(z.fromWall + 2 - BACK))} around the trap`]);
  sections.push({ title: "Drawers and doors", rows: list });

  // sink
  const s0 = L.sinks[0];
  sections.push({
    title: "Sink and faucet",
    rows: [
      ["Sink", d.sink === "vessel" ? `Bowl on top of the stone, about ${inches(s0.w)} across x ${VESSEL_H} high` : d.sink === "stone" ? `Cut into the stone, ${fits(s0.w)} x ${inches(s0.d)} inside` : `Undermount, drawn for a bowl ${inches(s0.w)} x ${inches(s0.d)} inside, ${inches(s0.h)} high`],
      ["Model", d.sink === "stone" ? "Made by the stone shop" : "To confirm with the customer"],
      [L.sinks.length > 1 ? "Sink centers" : "Sink center", `${sinksAt} from the left end of the cabinet`],
      ["Faucet", d.faucet === "wall" ? "On the wall. The plumber sets the height from the faucet sheet" : "On the stone, one hole"],
    ],
  });

  // pipes
  const pipes: Row[] = [["Drain pipe", drainAnswer(d)]];
  const zone = `${inches(up16(Math.min(z.low, z.high)))} to ${inches(down16(z.high))} above the floor`;
  pipes.push(["Drain center, allowed", z.hidden ? zone : `${inches(down16(z.high))} above the floor or lower. The trap shows ${L.base ? "on the open shelf" : "under the cabinet"}`]);
  pipes.push(["Drain center, best", `${inches(z.at)} above the floor${boxes.some((b) => b.cuts.length) ? ". The drawer cuts are made for this height" : ""}`]);
  pipes.push(["Drain out from the wall, at the sink", inches(z.fromWall)]);
  pipes.push(["Hot and cold", `${VALVES} each side of the drain, ${inches(z.at - 0.6875)} above the floor`]);
  pipes.push(["Side to side", `${sinksAt} from the left end of the cabinet`]);
  pipes.push(["Keep all pipes", `Inside ${VALVES * 2 + 4} wide, centered on the sink, and ${VALVES} or less out from the wall`]);
  pipes.push(["Trap", `1 1/4 P-trap. Lowest point ${inches(z.trapBottom)} above the floor`]);
  sections.push({ title: "Pipes, for the plumber", rows: pipes });

  stoneSection(d, L, sections);

  // wall
  const sqft = stoneFeet(L);
  const weight = Math.round((sqft * STONE_LB + W * 3.5 + 30 * L.sinks.length) / 10) * 10;
  if (d.mount === "floating") {
    const wall: Row[] = [["Blocking at the top", `2x10 flat in the wall, full width, from ${inches(L.y1)} down to ${inches(L.y1 - 10)} above the floor`]];
    if (H >= 15.5) wall.push(["Blocking at the bottom", `2x6 flat in the wall, full width, centered ${inches(L.y0 + 3)} above the floor`]);
    wall.push(["Screws", `5/16 x 3 lags through the hanging rail, 4 or more${W > TWO_PIECES_OVER ? " in each piece" : ""}. Never drywall anchors`]);
    wall.push(["Weight to hold", `About ${weight} lb with stone, sink and full drawers`]);
    sections.push({ title: "On the wall", rows: wall });
  } else {
    sections.push({ title: "On the floor", rows: [["Setting", "Level and shim the toe kick, then screw the hanging rail to the studs"], ["Weight", `About ${weight} lb with stone, sink and full drawers`]] });
  }

  // notes that apply
  if (W > TWO_PIECES_OVER) notes.push(`Over ${TWO_PIECES_OVER} wide: built in two pieces. Check the elevator and the stairs for the stone too.`);
  notes.push("P-trap only. No S-trap or bottle trap (NYC PC 1002.3).");
  if (d.drain === "floor") notes.push("Drain from the floor: do not cut until the plumber confirms how the P-trap connects.");
  if (d.drain === "unsure") notes.push("PIPE NOT CONFIRMED: the customer does not know where the drain is. Check at the measure.");
  if (boxes.some((b) => b.cuts.length)) notes.push("Sink drawers must lift out so the trap can be reached (PC 405.8).");
  if (boxes.some((b) => b.cuts.some((k) => k.around === "bowl"))) notes.push("The cut is for a straight sided bowl. Cut only after the real sink sheet arrives.");
  if (fixedFronts(L).length) notes.push(fixedText(L));
  if (!z.hidden) notes.push(L.base ? "The trap hangs down onto the open bottom shelf. Cut the panel over the shelf for it and use a finished metal trap. Tell the customer." : "The trap shows under the cabinet. Tell the customer.");
  for (const w of closeWalls(d, L)) notes.push(`Sink center is ${inches(w.gap)} from the ${w.side} wall. Code asks for ${SINK_TO_WALL} (PC 405.3.1). Fix before building.`);
  notes.push("21 inches clear in front of the sink, 30 is better (PC 405.3.1).");
  if (d.sink !== "undermount") notes.push("Sink without an overflow: open grid drain, no stopper (PC 416.3). Plumber to confirm the trap size.");
}

/** Square feet of 3 cm stone: the top, and for a stone front its face and open ends too. */
function stoneFeet(L: VanityLayout): number {
  const w = L.W + L.overLeft + L.overRight;
  const dp = L.D + L.overFront;
  const ends = (L.overLeft ? 1 : 0) + (L.overRight ? 1 : 0);
  return (w * dp + (L.apron ? w * APRON_T + ends * dp * APRON_T : 0)) / 144;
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
  rows.push(["Square feet", `${stoneFeet(L).toFixed(2)}${d.sink === "vessel" || L.apron ? "" : ", without the backsplash"}`]);
  rows.push(["Past the cabinet", `Front ${inches(L.overFront)}, left ${inches(L.overLeft)}, right ${inches(L.overRight)}`]);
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
  const led = c.style === "led";
  const rows: Row[] = [
    ["Size", `${inches(c.width)} wide x ${inches(c.height)} high x ${inches(c.depth)} deep`],
    ["Quantity", c.qty > 1 ? `${c.qty}. Sizes are for one` : "1"],
    ["Style", CABINET[c.style]],
    ["Mount", c.mount === "recessed" ? "Set into the wall" : "On the wall surface"],
  ];
  if (c.mount === "recessed") rows.push(["Out from the wall", `About ${inches(M.proud)}`]);
  if (!led) {
    rows.push(["Ends", `${size3(c.depth, c.height, "3/4")}, 2 pieces`]);
    rows.push(["Top and bottom", `${size3(c.width - 1.5, c.depth, "3/4")}, 2 pieces`]);
    rows.push(["Back", `${size3(c.width - 1.5, c.height - 1.5, "1/4")}, 1 piece`]);
    const up = M.panels.filter((p) => p.y1 - p.y0 > p.x1 - p.x0);
    if (up.length) rows.push(["Uprights", `${size3(up[0].y1 - up[0].y0, c.depth - 0.25, "3/4")}, ${pieces(up.length)}`]);
  }
  const door = M.doors[0];
  if (door) rows.push([led ? "Mirrors" : "Mirror doors", `${fits(door.x1 - door.x0)} x ${fits(door.y1 - door.y0)}, ${pieces(M.doors.length)}`]);
  const bays = M.bays.filter((b) => b.shelves.length);
  if (bays.length) rows.push([`Open shelves ${WHERE[c.shelf]}`, `Opening ${fits(bays[0].x1 - bays[0].x0)} x ${fits(bays[0].y1 - bays[0].y0)}, ${pieces(bays[0].shelves.length)}${bays.length > 1 ? " on each side" : ""}`]);
  const low = M.bays.find((b) => !b.shelves.length);
  if (low) rows.push(["Open shelf at the bottom", `Opening ${fits(low.x1 - low.x0)} x ${fits(low.y1 - low.y0)}`]);
  if (led) rows.push(["Light", "LED around the edge. Needs a power wire in the wall"]);
  rows.push(["Height on the wall", d.piece === "set" ? "Bottom 8 to 10 above the stone, over the faucet. Confirm at the measure" : "Top 72 to 76 above the floor is usual. Confirm at the measure"]);
  sections.push({ title: "Mirror cabinet", rows });
  if (led) notes.push("Mirror light: power wire in the wall before the cabinet goes up. Electrician to run it.");
  if (c.mount === "recessed") notes.push("Recessed mirror cabinet: a stud bay is 14 1/2 clear, so a wider one means cutting and framing studs. A 3 5/8 stud wall holds 3 1/2 to 4 deep, the rest stands out. Check for pipes in the wall.");
}

/** The sheet as plain text, for the email and the file. */
export function shopText(d: VanityDesign, price: Price, link: string): string {
  const s = shopSheet(d);
  const out: string[] = [s.title.toUpperCase(), "All sizes in inches.", ""];
  out.push("PRICE SHOWN TO THE CUSTOMER");
  for (const l of price.lines) out.push(`  ${l.label}${l.note ? ` (${l.note})` : ""}: ${dollars(l.amount)}`);
  out.push(`  Total: ${dollars(price.total)}. Cabinet only. Stone, sink, faucet and installation are quoted separately.`, "");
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
