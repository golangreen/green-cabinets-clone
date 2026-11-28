// Price my plans (server only): the private plan-quotes bucket.
// Paths: <id>/<kind>/<safe name> for customer files (kind plan | marked | render3d | drawing)
// and <id>/photos/<areaId>-<view>.png for AI photo renderings (<areaId>-<view>-d<time>.png
// for owner photos of unsent edits). Signed URLs only.

import { BUCKET, db } from "./db.ts";
import type { FileKind } from "./validate.ts";
import { FILE_KINDS } from "./validate.ts";

export const DAY = 24 * 60 * 60;

const EXT: Record<string, string> = {
  "application/pdf": "pdf",
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};

/** A storage-safe file name that keeps letters, digits, dot, dash and underscore and the right extension. */
export function safeName(name: string, type: string): string {
  const ext = EXT[type] || "bin";
  let base = name.normalize("NFKD").replace(/[^\x20-\x7E]/g, "");
  base = base.replace(/\.[A-Za-z0-9]{1,5}$/, ""); // drop the given extension
  base = base.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/-{2,}/g, "-").replace(/^[-.]+|[-.]+$/g, "");
  if (!base) base = "file";
  base = base.slice(0, 80);
  return `${base}.${ext}`;
}

/** Unique safe names within one request (a second "plan.pdf" becomes "plan-2.pdf"). */
export function uniqueNames(files: Array<{ name: string; type: string; kind: string }>): string[] {
  const seen = new Set<string>();
  return files.map((f) => {
    const safe = safeName(f.name, f.type);
    let candidate = safe;
    let n = 2;
    while (seen.has(`${f.kind}/${candidate}`)) {
      candidate = safe.replace(/(\.[a-z]+)$/, `-${n}$1`);
      n++;
    }
    seen.add(`${f.kind}/${candidate}`);
    return candidate;
  });
}

export function filePath(id: string, kind: FileKind, safe: string): string {
  return `${id}/${kind}/${safe}`;
}

export function photoPath(id: string, areaId: string, view: string): string {
  return `${id}/photos/${areaId}-${view}.png`;
}

/**
 * An owner photo made from unsent edits: its own file each time (so promoting it never
 * collides with the next one), kept off the customer's page until the final price goes out.
 */
export function draftPhotoPath(id: string, areaId: string, view: string): string {
  return `${id}/photos/${areaId}-${view}-d${Date.now().toString(36)}.png`;
}

export function capturePath(id: string, areaId: string, view: string): string {
  return `${id}/render3d/${areaId}-${view}.png`;
}

/**
 * A one-time upload link. No upsert: once a file is there it cannot be replaced
 * through the link. The database trigger plan_guard_upload also refuses uploads to
 * paths that were not planned, bigger than planned, over 120 MB per design, after
 * finalize, or later than 60 minutes after create (Supabase's own link lasts 2 hours).
 */
export async function signedUpload(path: string): Promise<{ signedUrl: string; token: string; path: string }> {
  const { data, error } = await db().storage.from(BUCKET).createSignedUploadUrl(path, { upsert: false });
  if (error || !data) throw new Error(`signed upload: ${error?.message || "no data"}`);
  return { signedUrl: data.signedUrl, token: data.token, path: data.path };
}

export interface StoredFile {
  name: string;
  path: string;
  type: string;
  size: number;
}

/** What is actually in the bucket for a quote, by kind. */
export async function listFiles(id: string): Promise<Record<FileKind, StoredFile[]>> {
  const out = {} as Record<FileKind, StoredFile[]>;
  await Promise.all(
    FILE_KINDS.map(async (kind) => {
      const { data, error } = await db().storage.from(BUCKET).list(`${id}/${kind}`, { limit: 200, sortBy: { column: "name", order: "asc" } });
      if (error) throw new Error(`list files: ${error.message}`);
      out[kind] = (data || [])
        .filter((o) => o.id && o.name !== ".emptyFolderPlaceholder")
        .map((o) => ({
          name: o.name,
          path: `${id}/${kind}/${o.name}`,
          type: String((o.metadata as Record<string, unknown> | null)?.mimetype || ""),
          size: Number((o.metadata as Record<string, unknown> | null)?.size || 0),
        }));
    }),
  );
  return out;
}

/** Customer plan originals are only ever downloaded (Content-Disposition: attachment), never opened inline. */
export function downloadOnly(path: string): boolean {
  return path.split("/")[1] === "plan";
}

/** Signed download URLs for many paths at once. Missing ones are left out. Plan originals are signed as downloads. */
export async function signMany(paths: string[], seconds: number): Promise<Record<string, string>> {
  const unique = Array.from(new Set(paths.filter(Boolean)));
  if (!unique.length) return {};
  const asFile = unique.filter(downloadOnly);
  const inline = unique.filter((p) => !downloadOnly(p));
  const [a, b] = await Promise.all([signBatch(inline, seconds, false), signBatch(asFile, seconds, true)]);
  return { ...a, ...b };
}

async function signBatch(paths: string[], seconds: number, download: boolean): Promise<Record<string, string>> {
  if (!paths.length) return {};
  const { data, error } = await db().storage.from(BUCKET).createSignedUrls(paths, seconds, download ? { download: true } : undefined);
  if (error) throw new Error(`sign urls: ${error.message}`);
  const out: Record<string, string> = {};
  for (const d of data || []) if (d.path && d.signedUrl && !d.error) out[d.path] = d.signedUrl;
  return out;
}

export async function download(path: string): Promise<Uint8Array | null> {
  const { data, error } = await db().storage.from(BUCKET).download(path);
  if (error || !data) return null;
  return new Uint8Array(await data.arrayBuffer());
}

export async function upload(path: string, bytes: Uint8Array, contentType: string): Promise<void> {
  const { error } = await db().storage.from(BUCKET).upload(path, bytes, { contentType, upsert: true, cacheControl: "3600" });
  if (error) throw new Error(`upload: ${error.message}`);
}

/** Remove many objects (100 per call). Returns how many the bucket removed. */
export async function removeMany(paths: string[]): Promise<number> {
  let n = 0;
  for (let i = 0; i < paths.length; i += 100) {
    const { data, error } = await db().storage.from(BUCKET).remove(paths.slice(i, i + 100));
    if (error) throw new Error(`remove files: ${error.message}`);
    n += (data || []).length;
  }
  return n;
}
