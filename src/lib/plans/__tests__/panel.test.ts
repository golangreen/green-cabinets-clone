// The iPhone app's 3D panel: src/lib/plans/native/panel.ts, built by scripts/build-ios-plans.mjs into
// plans-panel.html + plans-panel.js. The app shows the page in a WKWebView and calls window.gcPanel;
// the page answers through webkit.messageHandlers.gc ({type:"ready"}, {type:"error", message}).
//
// jsdom has no WebGL and no canvas pixels, so the scene is a fake here (the page must not make the real
// one until the first show). The real drawing is checked in the app (the -panelCheck screen).

import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Area, Materials } from "@plans/types.ts";
import { defaultKitchen, layoutArea } from "@plans/layout.ts";
import { bundleProblems } from "../../../../scripts/lib/plansBundleGuard.mjs";

const ROOT = path.resolve(__dirname, "../../../..");
const METHODS = ["show", "setView", "capture", "svgToPng", "markPage", "cropArea", "setQuality", "reset", "info"] as const;

type Fn = (...args: unknown[]) => Promise<unknown> | unknown;
type Panel = Record<(typeof METHODS)[number], Fn>;
type Win = Window & { gcPanel?: Panel; webkit?: unknown };
const win = () => window as unknown as Win;

const KITCHEN: Area = { id: "k1", kind: "kitchen", name: "Kitchen", kitchen: defaultKitchen() };
const WALNUT: Materials = { door: "slim-shaker", finish: "shinnoki-s4-pure-walnut", counter: "raphael-calacatta-statuario", hardware: "brass" };
const PNG_BYTES = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

function listen() {
  const postMessage = vi.fn();
  win().webkit = { messageHandlers: { gc: { postMessage } } };
  return postMessage;
}

/** The page with a fake scene in place of three.js. */
async function withFakeScene() {
  const scene = {
    show: vi.fn(async () => {}),
    setView: vi.fn(),
    capture: vi.fn(async () => new Blob([PNG_BYTES], { type: "image/png" })),
    resize: vi.fn(),
    dispose: vi.fn(),
    stats: {},
  };
  const createPlanScene = vi.fn<(host: HTMLElement, opts?: { interactive?: boolean }) => typeof scene>(() => scene);
  vi.doMock("../render3d", () => ({ createPlanScene }));
  await import("../native/panel");
  return { scene, createPlanScene, panel: win().gcPanel as Panel };
}

afterEach(() => {
  delete win().gcPanel;
  delete win().webkit;
  document.body.innerHTML = "";
  vi.doUnmock("../render3d");
  vi.unstubAllGlobals();
  vi.resetModules();
});

