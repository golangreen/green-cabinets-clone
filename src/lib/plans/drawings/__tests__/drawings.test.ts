import { describe, expect, it } from "vitest";
import { layoutArea } from "@plans/layout.ts";
import { defaultKitchen } from "@plans/layout.ts";
import type { Area, AreaLayout } from "@plans/types.ts";
import { counterSegments, stoolSpots } from "../../render3d/counters";
import { REVEAL, TOE_SET, doorColumns, splitFronts } from "../../render3d/fronts";
import { PALETTES, fontScale, printedPt } from "../svg";
import { plainInches, plainLabel, runLetter } from "../words";
import { LAB_CASES } from "../cases";
import { elevationDrawing, elevationSvg, formatFtIn, materialNote, planDrawing, planSvg, runTitle, svgSize } from "../index";
import type { TextBox } from "../svg";

function parse(svg: string): Document {
  const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
  expect(doc.getElementsByTagName("parsererror").length).toBe(0);
  expect(doc.documentElement.nodeName).toBe("svg");
  return doc;
}

function allText(doc: Document): string[] {
  return Array.from(doc.getElementsByTagName("text")).map((t) => t.textContent || "");
}

function noOverlaps(texts: TextBox[]) {
  const bad: string[] = [];
  for (let i = 0; i < texts.length; i++) {
    for (let j = i + 1; j < texts.length; j++) {
      const a = texts[i];
      const b = texts[j];
      const ox = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
      const oy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
      if (ox > 0.5 && oy > 0.5) bad.push(`"${a.text}" x "${b.text}"`);
    }
  }
  expect(bad).toEqual([]);
}

function minFont(doc: Document): number {
  return Math.min(...Array.from(doc.getElementsByTagName("text")).map((t) => Number(t.getAttribute("font-size"))));
}

const DASHES = new RegExp("[\\u2013\\u2014]");

