// Price my plans: still pictures of each room's 3D view, made once per look
// with one hidden scene, and reused when the design is sent.
//
// Every picture is rendered at the exact shape of the slot it fills, with the
// camera framed for that shape, so a page never has to crop it (no cut-off
// drawers). Shapes:
//   hero        16:10  1600 x 1000  angle   (PNG, file <areaId>-angle.png)
//   front       16:10  1600 x 1000  front   (PNG, file <areaId>-front.png)
//   banner      21:9   2100 x 900   angle   (JPEG, file <areaId>-banner.jpg)
//   angle-4x3   4:3    1200 x 900   angle   (JPEG, file <areaId>-angle-4x3.jpg)
//   front-4x3   4:3    1200 x 900   front   (JPEG, file <areaId>-front-4x3.jpg)
//   top-4x3     4:3    1200 x 900   top     (JPEG, file <areaId>-top-4x3.jpg)
import { useEffect, useState } from "react";
import type { Area, Materials } from "@plans/types.ts";
import { layoutArea } from "@plans/layout.ts";
import type { PlanScene, View } from "@/lib/plans/render3d";

export type CaptureView = "angle" | "front";
export interface RoomShots {
  angle: Blob;
  front: Blob;
  angleUrl: string;
  frontUrl: string;
}

export type ShotName = "hero" | "front" | "banner" | "angle-4x3" | "front-4x3" | "top-4x3";

export interface ShotShape {
  width: number;
  height: number;
  view: View;
  /** CSS aspect ratio of the slot, e.g. "16 / 10". */
  ratio: string;
  type: "image/png" | "image/jpeg";
}

export const SHOT_SHAPES: Record<ShotName, ShotShape> = {
  hero: { width: 1600, height: 1000, view: "angle", ratio: "16 / 10", type: "image/png" },
  front: { width: 1600, height: 1000, view: "front", ratio: "16 / 10", type: "image/png" },
  banner: { width: 2100, height: 900, view: "angle", ratio: "21 / 9", type: "image/jpeg" },
  "angle-4x3": { width: 1200, height: 900, view: "angle", ratio: "4 / 3", type: "image/jpeg" },
  "front-4x3": { width: 1200, height: 900, view: "front", ratio: "4 / 3", type: "image/jpeg" },
  "top-4x3": { width: 1200, height: 900, view: "top", ratio: "4 / 3", type: "image/jpeg" },
};

/** The 16:10 hero size (kept for callers that size a slot from it). */
export const CAPTURE_SIZE = { width: SHOT_SHAPES.hero.width, height: SHOT_SHAPES.hero.height };

/** Upload name of a shot. hero and front keep the names plan-render already looks for. */
export function shotFileName(areaId: string, name: ShotName): string {
  if (name === "hero") return `${areaId}-angle.png`;
  if (name === "front") return `${areaId}-front.png`;
  return `${areaId}-${name}.jpg`;
}

export interface Shot {
  name: ShotName;
  blob: Blob;
  url: string;
  shape: ShotShape;
}

const cache = new Map<string, Promise<RoomShots>>();
const shapeCache = new Map<string, Promise<Shot>>();
let scene: PlanScene | null = null;
let host: HTMLDivElement | null = null;
let queue: Promise<unknown> = Promise.resolve();
let shownKey = "";

/** Everything that changes the picture. */
export function shotKey(area: Area, m: Materials): string {
  const { name: _n, check: _c, confidence: _f, notes: _x, sources: _s, ...shape } = area;
  return JSON.stringify([shape, m.door, m.finish, m.counter, m.splash ?? "low", m.hardware]);
}

async function getScene(): Promise<PlanScene> {
  if (scene) return scene;
  const { createPlanScene } = await import("@/lib/plans/render3d");
  host = document.createElement("div");
  host.setAttribute("aria-hidden", "true");
  // Off screen but laid out, so the renderer has a real size.
  host.style.cssText = `position:fixed;left:-10000px;top:0;width:${CAPTURE_SIZE.width / 2}px;height:${CAPTURE_SIZE.height / 2}px;pointer-events:none;`;
  document.body.appendChild(host);
  scene = createPlanScene(host, { interactive: false, quality: "auto" });
  shownKey = "";
  return scene;
}

