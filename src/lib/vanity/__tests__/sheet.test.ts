import { describe, expect, it } from "vitest";
import { finishOf, stoneOf } from "../catalog";
import { DEFAULT_DESIGN as D } from "../defaults";
import { frontDrawing, notchDrawing, textWidth } from "../drawing";
import { layoutVanity } from "../layout";
import { priceOf } from "../price";
import { STYLES, fit, withStyle } from "../rules";
import { checks, pipeZone, shopBoxes, shopSheet, shopText } from "../sheet";
import type { VanityDesign } from "../types";

const of = (p: Partial<VanityDesign>) => fit({ ...withStyle(D, p.style ?? D.style), ...p });
const row = (d: VanityDesign, label: string, section?: string) =>
  shopSheet(d)
    .sections.filter((s) => !section || s.title === section)
    .flatMap((s) => s.rows)
    .find(([l]) => l === label)?.[1];
const titles = (d: VanityDesign) => shopSheet(d).sections.map((s) => s.title);

/** The same idea as the sweep in layout.test.ts: every style at many widths, with every kind of change. */
const sweep: VanityDesign[] = [];
const changes: Array<Partial<VanityDesign>> = [
  {},
  { handle: "bar", drain: "floor" },
  { handle: "knob", mount: "standing", drain: "unsure" },
  { openBase: true, handle: "edge", faucet: "wall" },
  { depth: 18, rowSplit: "deep-bottom", handle: "push" },
  { wallLeft: true, wallRight: true, sinkSide: "right", qty: 3 },
  { sink: "vessel", counterHeight: 31, height: 24 },
  { piece: "set", cabinet: { ...D.cabinet, shelf: "both", openBase: true, width: 60, mount: "recessed" } },
  { piece: "set", sink: "vessel", faucet: "wall", counterHeight: 28, cabinet: { ...D.cabinet, style: "led", width: 48, height: 40 } },
  { piece: "cabinet", cabinet: { ...D.cabinet, style: "framed-shelf", shelf: "middle", width: 42, height: 26 } },
];
for (const s of STYLES)
  for (const width of [s.min, 24, 30, 41.0625, 48, 60, 66, 73.5, 84, s.max])
    for (const sinks of [1, 2] as const)
      for (const shelf of ["none", "left", "right", "both", "middle"] as const)
        for (const c of changes) sweep.push(fit({ ...withStyle(D, s.id), width, sinks, shelf, ...c }));

describe("an open shelf at the bottom", () => {
  it("the fronts end at the shelf panel, not at the cabinet bottom", () => {
    expect(row(of({ width: 48, openBase: true }), "Fronts")).toContain("flush with the lower face of the shelf panel");
    expect(row(of({ width: 48 }), "Fronts")).toContain("flush with the cabinet bottom");
  });
});