describe("drawings for every sample area", () => {
  for (const c of LAB_CASES) {
    const layout = layoutArea(c.area);
    for (const theme of ["light", "dark"] as const) {
      describe(`${c.id} (${theme})`, () => {
        it("plan parses, shows every cabinet label and every run length, and no text overlaps", () => {
          const d = planDrawing(layout, { theme, width: 800, area: c.area });
          const doc = parse(d.svg);
          expect(svgSize(d.svg).w).toBe(800);
          const texts = allText(doc);
          for (const run of layout.runs) {
            expect(texts).toContain(formatFtIn(run.length));
            for (const p of run.pieces) {
              // narrow fillers are sized by the dimension string instead of a label; narrow wall
              // cabinets in a big plan may not fit their code (every one is on its front view)
              if (p.kind === "filler" || p.kind === "hood" || p.kind === "end-panel" || p.width < 9) continue;
              if (p.elevation >= 40 && p.width < 15) continue;
              expect(texts, `${p.label} in ${c.id}`).toContain(p.label);
            }
          }
          expect(minFont(doc)).toBeGreaterThanOrEqual(9);
          expect(DASHES.test(d.svg)).toBe(false);
          noOverlaps(d.texts);
        });

        it("each elevation parses, has sizes, heights, labels and the material note", () => {
          layout.runs.forEach((run, i) => {
            const d = elevationDrawing(layout, i, { theme, width: 800, materials: c.materials, area: c.area });
            const doc = parse(d.svg);
            const texts = allText(doc);
            expect(texts).toContain(formatFtIn(run.length));
            expect(texts).toContain(runTitle(layout, i));
            const note = materialNote(layout, c.materials, c.area);
            expect(note.length).toBeGreaterThan(5);
            expect(texts.join(" ")).toContain(note.split(" ").slice(0, 3).join(" "));
            for (const p of run.pieces) {
              if (["filler", "hood", "corner-base"].includes(p.kind) || p.width < 9) continue;
              expect(texts, `${p.label} in ${c.id} run ${i}`).toContain(p.label);
            }
            if (run.counter) expect(texts.some((t) => /^(36|42)"$/.test(t))).toBe(true);
            expect(minFont(doc)).toBeGreaterThanOrEqual(9);
            expect(DASHES.test(d.svg)).toBe(false);
            noOverlaps(d.texts);
          });
        });
      });
    }
  }
});

describe("drawing details", () => {
  const kitchen = layoutArea(LAB_CASES[0].area);

  it("kitchen elevation marks the standard heights", () => {
    const texts = allText(parse(elevationSvg(kitchen, 0, { materials: LAB_CASES[0].materials })));
    for (const h of [`4 1/2"`, `34 1/2"`, `36"`, `54"`, `90"`]) expect(texts).toContain(h);
  });

  it("material note reads like the owner's example", () => {
    expect(materialNote(kitchen, LAB_CASES[0].materials)).toBe("Doors: Slim shaker, Sheer Beauty by Tafisa. Top: Calacatta Statuario by Raphael Stone. Handles: Brass.");
    expect(materialNote(kitchen, { ...LAB_CASES[0].materials, hardware: "push", counter: "own" })).toContain("Handles: none, push to open.");
  });

  it("plan shows the walkway between the counter and the island", () => {
    const texts = allText(parse(planSvg(kitchen, { area: LAB_CASES[0].area })));
    // NKBA walkway: 42 in from the main run's counter edge to the island's counter edge
    expect(texts).toContain(formatFtIn(42));
  });

  it("stays legible and overlap-free on a phone-width drawing", () => {
    for (const c of LAB_CASES) {
      const layout = layoutArea(c.area);
      const p = planDrawing(layout, { width: 390, area: c.area });
      noOverlaps(p.texts);
      expect(minFont(parse(p.svg))).toBeGreaterThanOrEqual(9);
      layout.runs.forEach((_, i) => noOverlaps(elevationDrawing(layout, i, { width: 390, materials: c.materials, area: c.area }).texts));
    }
  });

  it("draws an empty layout without crashing", () => {
    const empty: AreaLayout = { areaId: "x", kind: "kitchen", runs: [], ceiling: 96, bounds: { w: 0, d: 0 }, checks: [] };
    parse(planSvg(empty));
    parse(elevationSvg(empty, 0));
    parse(elevationSvg(kitchen, 99));
  });

  it("uses distinct pattern ids so several drawings can share a page", () => {
    const a = planSvg(kitchen).match(/pattern id="([^"]+)"/)?.[1];
    const b = planSvg(kitchen).match(/pattern id="([^"]+)"/)?.[1];
    expect(a).toBeTruthy();
    expect(a).not.toBe(b);
  });
});

describe("closet drawer section matches the 3D view", () => {
  /** The closet's drawer section alone on a run, so every front in the drawing is its own. */
  function drawerSection(id: string) {
    const c = LAB_CASES.find((x) => x.id === id)!;
    const full = layoutArea(c.area);
    const run = full.runs.find((r) => r.pieces.some((p) => p.kind === "closet-drawers"))!;
    const p = { ...run.pieces.find((q) => q.kind === "closet-drawers")!, x: 0 };
    const layout: AreaLayout = { ...full, runs: [{ ...run, index: 0, length: p.width, pieces: [p], finishedEnds: [] }] };
    const doc = parse(elevationSvg(layout, 0, { width: 800, materials: c.materials, area: c.area }));
    const pal = PALETTES.light;
    const rects = Array.from(doc.getElementsByTagName("rect")).map((r) => ({
      fill: r.getAttribute("fill"),
      stroke: r.getAttribute("stroke"),
      y: Number(r.getAttribute("y")),
      h: Number(r.getAttribute("height")),
    }));
    // the section's box runs from the kick to the top: it sets the scale
    const body = rects.find((r) => r.fill === pal.splash && r.stroke === pal.ink)!;
    const sc = body.h / (p.height - TOE_SET);
    const z = (y: number) => p.elevation + p.height - (y - body.y) / sc;
    // fronts in inches, bottom to top (each drawn a hair inside its opening)
    const fronts = rects
      .filter((r) => r.fill === pal.fill && r.stroke === pal.ink)
      .map((r) => ({ z0: z(r.y + r.h), z1: z(r.y) }))
      .sort((a, b) => a.z0 - b.z0);
    return { p, fronts };
  }

  for (const id of ["walkin", "reachin"]) {
    it(`${id}: the same drawers as the 3D view, and doors only above them`, () => {
      const { p, fronts } = drawerSection(id);
      const want = splitFronts(p, { toe: TOE_SET }).filter((f) => f.type === "drawer");
      expect(want).toHaveLength(4);
      const doors = p.doors > 0 ? doorColumns(p.width, p.doors) : 0;
      expect(fronts).toHaveLength(want.length + doors);
      want.forEach((f, i) => {
        expect(fronts[i].z0, `drawer ${i + 1} bottom`).toBeCloseTo(p.elevation + f.y - REVEAL / 2, 0);
        expect(fronts[i].z1, `drawer ${i + 1} top`).toBeCloseTo(p.elevation + f.y + f.h + REVEAL / 2, 0);
      });
      const top = p.elevation + Math.max(...want.map((f) => f.y + f.h)) + REVEAL / 2;
      for (const d of fronts.slice(want.length)) {
        // a door starts over the drawers and runs to the top: never down over them
        expect(d.z0).toBeGreaterThanOrEqual(top - 0.5);
        expect(d.z1).toBeCloseTo(p.elevation + p.height, 0);
      }
    });
  }

  it("the reach-in closet has doors, the walk-in does not", () => {
    expect(drawerSection("reachin").p.doors).toBeGreaterThan(0);
    expect(drawerSection("walkin").p.doors).toBe(0);
  });
});

