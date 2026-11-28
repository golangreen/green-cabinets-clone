// Dev-only visual test page for the 3D renderer: render-lab.html (npx vite, then /render-lab.html).
// ?only=<scene> renders one scene; ?live=<scene> opens it interactively; ?views=1 adds front and top captures;
// ?frame=cabinets frames like the small vanity pictures (captures.ts).
import { layoutArea, defaultKitchen } from "@plans/layout.ts";
import type { Area, AreaLayout, Materials } from "@plans/types.ts";
import { createPlanScene, type View } from "./index";

interface LabScene {
  name: string;
  area: Area;
  materials: Materials;
  /** Edits the auto layout (pieces the layout code may produce: peninsulas, wide corners, panels). */
  edit?: (l: AreaLayout) => AreaLayout;
}

const k = defaultKitchen();

export const LAB_SCENES: LabScene[] = [
  {
    name: "l-kitchen-island",
    area: { id: "a1", kind: "kitchen", name: "Kitchen", kitchen: { ...k, shape: "L", walls: [156, 120], island: { length: 96, depth: 40, seats: true } } },
    materials: { finish: "tafisa-sheer-beauty", door: "slim-shaker", counter: "raphael-calacatta-statuario", hardware: "brass" },
  },
  {
    name: "u-kitchen",
    area: { id: "a2", kind: "kitchen", name: "Kitchen", kitchen: { ...k, shape: "U", walls: [120, 156, 120], appliances: { ...k.appliances, rangeWidth: 36 } } },
    materials: { finish: "shinnoki-s4-pure-walnut", door: "slab", counter: "raphael-marin-black", hardware: "black" },
  },
  {
    name: "galley",
    area: { id: "a3", kind: "kitchen", name: "Kitchen", kitchen: { ...k, shape: "galley", walls: [144, 132] } },
    materials: { finish: "paint:navy", door: "shaker", counter: "raphael-venatino-white", hardware: "steel" },
  },
  {
    name: "one-wall",
    area: { id: "a4", kind: "kitchen", name: "Kitchen", kitchen: { ...k, shape: "one-wall", walls: [168], tallUnits: 1 } },
    materials: { finish: "tafisa-white--", door: "slab", counter: "raphael-calacatta-milano", hardware: "push" },
  },
  {
    name: "vanity-48-floating",
    area: { id: "a5", kind: "vanity", name: "Primary bath vanity", vanity: { width: 48, depth: 21, sinks: 1, mount: "floating" } },
    materials: { finish: "shinnoki-s4-natural-oak", door: "slab", counter: "raphael-venatino-white", hardware: "brass" },
  },
  {
    name: "walk-in-closet",
    area: { id: "a6", kind: "closet", name: "Walk-in closet", closet: { type: "walk-in", walls: [96, 120, 96], height: 84, doors: false } },
    materials: { finish: "tafisa-cashmere", door: "slab", counter: "none", hardware: "brass" },
  },
  {
    name: "shaker-paneling",
    area: { id: "a7", kind: "paneling", name: "Living room paneling", paneling: { length: 144, height: 96, style: "shaker" } },
    materials: { finish: "paint:warm-white", door: "shaker", counter: "none", hardware: "push" },
  },
  {
    name: "media-builtin",
    area: { id: "a8", kind: "builtin", name: "Media wall", builtin: { type: "media", length: 132, height: 96, depth: 16 } },
    materials: { finish: "tafisa-tuxedo", door: "slab", counter: "none", hardware: "brass" },
  },
  {
    name: "bar-back-bar",
    area: { id: "a9", kind: "bar", name: "Bar", bar: { length: 108, backBar: true, seats: true } },
    materials: { finish: "tafisa-black", door: "shaker", counter: "raphael-patagonia", hardware: "brass" },
  },
];

