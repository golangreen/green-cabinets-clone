// Price my plans: AI photo renderings after a design is sent.
//
// POST { id, viewToken | adminToken, areaId, view: "angle" | "front", finishImage?, counterImage?, hardware?, model? }
// Loads the stored 3D capture <id>/render3d/<areaId>-<view>.png, fetches the
// finish and countertop supplier photos (allow-listed hosts only), asks a
// Gemini image model for a real-looking photo that keeps the exact layout and
// camera, saves it to <id>/photos/<areaId>-<view>.png and returns a signed URL.
//
// Every attempt counts, failed ones too (no free retry loop), in plan_events:
//   customers: 3 tries per area and view, 12 per design, 12 per connection (IP) per day,
//              60 per day for all customers together;
//   owner (admin link): 60 per design, 60 per IP per hour, 40 per day, may pick the model.
// While the owner has unsent edits (draft_spec), owner photos are made from the draft and
// saved as draft photos (renders key "draft:<area>-<view>", own file): the customer's page
// shows them only after the final price goes out (plan-quote send-final promotes them).
// Test designs (customer email @resend.dev) get no photos unless PLAN_TEST_RENDERS=1;
// when it is on they count like any other.
// Errors carry a `code`: render-room-limit, render-design-limit, too-many-tries,
// busy-today, test-mode.

import { hasCounter, resolveMaterials } from "../_shared/plans/catalog.ts";
import type { ProjectSpec } from "../_shared/plans/types.ts";
import { FOREVER, isUuid, limit, type Limit, loadQuote, putJson, type QuoteRow } from "../_shared/plans-server/db.ts";
import { isTestCustomer } from "../_shared/plans-server/emails.ts";
import { HttpError, ipOf, json, readJson, redact, serve } from "../_shared/plans-server/http.ts";
import { buildParts, defaultImageModel, generatePhoto, IMAGE_MODELS, type ImageModel, imageSize, nearestRatio, sniffMime } from "../_shared/plans-server/render.ts";
import { capturePath, DAY, download, draftPhotoPath, photoPath, removeMany, signMany, upload } from "../_shared/plans-server/storage.ts";
import { fetchSwatch } from "../_shared/plans-server/swatch.ts";
import { looksLikeToken } from "../_shared/plans-server/tokens.ts";
import { parseOr, z } from "../_shared/plans-server/validate.ts";

const HOUR = 3600;
const CUSTOMER_LIMITS: Limit[] = [
  { scope: "quote-detail", max: 3, seconds: FOREVER },
  { scope: "quote", max: 12, seconds: FOREVER },
  { scope: "ip", max: 12, seconds: DAY, name: "ip-day" },
  { scope: "global", max: 60, seconds: DAY },
];
const OWNER_LIMITS: Limit[] = [
  { scope: "quote", max: 60, seconds: FOREVER },
  { scope: "ip", max: 60, seconds: HOUR },
  { scope: "global", max: 40, seconds: DAY },
];
/** Owner dry runs never call the model; they are only held to a per-IP limit. */
const DRY_LIMITS: Limit[] = [{ scope: "ip", max: 60, seconds: HOUR }];
const MAX_CAPTURE = 12 * 1024 * 1024;

const LIMIT_WORDS: Record<string, [string, string]> = {
  "quote-detail": ["We already made 3 tries at this photo. Your design page shows what we have.", "render-room-limit"],
  quote: ["We already made all the photos for this design. Your page shows them.", "render-design-limit"],
  "ip-day": ["We have made a lot of photos for this internet connection today. Your 3D views show your exact materials, and you can try again tomorrow.", "too-many-tries"],
  ip: ["Too many photos in the last hour. Please try again a little later.", "too-many-tries"],
  global: ["We have made a lot of photos today. Your 3D views show your exact materials, and you can try again tomorrow.", "busy-today"],
  detail: ["Too many photos. Please try again tomorrow.", "too-many-tries"],
};

const schema = z.object({
  id: z.string(),
  viewToken: z.string().optional(),
  adminToken: z.string().optional(),
  areaId: z.string().regex(/^[A-Za-z0-9_-]{1,48}$/),
  view: z.enum(["angle", "front"]),
  finishImage: z.string().max(2000).optional(),
  counterImage: z.string().max(2000).optional(),
  hardware: z.enum(["brass", "black", "steel", "push"]).optional(),
  model: z.enum(IMAGE_MODELS).optional(),
  /** Owner only: show what would be sent to the model, without calling it. */
  dryRun: z.boolean().optional(),
});