describe("view letters on narrow plans", () => {
  // the legend's code key may print a lone "B", so these plans are drawn without it (the legend never moves a letter)
  const letters = (d: ReturnType<typeof planDrawing>, layout: AreaLayout) => layout.runs.map((_, i) => d.texts.filter((t) => t.text === runLetter(i)).length);

  it("an L kitchen on a 290 px phone card still shows A, B and C", () => {
    const c = LAB_CASES[0];
    const layout = layoutArea(c.area);
    for (const labels of ["shop", "plain"] as const) expect(letters(planDrawing(layout, { width: 290, area: c.area, labels, legend: false }), layout)).toEqual([1, 1, 1]);
  });

  it("every run with a front view gets its letter at every narrow width, without covering a label", () => {
    for (const c of LAB_CASES) {
      const layout = layoutArea(c.area);
      for (const W of [280, 290, 300, 320, 354, 390]) {
        for (const labels of ["shop", "plain"] as const) {
          const d = planDrawing(layout, { width: W, area: c.area, labels, legend: false });
          expect(letters(d, layout), `${c.id} ${labels} at ${W}`).toEqual(layout.runs.map(() => 1));
          noOverlaps(d.texts);
        }
      }
    }
  });
});

/** Every text box of an SVG string, after its group transform (translate, optional scale). */
function placedTexts(svg: string, texts: TextBox[]): TextBox[] {
  const m = svg.match(/<g transform="translate\(([-\d.]+) ([-\d.]+)\)(?: scale\(([\d.]+)\))?"/);
  const dx = Number(m?.[1] || 0);
  const dy = Number(m?.[2] || 0);
  const s = Number(m?.[3] || 1);
  return texts.map((t) => ({ ...t, x0: t.x0 * s + dx, x1: t.x1 * s + dx, y0: t.y0 * s + dy, y1: t.y1 * s + dy, size: t.size * s }));
}