/** Variants for a robustness sweep: render-lab.html?set=extra */
export const EXTRA_SCENES: LabScene[] = [
  {
    name: "peninsula",
    area: { id: "e11", kind: "kitchen", name: "Kitchen", kitchen: { ...k, shape: "L", walls: [132, 120], peninsula: { length: 60, depth: 40, seats: true } } },
    materials: { finish: "egger-u961-st2", door: "slim-shaker", counter: "raphael-calacatta-milano", hardware: "brass" },
  },
  {
    name: "corners-bbc",
    area: { id: "e12", kind: "kitchen", name: "Kitchen", kitchen: { ...k, shape: "U", walls: [96, 132, 96], tallUnits: 1 } },
    materials: { finish: "tafisa-white--", door: "shaker", counter: "raphael-marin-black", hardware: "black" },
  },
  { name: "desk", area: { id: "e1", kind: "builtin", name: "Desk", builtin: { type: "desk", length: 84, height: 30, depth: 24 } }, materials: { finish: "tafisa-sheer-beauty", door: "slab", counter: "none", hardware: "black" } },
  { name: "bench", area: { id: "e2", kind: "builtin", name: "Bench", builtin: { type: "bench", length: 72, height: 18, depth: 18 } }, materials: { finish: "paint:sage", door: "shaker", counter: "none", hardware: "brass" } },
  { name: "pantry", area: { id: "e3", kind: "builtin", name: "Pantry", builtin: { type: "pantry", length: 60, height: 90, depth: 24 } }, materials: { finish: "tafisa-cashmere", door: "slim-shaker", counter: "none", hardware: "steel" } },
  { name: "mudroom", area: { id: "e4", kind: "builtin", name: "Mudroom", builtin: { type: "mudroom", length: 72, height: 84, depth: 18 } }, materials: { finish: "paint:greige", door: "shaker", counter: "none", hardware: "black" } },
  { name: "reach-in-doors", area: { id: "e5", kind: "closet", name: "Hall closet", closet: { type: "reach-in", walls: [72], height: 96, doors: true } }, materials: { finish: "paint:soft-white", door: "shaker", counter: "none", hardware: "brass" } },
  { name: "fluted-paneling", area: { id: "e6", kind: "paneling", name: "Fluted wall", paneling: { length: 96, height: 96, style: "fluted" } }, materials: { finish: "shinnoki-s4-natural-oak", door: "slab", counter: "none", hardware: "push" } },
  { name: "flat-paneling", area: { id: "e7", kind: "paneling", name: "Flat wall", paneling: { length: 120, height: 60, style: "flat" } }, materials: { finish: "tafisa-tuxedo", door: "slab", counter: "none", hardware: "push" } },
  { name: "vanity-72-double", area: { id: "e8", kind: "vanity", name: "Double vanity", vanity: { width: 72, depth: 22, sinks: 2, mount: "standing" } }, materials: { finish: "paint:navy", door: "shaker", counter: "raphael-calacatta-statuario", hardware: "brass" } },
  { name: "bar-only", area: { id: "e9", kind: "bar", name: "Bar", bar: { length: 84, backBar: false, seats: true } }, materials: { finish: "shinnoki-s4-pure-walnut", door: "slab", counter: "raphael-marin-black", hardware: "steel" } },
  { name: "vanity-36-slim", area: { id: "e13", kind: "vanity", name: "Primary bath vanity", vanity: { width: 36, depth: 21, sinks: 1, mount: "floating" } }, materials: { finish: "tafisa-sheer-beauty", door: "slim-shaker", counter: "raphael-calacatta-statuario", hardware: "brass" } },
  { name: "one-wall-25ft", area: { id: "e14", kind: "kitchen", name: "Kitchen", kitchen: { ...k, shape: "one-wall", walls: [300], tallUnits: 2 } }, materials: { finish: "egger-u961-st2", door: "slab", counter: "raphael-calacatta-milano", hardware: "black" } },
  { name: "l-25ft-island", area: { id: "e15", kind: "kitchen", name: "Kitchen", kitchen: { ...k, shape: "L", walls: [300, 144], island: { length: 120, depth: 42, seats: true } } }, materials: { finish: "tafisa-sheer-beauty", door: "shaker", counter: "raphael-marin-black", hardware: "steel" } },
  {
    name: "closet-hang-field",
    area: { id: "e16", kind: "closet", name: "Walk-in closet", closet: { type: "walk-in", walls: [96, 120, 96], height: 96, doors: false } },
    materials: { finish: "tafisa-cashmere", door: "slab", counter: "none", hardware: "brass" },
    // the layout's hang field (when it sets one) wins over the 3D view's own pattern
    edit: (l) => ({ ...l, runs: l.runs.map((r, ri) => ({ ...r, pieces: r.pieces.map((p) => (p.kind === "closet-hang" ? { ...p, hang: ri === 1 ? "single" : "double" } : p)) })) }),
  },
  { name: "l-talls-42", area: { id: "e10", kind: "kitchen", name: "Kitchen", kitchen: { ...k, walls: [180, 132], tallUnits: 2, upperHeight: 42, ceiling: 108 } }, materials: { finish: "tafisa-black", door: "slab", counter: "own", hardware: "brass" } },
];

