// Price my plans (server only): the AI photo pass. Turns a 3D capture of an
// area into a real-looking photo that keeps the exact layout and camera and
// uses exactly the picked finish and stone (their supplier photos go in as references).

import { splashShown } from "../plans/splash.ts";
import type { Area, Materials } from "../plans/types.ts";
import { redact } from "./http.ts";
import { materialName } from "./words.ts";

export const IMAGE_MODELS = ["gemini-3-pro-image", "gemini-3.1-flash-image", "gemini-nano-banana-2.1"] as const;
export type ImageModel = (typeof IMAGE_MODELS)[number];

export function defaultImageModel(): ImageModel {
  const env = Deno.env.get("PLAN_RENDER_MODEL") as ImageModel | undefined;
  return env && (IMAGE_MODELS as readonly string[]).includes(env) ? env : "gemini-3-pro-image";
}

export interface InlineImage {
  bytes: Uint8Array;
  mime: string;
}

function b64(bytes: Uint8Array): string {
  let bin = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) bin += String.fromCharCode(...bytes.subarray(i, i + step));
  return btoa(bin);
}

function fromB64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Width and height of a PNG or JPEG, or null. */
export function imageSize(bytes: Uint8Array): { w: number; h: number } | null {
  if (bytes.length > 24 && bytes[0] === 0x89 && bytes[1] === 0x50) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return { w: dv.getUint32(16), h: dv.getUint32(20) };
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    let i = 2;
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) return null;
      const marker = bytes[i + 1];
      const len = (bytes[i + 2] << 8) | bytes[i + 3];
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { h: (bytes[i + 5] << 8) | bytes[i + 6], w: (bytes[i + 7] << 8) | bytes[i + 8] };
      }
      i += 2 + len;
    }
  }
  return null;
}