describe("the build sheet: numbers from the shop's own calculator", () => {
  const d48 = of({ width: 48, finish: "tafisa-muse" });
  it("48 in: sizes, heights and fronts", () => {
    expect(row(d48, "Cabinet")).toMatch(/^48 wide x 20 high x 21 deep/);
    expect([row(d48, "Top of the cabinet"), row(d48, "Bottom of the cabinet")]).toEqual(["32 13/16", "12 13/16"]);
    expect(row(d48, "Top drawer front")).toBe("46 1/4 x 9, 1 piece, bottom edge 22 13/16 above the floor");
    expect(row(d48, "Bottom drawer front")).toBe("46 1/4 x 9, 1 piece, bottom edge 12 13/16 above the floor");
    expect(row(d48, "Finish")).toBe("Tafisa Muse, wood look panel");
    expect(row(d48, "Maker's code")).toBe(finishOf("tafisa-muse")!.code);
    expect(row(d48, "Stone", "Stone")).toBe(`Raphael Stone ${stoneOf(D.counter)!.name}`);
  });
  it("48 in: both cuts, with the strip in front and the pockets", () => {
    expect(row(d48, "Top drawer, cut")).toBe("U around the bowl, 20 1/8 wide x 13 1/2 deep, open at the back, center 24 from the left end. Strip left in front 1 1/2. Pockets 11 11/16 and 11 11/16");
    expect(row(d48, "Bottom drawer, cut")).toContain("6 wide x 8 deep");
    expect(row(d48, "Bottom drawer, cut")).toContain("Strip left in front 7.");
    expect(row(d48, "Slides")).toMatch(/^15 long, 2 pair/);
  });
  it("48 in: where the plumber may put the drain", () => {
    expect(row(d48, "Drain center, allowed")).toBe("19 1/8 to 22 1/4 above the floor");
    expect(row(d48, "Drain center, best")).toMatch(/^19 7\/8 above the floor/);
    expect(row(d48, "Drain out from the wall, at the sink")).toBe("11 3/16");
    expect(row(d48, "Hot and cold")).toBe("4 each side of the drain, 19 3/16 above the floor");
  });
  it("48 in: stone, blocking and weight", () => {
    expect(row(d48, "Top", "Stone")).toBe("48 1/2 x 21 1/2 x 1 3/16");
    expect(row(d48, "Square feet")).toMatch(/^7\.24/);
    expect(row(d48, "Weight to hold")).toMatch(/^About 330 lb/);
    expect(row(d48, "Blocking at the top")).toContain("from 32 13/16 down to 23 9/16");
  });
  it.each([
    [60, "four-drawer", "15 and 45"],
    [72, "six-drawer", "15 and 57"],
    [84, "six-drawer", "15 3/8 and 68 5/8"],
  ] as const)("%i in, two sinks: centers %s", (width, style, want) => {
    expect(row(of({ style, width, sinks: 2 }), "Sink centers")).toBe(`${want} from the left end of the cabinet`);
  });
  it("plain drawers keep 18 in slides, sink drawers get 15", () => {
    expect(row(of({ style: "six-drawer", width: 72, sinks: 2 }), "Slides")).toMatch(/^18 long, 2 pair; 15 long, 4 pair/);
  });
  it("12 in high with an undermount sink cannot hide the trap, with a bowl sink it can", () => {
    const low = { ...D, width: 48, height: 12 }; // not through fit(): nobody can order this
    expect(pipeZone(layoutVanity(low)).hidden).toBe(false);
    expect(checks(low).join()).toContain("may show under the cabinet");
    expect(checks(of({ style: "powder", width: 24, depth: 18, height: 12 }))).toEqual([]);
  });
  it("the pipe of a bowl sink or a stone sink also gets its cut", () => {
    for (const d of [of({ width: 48, sink: "vessel", counterHeight: 31 }), of({ style: "stone-apron", width: 72, sinks: 2 }), of({ style: "stone-apron", width: 72 })]) {
      const L = layoutVanity(d);
      const z = pipeZone(L);
      for (const s of L.sinks) for (const b of shopBoxes(L)) {
        if (b.x1 < s.x - 0.7 || b.x0 > s.x + 0.7 || b.y1 < z.trapBottom) continue;
        const c = b.cuts.find((k) => k.sink === s.x)!;
        expect(c, `${d.style} ${b.name}`).toBeTruthy();
        expect(b.behind + c.d).toBeGreaterThan(z.fromWall + 1);
        expect(b.behind).toBeGreaterThanOrEqual(4);
      }
    }
  });
});

describe("the build sheet says only what is true", () => {
  it("a mirror cabinet alone has no vanity in it", () => {
    const d = of({ piece: "cabinet", drain: "floor", wallLeft: true });
    expect(titles(d)).toEqual(["Finish", "Mirror cabinet"]);
    expect(shopText(d, priceOf(d), "")).not.toMatch(/sink center|drain|trap|drawer|toe kick|faucet holes|vanity/i);
    expect(checks(d)).toEqual([]);
  });
  it("names the drain answer", () => {
    expect(row(of({ drain: "wall" }), "Drain pipe")).toBe("Comes out of the wall");
    expect(row(of({ drain: "floor" }), "Drain pipe")).toContain("FROM THE FLOOR");
    expect(row(of({}), "Drain pipe")).toMatch(/^NOT ASKED\. Check at the measure before cutting the drawers/);
    // behind doors there is no drawer to cut, the back is what waits
    for (const style of ["doors", "doors-drawers"] as const) expect(row(of({ style }), "Drain pipe")).toContain("before cutting the back");
  });
  it("wide, recessed and lit pieces carry their notes", () => {
    const d = of({ style: "six-drawer", width: 96, sinks: 2, piece: "set", cabinet: { ...D.cabinet, style: "led" } });
    const notes = shopSheet(d).notes.join("\n");
    for (const w of ["two pieces", "power wire", "PC 1002.3", "Field measure"]) expect(notes).toContain(w);
    expect(shopSheet(of({ piece: "cabinet", cabinet: { ...D.cabinet, style: "framed", mount: "recessed" } })).notes.join()).toContain("stud bay");
    expect(shopSheet(of({ width: 84, style: "four-drawer" })).notes.join()).not.toContain("two pieces");
  });
  it("stone at a wall has no overhang and no polished end there", () => {
    const d = of({ width: 48, wallLeft: true });
    expect(row(d, "Top", "Stone")).toBe("48 1/4 x 21 1/2 x 1 3/16");
    expect(row(d, "Polished edges")).toBe("Front, right end");
  });
  it("counts more than one", () => expect(row(of({ qty: 3 }), "Quantity")).toBe("3. Everything below is for one"));
  it("the text has the price, the link and every row", () => {
    const d = of({ width: 48, finish: "tafisa-muse", drain: "floor" });
    const text = shopText(d, priceOf(d), "https://greencabinetsny.com/designer?w=48&c=tafisa-muse");
    for (const w of ["Total: $864", "https://greencabinetsny.com/designer?w=48&c=tafisa-muse", "THE CUSTOMER WAS TOLD"]) expect(text).toContain(w);
    for (const s of shopSheet(d).sections) for (const [l, v] of s.rows) expect(text).toContain(`${l}: ${v}`);
  });
});

