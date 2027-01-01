// Price my plans (server only): strict input validation.
// Unknown keys are dropped, numbers are bounded, strings are capped. Sizes are inches.

import { z } from "https://deno.land/x/zod@v3.22.4/mod.ts";
import type { KitchenSpec, ProjectSpec } from "../plans/types.ts";
import { cleanDrawn } from "../plans/drawn.ts";
import { HttpError } from "./http.ts";

const num = (min: number, max: number) => z.number().finite().min(min).max(max);
const int = (min: number, max: number) => z.number().int().min(min).max(max);
const text = (max: number) => z.string().trim().max(max);
const id = z.string().regex(/^[A-Za-z0-9_-]{1,48}$/);
const materialId = z.string().regex(/^[A-Za-z0-9:_.-]{1,96}$/);

const door = z.enum(["slab", "shaker", "slim-shaker"]);
const hardware = z.enum(["brass", "black", "steel", "push"]);

export const materialsSchema = z.object({
  door,
  finish: materialId,
  counter: materialId,
  hardware,
  // the stone on the wall behind the counter: missing or unknown means the 4 in strip
  splash: z.enum(["low", "full"]).optional().catch("low"),
});

const cabinetCode = z.object({
  code: text(40),
  kind: z.enum(["base", "wall", "tall", "vanity", "filler", "panel", "appliance", "other"]),
  width: num(0, 120),
  height: num(0, 144).optional(),
  depth: num(0, 60).optional(),
  qty: int(1, 100),
  label: text(120).optional(),
  confidence: num(0, 1).optional(),
});

const kitchen = z.object({
  shape: z.enum(["one-wall", "L", "U", "galley"]),
  walls: z.array(num(0, 720)).min(1).max(4),
  uppers: z.boolean(),
  upperHeight: num(12, 60),
  ceiling: num(72, 240),
  tallUnits: int(0, 12),
  island: z.object({ length: num(0, 480), depth: num(0, 120), seats: z.boolean() }).optional(),
  peninsula: z.object({ length: num(0, 480), depth: num(0, 120), seats: z.boolean() }).optional(),
  appliances: z.object({
    sink: z.boolean(),
    dishwasher: z.boolean(),
    range: z.boolean(),
    rangeWidth: num(15, 72).optional(),
    fridge: z.boolean(),
    fridgeWidth: num(18, 72).optional(),
    hood: z.boolean(),
  }),
  // asked since 2027-01; older designs do not have them
  window: z.object({ wall: int(0, 3), width: num(6, 240) }).optional(),
  across: num(36, 720).optional(),
  stops: z.object({ left: z.boolean(), right: z.boolean() }).optional(),
  cabinets: z.array(cabinetCode).max(300).optional(),
  // what stands where, piece by piece: checked by drawn.ts, like in the browser
  drawn: z.unknown().optional(),
}).refine((k) => !k.window || k.window.wall < k.walls.length, { path: ["window", "wall"], message: "The window is on a wall without cabinets" })
  .transform(({ drawn, ...k }): KitchenSpec => {
    const safe = drawn ? cleanDrawn(drawn, k) : undefined;
    return safe ? { ...k, drawn: safe } : k;
  });

const vanity = z.object({
  width: num(6, 300),
  depth: num(6, 48),
  sinks: z.union([z.literal(1), z.literal(2)]),
  mount: z.enum(["floating", "standing"]),
  height: num(6, 60).optional(),
});

const closet = z.object({
  type: z.enum(["reach-in", "walk-in"]),
  walls: z.array(num(0, 720)).min(1).max(4),
  height: num(12, 144),
  doors: z.boolean(),
});

const paneling = z.object({
  length: num(1, 1440),
  height: num(1, 240),
  style: z.enum(["flat", "shaker", "fluted"]),
});

const builtin = z.object({
  type: z.enum(["bookcase", "media", "bench", "desk", "pantry", "mudroom"]),
  length: num(1, 1440),
  height: num(1, 240),
  depth: num(1, 60),
});

const bar = z.object({
  length: num(1, 720),
  backBar: z.boolean(),
  seats: z.boolean(),
});

