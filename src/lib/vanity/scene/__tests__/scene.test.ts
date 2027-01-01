// What can be checked without a screen: how the wood is cut, what stands on the stone, how far a
// door opens, and that the page's buttons do not lie on the vanity.
import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { FINISHES } from "../../catalog";
import { DEFAULT_DESIGN } from "../../defaults";
import { layoutVanity } from "../../layout";
import { STYLES, fit } from "../../rules";
import type { Grain, HandleId, Rect, VanityDesign, VanityLayout } from "../../types";
import { HANDLE_OUT, HINGE, counterSpots, doorSwing, freeBeside, swung } from "../fittings";
import { BIG_FOOT, DIRS, buttonsOver, frameShot, onPicture, sceneAsk } from "../frame";
import { wideShadow } from "../surfaces";
import { BANK, grainShader, photoAt, planGrain } from "../grain";

const design = (o: Partial<VanityDesign>) => fit({ ...DEFAULT_DESIGN, ...o });

/** Every style from its smallest to its largest size, with what changes its fronts. */
const designs: VanityDesign[] = STYLES.flatMap((s) => {
  const out: VanityDesign[] = [];
  for (let w = s.min; w <= s.max; w += 6)
    for (const mount of ["floating", "standing"] as const)
      for (const shelf of ["none", "left", "both", "middle"] as const)
        for (const walls of [[false, false], [true, false], [true, true]])
          out.push(design({ style: s.id, width: w, mount, shelf, sinks: w >= 60 ? 2 : 1, sink: s.id === "powder" ? "vessel" : s.id === "stone-apron" ? "stone" : "undermount", wallLeft: walls[0], wallRight: walls[1] }));
  return out;
});

describe("how the wood is cut", () => {
  const photos = [...new Map(FINISHES.filter((f) => f.photo).map((f) => [`${f.size}${f.wood}`, f])).values()];
  const grains: Grain[] = ["across", "up"];
  const layouts = [...new Map(designs.map((d) => [JSON.stringify(layoutVanity(d).fronts), layoutVanity(d)])).values()];

  it("never turns a photo back on itself inside a front, and a leaf ends inside one only when the front is larger than the photo", () => {
    expect(photos.length).toBeGreaterThan(3);
    const bad = new Set<string>();
    for (const f of photos)
      for (const grain of grains)
        for (const L of layouts) {
          const plan = planGrain(L.fronts, f.size, f.wood, grain);
          const [U, V] = plan.size;
          for (const r of L.fronts) {
            const [ou, ov] = plan.front(r);
            const acr: [number, number] = grain === "across" ? [r.y0, r.y1] : [r.x0, r.x1];
            const alo: [number, number] = grain === "across" ? [r.x0, r.x1] : [r.y0, r.y1];
            const at = (i: number, j: number) => photoAt((ou + acr[0] + ((acr[1] - acr[0]) * (i + 0.5)) / 15) / U, (ov + alo[0] + ((alo[1] - alo[0]) * (j + 0.5)) / 15) / V, plan.leaf);
            const fitsAcross = acr[1] - acr[0] <= U * (1 - 2 * plan.leaf[0]) + 1e-6;
            const fitsAlong = alo[1] - alo[0] <= V * (1 - plan.leaf[1]) + 1e-6;
            const first = at(0, 0);
            const say = (what: string) => bad.add(`${f.size} ${grain} ${L.W} in, ${(r.x1 - r.x0).toFixed(1)} x ${(r.y1 - r.y0).toFixed(1)}: ${what}`);
            for (let i = 0; i < 15; i++)
              for (let j = 0; j < 15; j++) {
                const p = at(i, j);
                // the photo stays inside its own edges: nothing outside is ever mirrored back in
                if (p.x < -1e-6 || p.x > 1 + 1e-6 || p.y < -1e-6 || p.y > 1 + 1e-6) say("outside the photo");
                // two leaves side by side are never left and right of each other's mirror
                if (p.flip[0] !== first.flip[0]) say("mirrored across a join");
                // beside a tall door the soft join may touch the very edge of a drawer, never more
                const edge = Math.min(i + 0.5, 14.5 - i) * ((acr[1] - acr[0]) / 15);
                if (fitsAcross && edge > plan.leaf[0] * U && (p.leaf !== at(7, 0).leaf || p.joinAcross)) say("a join across it");
                if (fitsAlong && p.leaf === first.leaf && p.cell !== first.cell) say("a join along it");
              }
          }
        }
    expect([...bad].slice(0, 12)).toEqual([]);
  });

  it("runs the grain on from front to front in one row while the photo is long enough", () => {
    const L = layoutVanity(design({ style: "four-drawer", width: 60 }));
    for (const f of photos) {
      const plan = planGrain(L.fronts, f.size, f.wood, "across");
      const row = L.fronts.filter((r) => r.row === 0).sort((a, b) => a.x0 - b.x0);
      const run = row[row.length - 1].x1 - row[0].x0;
      if (run > plan.size[1] * (1 - plan.leaf[1])) continue;
      const end = (r: Rect, x: number) => photoAt((plan.front(r)[0] + r.y0 + 1) / plan.size[0], (plan.front(r)[1] + x) / plan.size[1], plan.leaf);
      const [a, b] = [end(row[0], row[0].x1), end(row[1], row[1].x0)];
      expect(a.leaf).toBe(b.leaf);
      expect(Math.abs(a.y - b.y) * plan.size[1]).toBeCloseTo(row[1].x0 - row[0].x1, 3);
    }
    expect(BANK).toBeGreaterThan(8);
  });

  it("finds the places in the three.js shader it replaces", () => {
    const frag = THREE.ShaderLib.physical.fragmentShader;
    const out = grainShader(frag, THREE.ShaderChunk);
    expect(out).toContain("woodTone( map )");
    expect(out).toContain("woodGloss( roughnessMap )");
    expect(out).toContain("woodRelief( normalMap )");
    expect(frag).toContain("#include <lights_fragment_maps>");
    expect(THREE.ShaderChunk.lights_fragment_maps).toContain("iblIrradiance += getIBLIrradiance( geometryNormal );");
    expect(THREE.ShaderChunk.map_fragment).toContain("texture2D( map, vMapUv )");
    // the build of three.js has no comments in its shaders: the soft shadow once hung on one and never ran
    expect(wideShadow([9, 4])).toContain("i < 9");
  });
});