interface LabResult {
  name: string;
  view: View | "close";
  dataUrl: string;
  textureMs: number;
  buildMs: number;
  captureMs: number;
  calls: number;
  triangles: number;
  sources: Record<string, string>;
}

declare global {
  interface Window {
    __lab: { done: boolean; results: LabResult[]; error?: string };
  }
}

function blobToDataUrl(b: Blob): Promise<string> {
  return new Promise((resolve) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.readAsDataURL(b);
  });
}

async function runGrid() {
  const params = new URLSearchParams(location.search);
  const only = params.get("only");
  const extraViews = params.get("views") === "1";
  const w = Number(params.get("w") || 1200);
  const h = Number(params.get("h") || 800);
  const status = document.getElementById("status")!;
  const grid = document.getElementById("grid")!;
  const stage = document.getElementById("stage")!;
  window.__lab = { done: false, results: [] };
  const plan = createPlanScene(stage, {
    interactive: false,
    quality: (params.get("q") as "high" | "low") || "high",
    background: params.get("bg") ? `#${params.get("bg")}` : undefined,
    shadows: params.get("sm") === "pcf" ? "pcf" : undefined,
  });
  (window as unknown as { __plan: unknown }).__plan = plan;
  const dbg = (plan as unknown as { __debug: { gtao: { output: number } | null } }).__debug;
  if (params.get("ao") && dbg.gtao) dbg.gtao.output = Number(params.get("ao"));
  const pool = params.get("set") === "extra" ? EXTRA_SCENES : LAB_SCENES;
  const list = pool.filter((s) => !only || only.split(",").includes(s.name));
  for (const s of list) {
    status.textContent = `Rendering ${s.name}...`;
    const layout = s.edit ? s.edit(layoutArea(s.area)) : layoutArea(s.area);
    // ?finish= and ?door= try another finish or door style on every scene
    const mats = { ...s.materials, ...(params.get("finish") ? { finish: params.get("finish")! } : {}), ...(params.get("door") ? { door: params.get("door") as Materials["door"] } : {}) };
    await plan.show(layout, mats);
    tune(plan, params);
    const cam = params.get("cam");
    const views: Array<View | "close"> = cam ? ["close"] : extraViews ? ["angle", "front", "top"] : ["angle"];
    for (const v of views) {
      if (v === "close") {
        // ?cam=x,y,z&tgt=x,y,z&fov=30 : a close-up from a fixed camera (world inches)
        const d = (plan as unknown as { __debug: { look: (p: [number, number, number], t: [number, number, number], fov: number) => void } }).__debug;
        const c = cam!.split(",").map(Number) as [number, number, number];
        const t = (params.get("tgt") || "0,40,0").split(",").map(Number) as [number, number, number];
        d.look(c, t, Number(params.get("fov") || 30));
      }
      const t0 = performance.now();
      const frame = params.get("frame") === "cabinets" ? "cabinets" : undefined;
      const blob = await plan.capture({ width: w, height: h, view: v === "close" ? undefined : v, frame });
      const captureMs = Math.round(performance.now() - t0);
      const dataUrl = await blobToDataUrl(blob);
      const st = plan.stats;
      const r: LabResult = { name: s.name, view: v, dataUrl, textureMs: st.textureMs, buildMs: st.buildMs, captureMs, calls: st.calls, triangles: st.triangles, sources: st.sources };
      window.__lab.results.push(r);
      const fig = document.createElement("figure");
      fig.innerHTML = `<img alt="${s.name} ${v}" src="${dataUrl}"><figcaption><b>${s.name} (${v})</b><span>${s.materials.finish}, ${s.materials.door}, ${s.materials.counter}, ${s.materials.hardware} | tex ${st.textureMs} ms, build ${st.buildMs} ms, capture ${captureMs} ms, ${st.calls} calls, ${Math.round(st.triangles / 1000)}k tris, ${Object.entries(st.sources).map(([a, b]) => `${a}: ${b}`).join(", ")}</span></figcaption>`;
      grid.appendChild(fig);
    }
  }
  plan.dispose();
  status.textContent = `Done: ${window.__lab.results.length} renders`;
  window.__lab.done = true;
}