describe("print and phone sizes", () => {
  it("text never prints under 7 pt across a letter page, and never under 9 px on a 390 px phone", () => {
    for (const W of [354, 390, 620, 800, 1000, 1600]) {
      expect(printedPt(9 * fontScale(W), W)).toBeGreaterThanOrEqual(7);
      for (const c of LAB_CASES) {
        const layout = layoutArea(c.area);
        const docs = [planDrawing(layout, { width: W, area: c.area }), ...layout.runs.map((_, i) => elevationDrawing(layout, i, { width: W, materials: c.materials, area: c.area }))];
        for (const d of docs) {
          const min = Math.min(...placedTexts(d.svg, d.texts).map((t) => t.size));
          expect(printedPt(min, W), `${c.id} at ${W}`).toBeGreaterThanOrEqual(7 - 1e-6);
          if (W <= 390) expect(min, `${c.id} at ${W}`).toBeGreaterThanOrEqual(9 - 1e-6);
        }
      }
    }
  });

  it("nothing is clipped: every text sits inside the drawing", () => {
    for (const W of [354, 1000]) {
      for (const c of LAB_CASES) {
        const layout = layoutArea(c.area);
        const docs = [planDrawing(layout, { width: W, area: c.area }), ...layout.runs.map((_, i) => elevationDrawing(layout, i, { width: W, materials: c.materials, area: c.area }))];
        for (const d of docs) {
          for (const t of placedTexts(d.svg, d.texts)) {
            expect(t.x0, `${c.id} "${t.text}" at ${W}`).toBeGreaterThanOrEqual(-0.5);
            expect(t.x1, `${c.id} "${t.text}" at ${W}`).toBeLessThanOrEqual(W + 0.5);
            expect(t.y0).toBeGreaterThanOrEqual(-0.5);
            expect(t.y1).toBeLessThanOrEqual(d.height + 0.5);
          }
        }
      }
    }
  });
});

describe("plain words for customers", () => {
  const kitchenL = layoutArea(LAB_CASES[0].area);
  const SHOP = /^(B|SB|DB|BC|BBC|LS|W|WBC|TP|V|F|REF|DW|R|HOOD|CL[HSD])\d/;
  it("plain drawings carry words, no shop codes and no code key", () => {
    for (const c of LAB_CASES) {
      const layout = layoutArea(c.area);
      const plan = allText(parse(planSvg(layout, { width: 800, area: c.area, labels: "plain" })));
      expect(plan.filter((t) => SHOP.test(t)), c.id).toEqual([]);
      expect(plan.join(" ")).not.toContain("Numbers in a code");
      layout.runs.forEach((_, i) => {
        const d = elevationDrawing(layout, i, { width: 800, materials: c.materials, area: c.area, labels: "plain" });
        expect(allText(parse(d.svg)).filter((t) => SHOP.test(t)), `${c.id} run ${i}`).toEqual([]);
        noOverlaps(d.texts);
      });
    }
    const k = layoutArea(LAB_CASES[0].area);
    const words = allText(parse(planSvg(k, { area: LAB_CASES[0].area, labels: "plain" })));
    expect(words).toContain("Sink");
    expect(words.some((t) => t.startsWith("Drawers") || t.startsWith("Cabinet"))).toBe(true);
  });

  it("a drawing that shortens Dishwasher to DW carries its own key (paper has no caption)", () => {
    let seen = 0;
    for (const c of LAB_CASES) {
      const layout = layoutArea(c.area);
      for (const width of [290, 390, 620, 800]) {
        const plan = allText(parse(planSvg(layout, { width, area: c.area, labels: "plain" })));
        if (plan.includes("DW")) {
          seen++;
          expect(plan, `${c.id} plan at ${width}`).toContain("dishwasher");
          expect(plan.join(" ")).not.toContain("Numbers in a code");
        }
        layout.runs.forEach((_, i) => {
          const t = allText(parse(elevationSvg(layout, i, { width, materials: c.materials, area: c.area, labels: "plain" })));
          if (t.includes("DW")) {
            seen++;
            expect(t, `${c.id} wall ${i} at ${width}`).toContain("DW is the dishwasher.");
          }
        });
      }
    }
    // the L kitchen on a phone card is one that shortens it
    expect(allText(parse(planSvg(kitchenL, { width: 290, area: LAB_CASES[0].area, labels: "plain" })))).toContain("DW");
    expect(seen).toBeGreaterThan(0);
  });

  it("words read like the owner asked", () => {
    expect(plainLabel({ kind: "sink-base", width: 36, label: "SB36" })).toEqual(["Sink"]);
    expect(plainLabel({ kind: "drawer-base", width: 21, label: "DB21" })[0]).toBe("Drawers 21 in");
    expect(plainLabel({ kind: "wall", width: 30, label: "W3036" })[0]).toBe("Upper 30 in");
    expect(plainLabel({ kind: "corner-base", width: 36, label: "LS36" })[0]).toBe("Corner, turntable");
    expect(plainLabel({ kind: "filler", width: 3, label: "F3" })).toEqual([]);
    expect(plainInches(15.75)).toBe("15 3/4 in");
  });
});