describe("what stands on the stone", () => {
  it("never puts the vase or the soap over a sink or over an end", () => {
    let some = 0;
    for (const base of designs)
      for (const sinkSide of ["left", "center", "right"] as const) {
        const L = layoutVanity(design({ ...base, sinkSide }));
        const s = counterSpots(L);
        for (const [x, r] of [[s.vase, 2.13], [s.soap, 1.15]] as const) {
          if (x === null) continue;
          some++;
          for (const k of L.sinks) expect(Math.abs(x - k.x)).toBeGreaterThan(k.w / 2 + r);
          expect(x - r).toBeGreaterThan(-L.W / 2 - L.overLeft);
          expect(x + r).toBeLessThan(L.W / 2 + L.overRight);
        }
        if (s.vase !== null && s.soap !== null) expect(Math.abs(s.vase - s.soap)).toBeGreaterThan(4);
      }
    expect(some).toBeGreaterThan(200);
  });
});

describe("how far a door opens", () => {
  const handles: HandleId[] = ["channel", "push", "bar", "knob", "edge"];
  /** The corners of an open door and its handle, in room inches. */
  const shape = (L: VanityLayout, n: number, h: HandleId, a: number) => {
    const f = L.fronts[n];
    const w = f.x1 - f.x0;
    const s = f.hinge === "left" ? 1 : -1;
    const edge = f.hinge === "left" ? f.x0 : f.x1;
    const pts: Array<[number, number]> = [[0, HINGE.back], [w, HINGE.back], [0, HINGE.back - L.t], [w, HINGE.back - L.t], [w - 1.75, HINGE.back + HANDLE_OUT[h]]];
    return pts.map(([x, z]) => {
      const p = swung(x, z, a);
      return [edge + s * p[0], L.D - HINGE.back + p[1]];
    });
  };
  it("stays out of the next front and the wall at every angle", () => {
    let doors = 0;
    for (const d of designs.filter((q) => q.style === "doors" || q.style === "doors-drawers"))
      for (const handle of handles) {
        const L = layoutVanity(design({ ...d, handle }));
        L.fronts.forEach((f, n) => {
          if (f.kind !== "door") return;
          doors++;
          const wide = doorSwing({ w: f.x1 - f.x0, out: HANDLE_OUT[handle], free: freeBeside(L, n, { left: d.wallLeft, right: d.wallRight }) });
          expect(wide).toBeGreaterThan(1.3); // it still shows the inside
          const left = f.hinge === "left";
          const beside = L.fronts.find((g, i) => i !== n && Math.abs((left ? g.x1 : g.x0) - (left ? f.x0 : f.x1)) < 1);
          for (let k = 0; k <= 20; k++)
            for (const [x] of shape(L, n, handle, (wide * k) / 20)) {
              if (beside) expect(left ? x - beside.x1 : beside.x0 - x).toBeGreaterThan(0);
              if (left && d.wallLeft) expect(x).toBeGreaterThan(-L.W / 2);
              if (!left && d.wallRight) expect(x).toBeLessThan(L.W / 2);
            }
        });
      }
    expect(doors).toBeGreaterThan(100);
  });
});