// each test imports the page afresh (slow on a busy machine)
describe("the panel page", { timeout: 60_000 }, () => {
  // the real three.js renderer is imported here
  it("registers window.gcPanel with all nine methods, and makes no 3D scene yet", async () => {
    await import("../native/panel");
    const panel = win().gcPanel;
    expect(panel).toBeTruthy();
    for (const m of METHODS) expect(typeof panel?.[m], m).toBe("function");
    expect(document.querySelector("canvas")).toBeNull();
  });

  it("tells the app it is ready", async () => {
    const post = listen();
    await import("../native/panel");
    expect(post).toHaveBeenCalledWith({ type: "ready" });
  });

  it("makes the scene on the first show, interactive, and shows the website's layout of the room", async () => {
    const { scene, createPlanScene, panel } = await withFakeScene();
    expect(createPlanScene).not.toHaveBeenCalled();
    await panel.show(JSON.stringify(KITCHEN), JSON.stringify(WALNUT));
    expect(createPlanScene).toHaveBeenCalledTimes(1);
    expect(createPlanScene.mock.calls[0][1]).toMatchObject({ interactive: true });
    expect(scene.show).toHaveBeenCalledWith(layoutArea(KITCHEN), WALNUT);
    // objects work as well as JSON text, and the one scene is reused
    await panel.show(KITCHEN, { ...WALNUT, hardware: "black" });
    expect(createPlanScene).toHaveBeenCalledTimes(1);
    expect(scene.show).toHaveBeenLastCalledWith(layoutArea(KITCHEN), { ...WALNUT, hardware: "black" });
  });

  it("a view picked before the first show is used when the room shows", async () => {
    const { scene, panel } = await withFakeScene();
    await panel.setView("front");
    expect(scene.setView).not.toHaveBeenCalled();
    await panel.show(KITCHEN, WALNUT);
    expect(scene.setView).toHaveBeenCalledWith("front");
    expect(scene.setView.mock.invocationCallOrder[0]).toBeLessThan(scene.show.mock.invocationCallOrder[0]);
    await panel.setView("top");
    expect(scene.setView).toHaveBeenLastCalledWith("top");
  });

  it("refuses an unknown view", async () => {
    const { scene, panel } = await withFakeScene();
    await panel.show(KITCHEN, WALNUT);
    await expect(Promise.resolve().then(() => panel.setView("sideways"))).rejects.toThrow();
    expect(scene.setView).not.toHaveBeenCalledWith("sideways");
  });

  it("capture gives a PNG of the room as base64, at the size and view asked", async () => {
    const { scene, panel } = await withFakeScene();
    await panel.show(KITCHEN, WALNUT);
    const b64 = await panel.capture({ width: 1600, height: 1000, view: "angle" });
    expect(b64).toBe(Buffer.from(PNG_BYTES).toString("base64"));
    expect(scene.capture).toHaveBeenCalledWith({ width: 1600, height: 1000, view: "angle", type: "image/png" });
  });

  it("capture before any room is shown is refused", async () => {
    const { panel } = await withFakeScene();
    await expect(panel.capture({ width: 1600, height: 1000, view: "front" })).rejects.toThrow();
  });

  it("a room is framed again when the panel changes shape (the app moves it between screens)", async () => {
    const observers: Array<() => void> = [];
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(private cb: () => void) {
          observers.push(() => this.cb());
        }
        observe() {}
        disconnect() {}
      },
    );
    vi.stubGlobal("requestAnimationFrame", (f: FrameRequestCallback) => {
      f(0);
      return 1;
    });
    const host = document.createElement("div");
    host.id = "stage";
    document.body.appendChild(host);
    let size = { w: 800, h: 500 };
    Object.defineProperty(host, "clientWidth", { get: () => size.w });
    Object.defineProperty(host, "clientHeight", { get: () => size.h });
    const { scene, panel } = await withFakeScene();
    await panel.setView("front");
    await panel.show(KITCHEN, WALNUT);
    scene.setView.mockClear();
    const resized = () => observers.forEach((o) => o());
    // the same shape (or a hair off): the customer's own turn of the model stays
    size = { w: 804, h: 500 };
    resized();
    expect(scene.setView).not.toHaveBeenCalled();
    // a new shape: framed for it, in the view picked
    size = { w: 390, h: 360 };
    resized();
    expect(scene.setView).toHaveBeenCalledTimes(1);
    expect(scene.setView).toHaveBeenLastCalledWith("front");
    resized();
    expect(scene.setView).toHaveBeenCalledTimes(1);
    // hidden (no size): nothing
    size = { w: 0, h: 0 };
    resized();
    expect(scene.setView).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  it("setQuality: the sent pictures come from the website's capture scene (high), never two scenes at once", async () => {
    let alive = 0;
    let most = 0;
    const made: Array<{ opts: { interactive?: boolean; quality?: string } | undefined; scene: ReturnType<typeof fakeScene> }> = [];
    function fakeScene() {
      return {
        show: vi.fn(async () => {}),
        setView: vi.fn(),
        capture: vi.fn(async () => new Blob([PNG_BYTES], { type: "image/png" })),
        resize: vi.fn(),
        dispose: vi.fn(() => {
          alive--;
        }),
        stats: {},
      };
    }
    const createPlanScene = vi.fn((_host: HTMLElement, opts?: { interactive?: boolean; quality?: string }) => {
      alive++;
      most = Math.max(most, alive);
      const scene = fakeScene();
      made.push({ opts, scene });
      return scene;
    });
    vi.doMock("../render3d", () => ({ createPlanScene }));
    await import("../native/panel");
    const panel = win().gcPanel as Panel & { setQuality: Fn; info: Fn };
    expect(typeof panel.setQuality).toBe("function");

    await panel.setView("front");
    await panel.show(KITCHEN, WALNUT);
    expect(made[0].opts).toMatchObject({ interactive: true });
    expect(made[0].opts?.quality).toBeUndefined();
    expect(panel.info()).toMatchObject({ quality: "auto", shown: true });

    // high: the live scene goes first, the capture scene is made on the next show (as captures.ts makes it)
    expect(panel.setQuality("high")).toBe(true);
    expect(made[0].scene.dispose).toHaveBeenCalledTimes(1);
    expect(alive).toBe(0);
    await expect(panel.capture({ width: 1600, height: 1000, view: "angle" })).rejects.toThrow();
    await panel.show(KITCHEN, WALNUT);
    expect(createPlanScene).toHaveBeenCalledTimes(2);
    expect(made[1].opts).toMatchObject({ interactive: false, quality: "high" });
    expect(made[1].scene.show).toHaveBeenCalledWith(layoutArea(KITCHEN), WALNUT);
    // the customer's view stays picked across scenes
    expect(made[1].scene.setView).toHaveBeenCalledWith("front");
    await panel.capture({ width: 1600, height: 1000, view: "angle" });
    expect(made[1].scene.capture).toHaveBeenCalledWith({ width: 1600, height: 1000, view: "angle", type: "image/png" });
    expect(panel.info()).toMatchObject({ quality: "high", shown: true });
    // the same quality again changes nothing
    expect(panel.setQuality("high")).toBe(true);
    expect(made[1].scene.dispose).not.toHaveBeenCalled();

    // back to the live scene
    panel.setQuality("auto");
    expect(made[1].scene.dispose).toHaveBeenCalledTimes(1);
    await panel.show(KITCHEN, WALNUT);
    expect(made[2].opts).toMatchObject({ interactive: true });
    expect(made[2].opts?.quality).toBeUndefined();
    expect(made[2].scene.setView).toHaveBeenCalledWith("front");
    expect(most).toBe(1);
    expect(() => panel.setQuality("ultra")).toThrow();
  });

  it("reset: a scene that lost its WebGL context is made afresh (same quality) on the next show; info tells", async () => {
    type Opts = { interactive?: boolean; quality?: string; onContextLost?: () => void };
    const made: Array<{ opts: Opts; scene: { show: Fn; setView: Fn; capture: Fn; resize: Fn; dispose: ReturnType<typeof vi.fn>; stats: object } }> = [];
    const createPlanScene = vi.fn((_host: HTMLElement, opts: Opts) => {
      const scene = {
        show: vi.fn(async () => {}),
        setView: vi.fn(),
        capture: vi.fn(async () => new Blob([PNG_BYTES], { type: "image/png" })),
        resize: vi.fn(),
        dispose: vi.fn(),
        stats: {},
      };
      made.push({ opts, scene });
      return scene;
    });
    vi.doMock("../render3d", () => ({ createPlanScene }));
    const postMessage = listen();
    await import("../native/panel");
    const panel = win().gcPanel as Panel & { reset: Fn; info: Fn };
    expect(typeof panel.reset).toBe("function");
    // nothing to reset yet
    expect(panel.reset()).toBe(true);

    panel.setQuality("high");
    await panel.show(KITCHEN, WALNUT);
    expect(panel.info()).toMatchObject({ quality: "high", shown: true, contextLost: false });
    made[0].opts.onContextLost?.();
    expect(panel.info()).toMatchObject({ contextLost: true });
    expect(postMessage).toHaveBeenCalledWith({ type: "error", message: "The 3D view lost its graphics" });

    expect(panel.reset()).toBe(true);
    expect(made[0].scene.dispose).toHaveBeenCalledTimes(1);
    expect(panel.info()).toMatchObject({ quality: "high", shown: false, contextLost: false });
    await expect(panel.capture({ width: 1600, height: 1000, view: "angle" })).rejects.toThrow();
    await panel.show(KITCHEN, WALNUT);
    expect(createPlanScene).toHaveBeenCalledTimes(2);
    expect(made[1].opts).toMatchObject({ interactive: false, quality: "high" });
    expect(panel.info()).toMatchObject({ quality: "high", shown: true, contextLost: false });
    await panel.capture({ width: 1600, height: 1000, view: "angle" });
    expect(made[1].scene.capture).toHaveBeenCalledTimes(1);
  });

  it("page errors reach the app", async () => {
    const post = listen();
    await import("../native/panel");
    window.dispatchEvent(new ErrorEvent("error", { message: "boom" }));
    expect(post).toHaveBeenCalledWith({ type: "error", message: expect.stringContaining("boom") });
  });
});