const area = z.object({
  id,
  kind: z.enum(["kitchen", "vanity", "closet", "paneling", "builtin", "bar"]),
  name: text(80).min(1),
  kitchen: kitchen.optional(),
  vanity: vanity.optional(),
  closet: closet.optional(),
  paneling: paneling.optional(),
  builtin: builtin.optional(),
  bar: bar.optional(),
  materials: materialsSchema.partial().optional(),
  sources: z
    .array(z.object({ page: int(0, 5000), box: z.tuple([num(0, 1000), num(0, 1000), num(0, 1000), num(0, 1000)]) }))
    .max(24)
    .optional(),
  confidence: num(0, 1).optional(),
  check: text(400).optional(),
  notes: text(2000).optional(),
  // matching rooms (typical units); more than 2 are priced by hand
  count: int(1, 999).optional(),
});

const extra = z.object({
  id,
  label: text(120).min(1),
  price: num(-1_000_000, 10_000_000),
  cost: num(0, 10_000_000).optional(),
});

const sourceSchema = z
  .object({
    pages: z.number().int().min(0).max(5000).optional(),
    files: z.number().int().min(0).max(200).optional(),
    read: z.enum(["ai", "typed", "partial", "failed"]).optional(),
    // pages the reader did not get to: any at all means the job is priced by hand
    skipped: int(0, 5000).optional(),
  })
  .optional();

// Zero rooms is allowed only for "send my plans as they are" (create checks that plans come with it).
const specBase = z.object({
  version: z.literal(1),
  areas: z.array(area).min(0).max(20),
  materials: materialsSchema,
  source: sourceSchema,
  // business jobs are priced by hand
  projectType: z.enum(["home", "business"]).optional(),
  // installation by us; missing means yes
  install: z.boolean().optional(),
  pickup: z.boolean().optional(),
  // the delivery price comes later: the server decides it from the ZIP (forZip)
  far: z.boolean().optional(),
});

/** Customers never set extras: they are dropped. */
export const customerSpecSchema = specBase;
/** The owner may add priced extras at review. */
export const ownerSpecSchema = specBase.extend({ extras: z.array(extra).max(50).optional() });

export const customerSchema = z.object({
  name: text(100).min(1),
  email: z.string().trim().toLowerCase().email().max(254),
  phone: text(40).optional(),
  address: text(240).optional(),
  zip: text(12).optional(),
  timing: text(80).optional(),
  notes: text(2000).optional(),
});

export const roleSchema = z.enum(["homeowner", "designer", "contractor"]);

export const FILE_KINDS = ["plan", "marked", "render3d", "drawing"] as const;
export type FileKind = (typeof FILE_KINDS)[number];
// No SVG: it can carry scripts. The bucket refuses it too.
export const FILE_TYPES = ["application/pdf", "image/png", "image/jpeg", "image/webp"] as const;
export const MAX_FILE_BYTES = 25 * 1024 * 1024;
/** All files of one design together. The storage trigger (plan_guard_upload) enforces the same number. */
export const MAX_TOTAL_BYTES = 120 * 1024 * 1024;
export const MAX_FILES = 40;
/** Upload links work this long after create, and only while the design is a draft (enforced in the database). */
export const UPLOAD_WINDOW_MINUTES = 60;

export const fileSchema = z.object({
  name: z.string().trim().min(1).max(200),
  type: z.enum(FILE_TYPES),
  size: int(1, MAX_FILE_BYTES),
  kind: z.enum(FILE_KINDS),
});

export const createSchema = z.object({
  spec: customerSpecSchema,
  read: z.unknown().optional(),
  customer: customerSchema,
  role: roleSchema,
  guard: z.object({ hp: z.string().max(400), elapsedMs: z.number().finite() }),
  files: z.array(fileSchema).max(MAX_FILES).default([]),
  /** Where the design was sent from. The iPhone app sends "app"; those designs stay free (pay.ts gate). */
  channel: z.enum(["web", "app"]).default("web"),
});

export const MIN_DWELL_MS = 3000;
export const MAX_READ_CHARS = 400_000;

/** Parse or throw a friendly 400. Field paths only, never values. */
export function parseOr<T>(schema: z.ZodType<T>, value: unknown, message: string): T {
  const r = schema.safeParse(value);
  if (!r.success) {
    const fields = Array.from(new Set(r.error.issues.map((i) => i.path.join(".")).filter(Boolean))).slice(0, 8);
    throw new HttpError(400, message, { fields });
  }
  return r.data;
}

export function asSpec(v: unknown): ProjectSpec {
  return v as ProjectSpec;
}

export { z };