describe("the vanity in the picture", () => {
  const stages = [[390, 320], [382, 176], [264, 368], [297, 368], [475, 585], [669, 317], [923, 820]];
  /** The same box as the scene frames: the vanity, and the plain mirror over it. */
  const shot = (d: VanityDesign, W: number, H: number) => {
    const L = layoutVanity(d);
    const floats = L.y0 > 3 && !L.toeKick;
    const body = { min: [-L.W / 2 - L.overLeft, floats ? L.y0 : 0, 0] as const, max: [L.W / 2 + L.overRight, L.counterTop + (d.sink === "vessel" ? 5 : 0), L.D + L.overFront] as const };
    const over = { half: Math.max(18, Math.min(L.W * 0.72, 44)) / 2, top: L.counterTop + 9 + Math.min(34, Math.max(25, 13 + L.W * 0.58)), least: L.counterTop + 18, out: 1 };
    const ask = sceneAsk({ W, H, az: DIRS.angle[0], el: DIRS.angle[1], body, over, picture: false, tight: false });
    return { ask, s: frameShot(ask), body };
  };
  it("is whole, and never under the button at the bottom right", () => {
    const bad: string[] = [];
    for (const [W, H] of stages)
      for (let w = 18; w <= 96; w += 6)
        for (const mount of ["floating", "standing"] as const) {
          const style = w < 24 ? "powder" : w <= 48 ? "two-drawer" : "four-drawer";
          const { ask, s, body } = shot(design({ style, width: w, mount, sink: style === "powder" ? "vessel" : "undermount" }), W, H);
          const [b] = buttonsOver(W, H).keepOff;
          let [out, under] = [0, 0];
          for (let i = 0; i <= 40; i++)
            for (let j = 0; j <= 40; j++) {
              const [px, py] = onPicture(ask, s, [body.min[0] + ((body.max[0] - body.min[0]) * i) / 40, body.min[1] + ((body.max[1] - body.min[1]) * j) / 40, body.max[2]]);
              if (px < -0.5 || px > W + 0.5 || py < -0.5 || py > H + 0.5) out++;
              // the 5 px of air around the button are not counted
              if (px > b.x0 + 5 && px < b.x1 - 5 && py > b.y0 + 5 && py < b.y1 - 5) under++;
            }
          if (out || under) bad.push(`${W}x${H} ${w} in ${mount}: ${out} outside, ${under} under the button`);
        }
    expect(bad).toEqual([]);
  });
  it("full screen: whole with the drawers out, and nothing of it behind the row of buttons at the bottom", () => {
    const bad: string[] = [];
    for (const [W, H] of [[382, 580], [594, 368], [669, 867], [951, 585], [390, 844], [1440, 900]])
      for (let w = 18; w <= 96; w += 6)
        for (const pull of [0, 13]) {
          const { ask: page, body } = shot(design({ style: w < 24 ? "powder" : w <= 48 ? "two-drawer" : "four-drawer", width: w }), W, H);
          const ask = sceneAsk({ W, H, az: DIRS.angle[0], el: DIRS.angle[1], body, over: page.over, picture: false, tight: false, big: { pull } });
          const s = frameShot(ask);
          for (const x of [body.min[0], body.max[0]])
            for (const y of [body.min[1], body.max[1]]) {
              const [px, py] = onPicture(ask, s, [x, y, body.max[2] + pull]);
              if (px < 0 || px > W || py < 0 || py > H - BIG_FOOT + 0.5) bad.push(`${W}x${H} ${w} in, out ${pull}: ${Math.round(px)}, ${Math.round(py)}`);
            }
        }
    expect(bad).toEqual([]);
  });
  it("is as big as the picture allows", () => {
    for (const [W, H] of stages) {
      const { ask, s, body } = shot(design({ width: 36 }), W, H);
      const a = onPicture(ask, s, [body.min[0], body.max[1], body.max[2]]);
      const b = onPicture(ask, s, [body.max[0], body.max[1], body.max[2]]);
      expect((b[0] - a[0]) / W).toBeGreaterThan(0.33);
    }
  });
});