export function sniffMime(bytes: Uint8Array): string {
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return "image/png";
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return "image/jpeg";
  if (bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return "image/webp";
  return "";
}

const RATIOS: Array<[string, number]> = [
  ["1:1", 1],
  ["4:3", 4 / 3],
  ["3:4", 3 / 4],
  ["3:2", 3 / 2],
  ["2:3", 2 / 3],
  ["16:9", 16 / 9],
  ["9:16", 9 / 16],
  ["5:4", 5 / 4],
  ["4:5", 4 / 5],
  ["21:9", 21 / 9],
];

export function nearestRatio(w: number, h: number): string {
  if (!w || !h) return "4:3";
  const r = w / h;
  let best = RATIOS[0];
  for (const c of RATIOS) if (Math.abs(Math.log(c[1] / r)) < Math.abs(Math.log(best[1] / r))) best = c;
  return best[0];
}

const DOOR: Record<string, string> = {
  slab: "flat slab doors and drawer fronts: one smooth flat panel each, no frame, no profile, no grooves",
  shaker:
    "Shaker doors and drawer fronts: a flat recessed center panel inside a wide flat square frame (about 2.5 inches), crisp square inside edges",
  "slim-shaker":
    "slim Shaker doors and drawer fronts: a flat recessed center panel inside a narrow flat square frame (about 1 inch), crisp square inside edges",
};

const HARDWARE: Record<string, string> = {
  brass: "slim warm brushed brass bar pulls",
  black: "slim matte black bar pulls",
  steel: "slim brushed stainless steel bar pulls",
  push: "no handles or knobs at all (push to open), every front is smooth",
};

function subject(area: Area): { what: string; room: string; extra: string[] } {
  const extra: string[] = [];
  switch (area.kind) {
    case "kitchen": {
      const ap = area.kitchen?.appliances;
      const apps = ap
        ? [ap.range && "a range", ap.hood && "a range hood", ap.fridge && "a refrigerator", ap.dishwasher && "a dishwasher", ap.sink && "an undermount sink with a faucet"].filter(Boolean)
        : [];
      if (apps.length) extra.push(`Where the model shows appliances, show real stainless steel appliances of the same size in the same place: ${apps.join(", ")}.`);
      if (area.kitchen?.island) extra.push(area.kitchen.island.seats ? "The island has an overhang with simple stools." : "The island has no seating.");
      return { what: "kitchen cabinetry", room: "a bright, calm, high-end kitchen", extra };
    }
    case "vanity": {
      const v = area.vanity;
      extra.push(`${v?.sinks === 2 ? "Two undermount sinks, each with a faucet," : "One undermount sink with a faucet"} on the vanity top, and a simple mirror above.`);
      if (v?.mount === "floating") extra.push("The vanity is wall hung: keep the open floor under it.");
      return { what: "bathroom vanity", room: "a bright, calm bathroom with simple light tile", extra };
    }
    case "closet":
      return { what: "closet cabinetry", room: "a calm, bright dressing room", extra: ["Keep the hanging rods, shelves and drawers exactly where the model shows them, with a few neatly hung clothes at most."] };
    case "paneling":
      return { what: "wood wall paneling", room: "a calm, bright living space", extra };
    case "builtin": {
      const words: Record<string, string> = {
        bookcase: "built-in bookcase",
        media: "built-in media wall",
        bench: "built-in bench",
        desk: "built-in desk",
        pantry: "built-in pantry",
        mudroom: "built-in mudroom lockers",
      };
      return { what: words[area.builtin?.type || "bookcase"] || "built-in cabinetry", room: "a calm, bright home interior", extra: ["Open shelves may hold a few books or bowls, kept sparse."] };
    }
    case "bar":
      return { what: "bar cabinetry", room: "a warm, calm, high-end bar area", extra };
  }
}

/** Interleaved labels and images, in order: 3D capture, finish swatch, counter swatch, then the instructions. */
export function buildParts(input: {
  area: Area;
  materials: Materials;
  capture: InlineImage;
  finish: InlineImage | null;
  counter: InlineImage | null;
  hardware: string;
  hasCounter: boolean;
}): Array<Record<string, unknown>> {
  const { area, materials } = input;
  const s = subject(area);
  const finish = materialName(materials.finish);
  const counter = materialName(materials.counter);
  const parts: Array<Record<string, unknown>> = [];
  const img = (i: InlineImage) => ({ inline_data: { mime_type: i.mime, data: b64(i.bytes) } });

  let n = 1;
  parts.push({ text: `Image ${n}: a 3D model of the ${s.what}. This is the layout, the camera and the cabinet design to keep.` });
  parts.push(img(input.capture));
  const finishNo = input.finish ? ++n : 0;
  if (input.finish) {
    parts.push({ text: `Image ${finishNo}: the exact cabinet finish (${finish.brand} ${finish.name}). A flat supplier sample photo.` });
    parts.push(img(input.finish));
  }
  const counterNo = input.counter && input.hasCounter ? ++n : 0;
  if (input.counter && input.hasCounter) {
    parts.push({ text: `Image ${counterNo}: the exact countertop stone (${counter.name}). A flat supplier sample photo.` });
    parts.push(img(input.counter));
  }

  const finishLine = finish.brand === "Painted"
    ? `Every cabinet door, drawer front, panel and visible cabinet side is painted ${finish.name.toLowerCase()}${finish.hex ? ` (${finish.hex})` : ""}, smooth satin paint, no wood grain showing.`
    : finishNo
      ? `Every cabinet door, drawer front, panel and visible cabinet side uses exactly the finish in image ${finishNo}: the same color, the same wood grain or pattern at the same real-world scale, the same sheen. Keep the grain direction image 1 shows. Do not shift the color warmer, cooler, lighter or darker.`
      : `Every cabinet door, drawer front, panel and visible cabinet side uses the ${finish.brand} ${finish.name} finish.`;

  let counterLine = "";
  if (input.hasCounter) {
    if (materials.counter === "none") counterLine = "There is no stone countertop.";
    else if (materials.counter === "own") counterLine = "The countertop is plain white quartz, 1.5 inches thick.";
    else if (counterNo) counterLine = `Every countertop surface and its edges use exactly the stone in image ${counterNo}: the same base color, the same veining pattern, scale and direction. A 1.5 inch thick slab with a square, eased edge.`;
    else counterLine = `The countertop is ${counter.name} stone, 1.5 inches thick.`;
  }

  // the wall behind the counters: only the stone that is in the price
  const wall = input.hasCounter ? splashShown(materials, area.kind) : "none";
  const wallLine =
    wall === "full"
      ? "The same stone covers the wall from the countertop up to the wall cabinets and the hood, exactly where image 1 shows it. No tile."
      : wall === "low"
        ? "A 4 inch high strip of the same stone stands on the countertop along the wall. The wall above it is plain painted. No tile."
        : "";

  const rules = [
    `Make a real photograph of ${s.room}, built exactly from image 1.`,
    "Keep exactly from image 1: the camera position, lens, angle and framing; the room shape; every cabinet's position, width, height and depth; the number of doors and drawers on every cabinet and how they are split; the countertop outline; the appliance positions; any openings and windows. Do not add, remove, merge, split, resize or move any cabinet, door, drawer, shelf, panel or appliance.",
    `Door style: ${DOOR[materials.door] || DOOR.slab}.`,
    finishLine,
    counterLine,
    wallLine,
    input.hardware === "push"
      ? `Hardware: ${HARDWARE.push}.`
      : `Hardware: ${HARDWARE[input.hardware] || HARDWARE.brass}, placed where image 1 shows handles, the same on every door and drawer.`,
    ...s.extra,
    "Walls soft white, floor light natural oak or pale stone, ceiling white. Soft natural daylight, gentle realistic shadows and reflections, true-to-life colors, sharp focus, high-end interior magazine look.",
    "No people, no animals, no text, no numbers, no labels, no logos, no watermarks, no measurement lines. No clutter, and no plants or decor covering any cabinet. Do not change the camera.",
  ].filter(Boolean);
  parts.push({ text: rules.join("\n") });
  return parts;
}

export interface Generated {
  bytes: Uint8Array;
  mime: string;
  model: string;
}

export async function generatePhoto(parts: Array<Record<string, unknown>>, aspectRatio: string, model: ImageModel): Promise<Generated> {
  // A separate paid key for images may be set; image models have no free tier.
  const key = Deno.env.get("GEMINI_IMAGE_API_KEY") || Deno.env.get("GEMINI_API_KEY");
  if (!key) throw new Error("image model is not configured");
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 140_000);
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      signal: ctrl.signal,
      body: JSON.stringify({
        contents: [{ role: "user", parts }],
        generationConfig: { responseModalities: ["TEXT", "IMAGE"], imageConfig: { aspectRatio } },
      }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`image model ${model} ${res.status}: ${redact(String(body?.error?.message || "")).slice(0, 900)}`);
    const cand = body?.candidates?.[0];
    for (const part of cand?.content?.parts || []) {
      const d = part.inlineData || part.inline_data;
      if (d?.data) return { bytes: fromB64(d.data), mime: d.mimeType || d.mime_type || "image/png", model };
    }
    throw new Error(`image model ${model} returned no image (${cand?.finishReason || body?.promptFeedback?.blockReason || "unknown"})`);
  } finally {
    clearTimeout(timer);
  }
}