describe("drawings match the 3D and the new pieces", () => {
  it("vanity bowls are the 3D view's rectangular undermount bowls (no ovals)", () => {
    const c = LAB_CASES.find((x) => x.id === "vanity60")!;
    const layout = layoutArea(c.area);
    const svg = planSvg(layout, { width: 800, area: c.area });
    expect(svg).not.toContain("<ellipse");
    const cuts = counterSegments(layout).flatMap((s) => s.sinks);
    expect(cuts).toHaveLength(2);
    // one rounded rectangle per bowl, rx = 2.5 in at the drawing scale
    expect((svg.match(/<rect [^>]*rx="[\d.]+"[^>]*fill="#FFFFFF" stroke="#2B2926"/g) || []).length).toBeGreaterThanOrEqual(2);
  });

  it("dimensions the walkway from a side run to the island's end", () => {
    const area: Area = { id: "k", kind: "kitchen", name: "Kitchen", kitchen: { ...defaultKitchen(), shape: "U", walls: [144, 216, 144], island: { length: 72, depth: 36, seats: false } } };
    expect(layoutArea(area).runs.some((r) => r.island)).toBe(true);
    const layout = layoutArea(area);
    const d = planDrawing(layout, { width: 1000, area });
    const texts = allText(parse(d.svg));
    // a walkway is shown on the main run side and on the island's ends
    const ft = texts.filter((t) => /^\d+' \d/.test(t) || /^\d+' 0"$/.test(t));
    expect(ft.length).toBeGreaterThan(layout.runs.length);
    noOverlaps(d.texts);
  });

  it("peninsulas get their own front view title and draw cleanly", () => {
    const area: Area = { id: "p", kind: "kitchen", name: "Kitchen", kitchen: { ...defaultKitchen(), shape: "L", walls: [132, 120], peninsula: { length: 60, depth: 40, seats: true } } };
    const layout = layoutArea(area);
    const i = layout.runs.findIndex((r) => r.peninsula);
    expect(i).toBeGreaterThan(-1);
    expect(runTitle(layout, i)).toBe("Peninsula");
    const plan = planDrawing(layout, { width: 800, area });
    noOverlaps(plan.texts);
    const e = elevationDrawing(layout, i, { width: 800, area });
    expect(allText(parse(e.svg))).toContain("Peninsula");
    noOverlaps(e.texts);
  });

  it("draws a stool for every seat the 3D view shows, and none where there are none", () => {
    const stools = (area: Area) => {
      const layout = layoutArea(area);
      const svg = planDrawing(layout, { width: 1000, area, legend: false }).svg;
      return { layout, n: (svg.match(/<circle [^>]*data-stool/g) || []).length };
    };
    const base = defaultKitchen();
    const pen = stools({ id: "p", kind: "kitchen", name: "Kitchen", kitchen: { ...base, shape: "L", walls: [132, 120], peninsula: { length: 60, depth: 40, seats: true } } });
    const penRun = pen.layout.runs.find((r) => r.peninsula)!;
    expect(penRun.seats).toBe(true);
    expect(pen.n).toBe(stoolSpots(pen.layout, pen.layout.runs.indexOf(penRun)).length);
    expect(pen.n).toBeGreaterThan(1);
    const isl = stools({ id: "i", kind: "kitchen", name: "Kitchen", kitchen: { ...base, shape: "L", walls: [168, 144], island: { length: 84, depth: 40, seats: true } } });
    expect(isl.n).toBe(3);
    const none = stools({ id: "n", kind: "kitchen", name: "Kitchen", kitchen: { ...base, shape: "L", walls: [168, 144], island: { length: 84, depth: 40, seats: false } } });
    expect(none.n).toBe(0);
  });
});