describe("warnings for the customer", () => {
  it("none for the first design", () => expect(checks(D)).toEqual([]));
  it("each one only when it is true", () => {
    expect(checks(of({ width: 24 }))).toEqual(["The top front is fixed on this size. The sink is behind it."]);
    expect(checks(of({ width: 24, style: "doors", wallLeft: true }))[0]).toMatch(/12 1\/4 inches from the left wall.*asks for 15/);
    expect(checks(of({ style: "six-drawer", width: 96 }))).toEqual(["A vanity this wide comes in two pieces, so it fits in the elevator."]);
    expect(checks(of({ drain: "floor" }))).toEqual(["Your drain pipe comes from the floor. We will check this with your plumber. New York City does not allow S-traps."]);
    expect(checks(of({ width: 36, openBase: true }))).toEqual(["The pipe under the sink will show on the open bottom shelf."]);
    const mirror = (c: Partial<VanityDesign["cabinet"]>) => checks(of({ piece: "cabinet", cabinet: { ...D.cabinet, ...c } })).join();
    expect(mirror({ style: "led" })).toContain("power wire");
    expect(mirror({ mount: "recessed" })).toContain("open the wall");
  });
});

// ---------------------------------------------------------------- drawings

type Seg = [x0: number, y0: number, x1: number, y1: number, half: number];
const num = (tag: string, k: string) => Number(tag.match(new RegExp(` ${k}="([^"]*)"`))?.[1]);