describe("the build writes the panel", () => {
  let dir = "";
  let html = "";
  let js = "";
  let meta: { inputs: Record<string, unknown> } = { inputs: {} };

  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "plans-panel-"));
    execFileSync(process.execPath, [path.join(ROOT, "scripts/build-ios-plans.mjs"), "--panel-only", "--out", dir, "--panel-metafile", path.join(dir, "panel-meta.json")], {
      cwd: ROOT,
      stdio: "pipe",
    });
    html = fs.readFileSync(path.join(dir, "plans-panel.html"), "utf8");
    js = fs.readFileSync(path.join(dir, "plans-panel.js"), "utf8");
    meta = JSON.parse(fs.readFileSync(path.join(dir, "panel-meta.json"), "utf8"));
  }, 180_000);

  it("writes plans-panel.html, which loads plans-panel.js", () => {
    const doc = new DOMParser().parseFromString(html, "text/html");
    const scripts = [...doc.querySelectorAll("script")].map((s) => s.getAttribute("src"));
    expect(scripts).toEqual(["plans-panel.js"]);
    expect(js.length).toBeGreaterThan(100_000);
    expect(js).toContain("gcPanel");
  });

  it("shows nothing web-like: no text, links, scrolling, selection, callouts or zoom", () => {
    const doc = new DOMParser().parseFromString(html, "text/html");
    expect(doc.body.textContent?.trim()).toBe("");
    expect(doc.querySelectorAll("a, button, input, img, p, h1, h2, h3, span").length).toBe(0);
    const viewport = doc.querySelector('meta[name="viewport"]')?.getAttribute("content") || "";
    expect(viewport).toContain("user-scalable=no");
    expect(viewport).toContain("maximum-scale=1");
    const css = [...doc.querySelectorAll("style")].map((s) => s.textContent).join("\n").replace(/\s+/g, "");
    for (const rule of ["overflow:hidden", "user-select:none", "-webkit-user-select:none", "-webkit-touch-callout:none", "-webkit-tap-highlight-color:transparent", "-webkit-text-size-adjust:none"]) expect(css, rule).toContain(rule);
  });

  it("holds no costs: no cost engine, no rates, and no package but three.js", () => {
    const inputs = Object.keys(meta.inputs);
    expect(inputs).toContain("src/lib/plans/native/panel.ts");
    expect(inputs).toContain("src/lib/plans/render3d/index.ts");
    expect(bundleProblems({ inputs, text: js }, { packages: ["three"] })).toEqual([]);
    expect(inputs.filter((p) => /_shared\/plans\/(engine|rates(\.example|\.types)?)\.ts$/.test(p))).toEqual([]);
    expect(inputs.filter((p) => p.includes("node_modules") && !p.includes("node_modules/three/"))).toEqual([]);
    expect(js).not.toContain("rates.ts");
    // the guard itself still refuses a package that is not allowed
    expect(bundleProblems({ inputs: ["node_modules/react/index.js"], text: "" }, { packages: ["three"] }).length).toBe(1);
  });
});