Deno.serve(
  serve("plan-render", async (req) => {
    if (req.method !== "POST") throw new HttpError(405, "Not allowed.");
    const d = parseOr(schema, await readJson(req, 16 * 1024), "Please check the request and try again.");
    if (!isUuid(d.id)) throw new HttpError(404, "We could not find that design. Please check the link.");

    // The owner's link wins when both are sent.
    const owner = looksLikeToken(d.adminToken);
    const row: QuoteRow = owner ? await loadQuote(d.id, d.adminToken, "admin") : await loadQuote(d.id, d.viewToken, "view");
    if (row.status === "draft") throw new HttpError(409, "Send your design first, then we make the photos.");

    // The owner's photos follow the owner's unsent edits; the customer's follow what they have.
    const draft = owner && row.draft_spec ? (row.draft_spec as unknown as ProjectSpec) : null;
    const spec = (draft || row.spec) as unknown as ProjectSpec;
    const area = (spec.areas || []).find((a) => a.id === d.areaId);
    if (!area) throw new HttpError(404, "We could not find that room in your design.");

    const dryRun = owner && d.dryRun === true;
    if (!dryRun && isTestCustomer(row.customer?.email) && Deno.env.get("PLAN_TEST_RENDERS") !== "1") {
      throw new HttpError(403, "Photo renderings are off for test designs.", { code: "test-mode" });
    }

    // Count the attempt before any work: a failure below still uses it up.
    const kind = dryRun ? "render-dry" : owner ? "render-owner" : "render";
    const detail = `${d.areaId}:${d.view}`;
    const ip = ipOf(req);
    const over = await limit(kind, ip, dryRun ? DRY_LIMITS : owner ? OWNER_LIMITS : CUSTOMER_LIMITS, row.id, detail);
    if (over) {
      const [message, code] = LIMIT_WORDS[over] || LIMIT_WORDS.detail;
      throw new HttpError(429, message, { code });
    }

    try {
      const capture = await download(capturePath(row.id, d.areaId, d.view));
      if (!capture || capture.byteLength > MAX_CAPTURE || !sniffMime(capture)) {
        throw new HttpError(404, "We need the 3D view of this room first.");
      }
      const materials = resolveMaterials(spec, area);
      const withCounter = hasCounter(area.kind) && materials.counter !== "none";
      const [finish, counter] = await Promise.all([
        materials.finish.startsWith("paint:") ? Promise.resolve(null) : fetchSwatch(d.finishImage),
        withCounter && !["none", "own"].includes(materials.counter) ? fetchSwatch(d.counterImage) : Promise.resolve(null),
      ]);
      const size = imageSize(capture);
      const parts = buildParts({
        area,
        materials,
        capture: { bytes: capture, mime: sniffMime(capture) },
        finish,
        counter,
        hardware: d.hardware || materials.hardware,
        hasCounter: hasCounter(area.kind),
      });
      const model: ImageModel = owner && d.model ? d.model : defaultImageModel();
      const aspectRatio = nearestRatio(size?.w || 0, size?.h || 0);
      if (dryRun) {
        return json({
          ok: true,
          dryRun: true,
          model,
          aspectRatio,
          capture: size,
          images: parts
            .map((p) => (p.inline_data as { mime_type: string; data: string } | undefined))
            .filter(Boolean)
            .map((i) => ({ mime: i!.mime_type, base64Chars: i!.data.length })),
          prompt: parts.map((p) => p.text).filter(Boolean).join("\n"),
        });
      }
      const photo = await generatePhoto(parts, aspectRatio, model);

      const key = `${d.areaId}-${d.view}`;
      const renderKey = draft ? `draft:${key}` : key;
      const path = draft ? draftPhotoPath(row.id, d.areaId, d.view) : photoPath(row.id, d.areaId, d.view);
      await upload(path, photo.bytes, sniffMime(photo.bytes) || photo.mime);
      const createdAt = new Date().toISOString();
      await putJson(row.id, "renders", renderKey, {
        path,
        areaId: d.areaId,
        view: d.view,
        model: photo.model,
        by: owner ? "owner" : "customer",
        finish: materials.finish,
        counter: materials.counter,
        swatches: { finish: Boolean(finish), counter: Boolean(counter) },
        createdAt,
        ...(draft ? { draft: true } : {}),
      });
      // The file this photo replaced (an earlier draft photo, or a promoted one) is not used any more.
      const before = String(((row.renders || {})[renderKey] as { path?: string } | undefined)?.path || "");
      if (before && before !== path && before.startsWith(`${row.id}/photos/`)) await removeMany([before]).catch(() => {});
      const urls = await signMany([path], DAY);
      return json({ ok: true, key, areaId: d.areaId, view: d.view, url: urls[path], createdAt, ...(owner ? { model: photo.model, ...(draft ? { draft: true } : {}) } : {}) });
    } catch (e) {
      // The attempt stays counted (no refunds), so a failing photo cannot be retried forever.
      if (e instanceof HttpError) throw e;
      const why = logCause(e);
      throw new HttpError(502, "We could not make the photo right now. Please try again in a minute.", owner ? { detail: why } : undefined);
    }
  }),
);

/** Log a short, redacted reason (no keys, tokens or emails) and return it. */
function logCause(e: unknown): string {
  const msg = redact(e instanceof Error ? e.message : String(e)).slice(0, 900);
  console.error("plan-render", msg);
  return msg;
}