/** Lighting overrides for tuning by eye: ?exp=&key=&hemi=&env=&fill=&rim= (multipliers of PI where physical). */
function tune(plan: unknown, params: URLSearchParams) {
  const d = (plan as { __debug: { renderer: { toneMappingExposure: number }; scene: { environmentIntensity: number }; rig: Record<string, { intensity: number }> } }).__debug;
  const num = (k: string) => (params.get(k) !== null ? Number(params.get(k)) : null);
  const exp = num("exp");
  if (exp !== null) d.renderer.toneMappingExposure = exp;
  const env = num("env");
  if (env !== null) d.scene.environmentIntensity = env;
  for (const k of ["key", "hemi", "fill", "rim"]) {
    const v = num(k);
    if (v !== null) d.rig[k].intensity = v * Math.PI;
  }
  const fl = num("floor");
  const dd = d as unknown as { floor: { material: { color: { setScalar: (v: number) => void }; clearcoat: number; envMapIntensity: number; roughness: number } } };
  if (fl !== null) dd.floor.material.color.setScalar(fl);
  const fcc = num("fcc");
  if (fcc !== null) dd.floor.material.clearcoat = fcc;
  const fenv = num("fenv");
  if (fenv !== null) dd.floor.material.envMapIntensity = fenv;
  // ?nomap=1 drops the finish photo (to tell texture shimmer from geometry aliasing)
  if (params.get("nomap")) {
    (d.scene as unknown as { traverse: (f: (o: { material?: { name?: string; map: unknown; needsUpdate: boolean } }) => void) => void }).traverse((o) => {
      const m = o.material;
      if (m && m.name?.startsWith("front:")) {
        m.map = null;
        m.needsUpdate = true;
      }
    });
  }
  const sr = num("sr");
  const key = d.rig.key as unknown as { shadow: { radius: number; blurSamples: number; intensity: number; needsUpdate: boolean } };
  if (sr !== null) key.shadow.radius = sr;
  const si = num("si");
  if (si !== null) key.shadow.intensity = si;
  const bs = num("bs");
  if (bs !== null) key.shadow.blurSamples = bs;
}

async function runLive(name: string) {
  const s = LAB_SCENES.find((x) => x.name === name) || LAB_SCENES[0];
  const live = document.getElementById("live")!;
  live.style.display = "block";
  const plan = createPlanScene(live, { interactive: true });
  await plan.show(layoutArea(s.area), s.materials);
  document.getElementById("status")!.textContent = `${s.name}: drag to turn, scroll to zoom`;
  const views = document.getElementById("views")!;
  for (const v of ["angle", "front", "top"] as View[]) {
    const b = document.createElement("button");
    b.textContent = v;
    b.onclick = () => plan.setView(v);
    views.appendChild(b);
  }
  window.__lab = { done: true, results: [] };
}

const live = new URLSearchParams(location.search).get("live");
(live ? runLive(live) : runGrid()).catch((e) => {
  window.__lab = { done: true, results: window.__lab?.results || [], error: String(e?.stack || e) };
  document.getElementById("status")!.textContent = `Error: ${e}`;
});