/** Every line in a drawing and the space every text takes. */
function read(svg: string) {
  const segs: Seg[] = [];
  const texts: Array<{ t: string; x0: number; x1: number; y0: number; y1: number }> = [];
  for (const [tag] of svg.matchAll(/<line [^>]*>/g)) segs.push([num(tag, "x1"), num(tag, "y1"), num(tag, "x2"), num(tag, "y2"), num(tag, "stroke-width") / 2]);
  for (const [tag] of [...svg.matchAll(/<rect [^>]*>/g)].slice(1)) {
    const [x, y, w, h, half] = [num(tag, "x"), num(tag, "y"), num(tag, "width"), num(tag, "height"), num(tag, "stroke-width") / 2];
    segs.push([x, y, x + w, y, half], [x + w, y, x + w, y + h, half], [x, y + h, x + w, y + h, half], [x, y, x, y + h, half]);
  }
  for (const [tag, kind] of svg.matchAll(/<(polygon|polyline) [^>]*>/g)) {
    const p = tag.match(/points="([^"]*)"/)![1].split(" ").map((q) => q.split(",").map(Number));
    const last = kind === "polygon" ? p.length : p.length - 1;
    for (let i = 0; i < last; i++) segs.push([...(p[i] as [number, number]), ...(p[(i + 1) % p.length] as [number, number]), num(tag, "stroke-width") / 2]);
  }
  for (const [tag, t] of svg.matchAll(/<text [^>]*>([^<]*)<\/text>/g)) {
    const size = num(tag, "font-size");
    const w = textWidth(t, size, tag.includes('"bold"'));
    const x = num(tag, "x") - (tag.includes('"middle"') ? w / 2 : tag.includes('"end"') ? w : 0);
    const y = num(tag, "y");
    texts.push({ t, x0: x, x1: x + w, y0: y - size * 0.73, y1: y + (/[gjpqy,]/.test(t) ? 0.2 : 0.02) * size });
  }
  return { segs, texts };
}
function crosses([ax, ay, bx, by, half]: Seg, r: { x0: number; x1: number; y0: number; y1: number }): boolean {
  let [t0, t1] = [0, 1];
  for (const [p, q] of [[ax - bx, ax - (r.x0 - half)], [bx - ax, r.x1 + half - ax], [ay - by, ay - (r.y0 - half)], [by - ay, r.y1 + half - ay]]) {
    if (Math.abs(p) < 1e-9) {
      if (q < 0) return false;
    } else if (p < 0) t0 = Math.max(t0, q / p);
    else t1 = Math.min(t1, q / p);
  }
  return t0 <= t1;
}
function faults(svg: string): string[] {
  const { segs, texts } = read(svg);
  const height = Number(svg.match(/viewBox="0 0 1000 (\d+)"/)![1]);
  const out: string[] = [];
  texts.forEach((a, i) => {
    if (a.x0 < 4 || a.x1 > 996 || a.y0 < 4 || a.y1 > height - 4) out.push(`"${a.t}" runs off the page`);
    for (const b of texts.slice(i + 1)) if (a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1) out.push(`"${a.t}" on "${b.t}"`);
    if (segs.some((s) => crosses(s, a))) out.push(`a line through "${a.t}"`);
  });
  return out;
}

describe("the drawings", () => {
  it("are well formed, closed in themselves, and plain", () => {
    for (let i = 0; i < sweep.length; i += 97) {
      const d = sweep[i];
      for (const svg of d.piece === "cabinet" ? [frontDrawing(d)] : [frontDrawing(d), notchDrawing(d)]) {
        const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
        expect(doc.querySelector("parsererror")).toBeNull();
        expect(doc.documentElement.nodeName).toBe("svg");
        expect(svg).not.toMatch(/href|url\(|<script|<image|<style/i);
      }
    }
  });
  it("show the sizes people ask about", () => {
    const d = of({ width: 48 });
    for (const w of [">48<", ">46 1/4 x 9<", ">Countertop 34<", ">Cabinet bottom 12 13/16<"]) expect(frontDrawing(d)).toContain(w);
    for (const w of [">20 1/8<", ">Cut 13 1/2 deep<", ">6<", ">Cut 8 deep<", ">24<", ">Drain, lowest 19 1/8<", ">Drain, highest 22 1/4<"]) expect(notchDrawing(d)).toContain(w);
  });
  it("the overlap check itself sees an overlap", () => {
    const svg = frontDrawing(D);
    expect(faults(svg)).toEqual([]);
    expect(faults(svg.replace("</svg>", '<text x="590" y="300" font-size="15" text-anchor="middle">over a part</text><line x1="0" y1="295" x2="1000" y2="295" stroke-width="1"/></svg>'))).not.toEqual([]);
  });
});

describe(`all ${sweep.length} designs`, () => {
  it("no row is empty or broken", () => {
    for (const d of sweep) {
      const id = JSON.stringify(d);
      const s = shopSheet(d);
      const all = [s.title, ...s.notes, ...checks(d), ...s.sections.flatMap((x) => [x.title, ...x.rows.flat()])];
      for (const t of all) {
        if (!t || /NaN|undefined|null|Infinity|\[object| {2}|-\d|\u2014|\u2013/.test(t)) expect.fail(`"${t}" in ${id}`);
      }
      if (d.piece === "cabinet" && s.sections.length !== 2) expect.fail(id);
    }
  }, 60000);
  it("no text touches a line or another text in the front view", () => {
    for (const d of sweep) {
      const bad = faults(frontDrawing(d));
      if (bad.length) expect.fail(`${bad.join("; ")} in ${JSON.stringify(d)}`);
    }
  }, 60000);
  it("no text touches a line or another text in the cuts drawing", () => {
    for (const d of sweep) {
      if (d.piece === "cabinet") continue;
      const bad = faults(notchDrawing(d));
      if (bad.length) expect.fail(`${bad.join("; ")} in ${JSON.stringify(d)}`);
    }
  }, 60000);
});