/** Runs one job at a time on the hidden scene, showing the room first when it is not on stage. */
function onStage<T>(area: Area, materials: Materials, job: (s: PlanScene) => Promise<T>): Promise<T> {
  const key = shotKey(area, materials);
  const run = queue.then(async () => {
    const s = await getScene();
    if (shownKey !== key) {
      shownKey = "";
      await s.show(layoutArea(area), materials);
      shownKey = key;
    }
    return job(s);
  });
  queue = run.catch(() => undefined);
  return run;
}

/**
 * Small pictures of a vanity frame the cabinet, not the wall: the mirror runs off the top
 * and the bottom keeps room for the room's name laid over the picture. The big pictures
 * (hero, front) keep the whole mirror for the photo look.
 */
const CABINET_FRAMED: ShotName[] = ["angle-4x3", "front-4x3", "banner"];

export function frameFor(area: Pick<Area, "kind">, name: ShotName): "all" | "cabinets" {
  return area.kind === "vanity" && CABINET_FRAMED.includes(name) ? "cabinets" : "all";
}

async function render(s: PlanScene, name: ShotName, area: Area): Promise<Shot> {
  const shape = SHOT_SHAPES[name];
  const blob = await s.capture({ width: shape.width, height: shape.height, view: shape.view, type: shape.type, quality: 0.9, frame: frameFor(area, name) });
  return { name, blob, url: URL.createObjectURL(blob), shape };
}

/** Angle and front pictures of a room at 16:10 (cached by look). Runs one at a time. */
export function roomShots(area: Area, materials: Materials): Promise<RoomShots> {
  const key = shotKey(area, materials);
  const hit = cache.get(key);
  if (hit) return hit;
  const job = onStage(area, materials, async (s) => {
    const angle = await render(s, "hero", area);
    const front = await render(s, "front", area);
    shapeCache.set(`${key}|hero`, Promise.resolve(angle));
    shapeCache.set(`${key}|front`, Promise.resolve(front));
    return { angle: angle.blob, front: front.blob, angleUrl: angle.url, frontUrl: front.url };
  });
  cache.set(key, job);
  job.catch(() => cache.delete(key));
  return job;
}

/**
 * Pictures of a room at the shapes a page needs (cached by look and shape). Each
 * one is framed for its own shape: show it in a slot of the same ratio
 * (SHOT_SHAPES[name].ratio) and nothing is cut off.
 */
export async function roomShapes(area: Area, materials: Materials, names: ShotName[] = Object.keys(SHOT_SHAPES) as ShotName[]): Promise<Record<ShotName, Shot>> {
  const key = shotKey(area, materials);
  const out = {} as Record<ShotName, Shot>;
  for (const name of names) {
    const k = `${key}|${name}`;
    let p = shapeCache.get(k);
    if (!p) {
      p = onStage(area, materials, (s) => render(s, name, area));
      shapeCache.set(k, p);
      p.catch(() => shapeCache.delete(k));
    }
    out[name] = await p;
  }
  return out;
}

export function useRoomShots(area: Area, materials: Materials): { shots: RoomShots | null; failed: boolean } {
  const key = shotKey(area, materials);
  const [state, setState] = useState<{ key: string; shots: RoomShots | null; failed: boolean }>({ key, shots: null, failed: false });
  useEffect(() => {
    let alive = true;
    setState({ key, shots: null, failed: false });
    roomShots(area, materials)
      .then((shots) => alive && setState({ key, shots, failed: false }))
      .catch(() => alive && setState({ key, shots: null, failed: true }));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state.key === key ? { shots: state.shots, failed: state.failed } : { shots: null, failed: false };
}

/** Free the hidden scene (leaving the flow). Pictures stay cached for this visit. */
export function disposeCaptureScene() {
  scene?.dispose();
  scene = null;
  shownKey = "";
  host?.remove();
  host = null;
}
