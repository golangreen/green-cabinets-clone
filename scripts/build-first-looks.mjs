// Price my plans: our own small copy of every supplier photo, so a picked finish or countertop
// shows at once. Each one is made from the same photo the 3D view would pick.
//   node scripts/build-first-looks.mjs          makes the missing ones and removes the left over ones
//   node scripts/build-first-looks.mjs --all    makes every one again
import { createServer } from "node:http";
import { mkdirSync, readdirSync, unlinkSync, existsSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "public/finishes/plans");
const ALL = process.argv.includes("--all");
const { chromium } = createRequire(import.meta.url)("playwright");

const bundle = (contents, format, platform) =>
  build({
    stdin: { contents, resolveDir: ROOT, loader: "ts" },
    bundle: true,
    write: false,
    format,
    platform,
    alias: { "@": path.join(ROOT, "src"), "@plans": path.join(ROOT, "supabase/functions/_shared/plans") },
    logLevel: "error",
  }).then((r) => r.outputFiles[0].text);

const page = await bundle(
  `import { ALL_PANELS } from "@/data/finishes";
   import { lookupFinish, swatchUrl } from "@/lib/plans/finishLookup";
   import { photoPicks, pickPhoto } from "@/lib/plans/render3d/materials";
   const all = ALL_PANELS.map((p) => lookupFinish(p.id)).filter((f) => f.realPhoto && !f.image?.startsWith("/")); // not the ones already on our own site
   Object.assign(window, {
     ids: all.map((f) => f.id),
     async small(id) {
       const info = all.find((f) => f.id === id);
       const big = await pickPhoto(photoPicks(info).map((p) => ({ ...p, url: swatchUrl(p.url, 2048) })), 2048);
       // a whole sheet or slab covers several feet: it needs more of its photo than a small chip does
       const a = big.width / big.height;
       const side = a <= 0.62 || a >= 1.5 ? 1024 : 512;
       const s = Math.min(1, side / Math.max(big.width, big.height));
       const c = document.createElement("canvas");
       c.width = Math.round(big.width * s);
       c.height = Math.round(big.height * s);
       const x = c.getContext("2d");
       x.imageSmoothingQuality = "high";
       x.drawImage(big, 0, 0, c.width, c.height);
       for (const q of [0.82, 0.7, 0.55]) {
         const url = c.toDataURL("image/webp", q);
         if (url.length < 240_000 || q === 0.55) return { url, w: c.width, h: c.height };
       }
     },
   });`,
  "iife",
  "browser",
);
const workerCode = await bundle(`export { handleSwatch } from "./worker/index.ts";`, "esm", "node");
const { handleSwatch } = await import(`data:text/javascript;base64,${Buffer.from(workerCode).toString("base64")}`);

const server = createServer(async (req, res) => {
  if (req.url.startsWith("/swatch")) {
    const r = await handleSwatch(new Request(`http://localhost${req.url}`)).catch(() => new Response("", { status: 502 }));
    res.writeHead(r.status, { "content-type": r.headers.get("content-type") || "text/plain" });
    return res.end(Buffer.from(await r.arrayBuffer()));
  }
  res.writeHead(200, { "content-type": "text/html" });
  res.end(`<!doctype html><script>${page.replaceAll("</script", "<\\/script")}</script>`);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
const failed = [];
try {
  const tab = await browser.newPage();
  await tab.goto(`http://127.0.0.1:${server.address().port}/`);
  const ids = await tab.evaluate(() => window.ids);
  const todo = ids.filter((id) => ALL || !existsSync(path.join(OUT, `${id}.webp`)));
  for (const name of readdirSync(OUT)) if (!ids.includes(name.replace(/\.webp$/, ""))) unlinkSync(path.join(OUT, name));
  let made = 0;
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      for (let id; (id = todo.shift()); ) {
        try {
          const { url } = await tab.evaluate((x) => window.small(x), id);
          writeFileSync(path.join(OUT, `${id}.webp`), Buffer.from(url.split(",")[1], "base64"));
          made++;
        } catch (e) {
          failed.push(`${id}: ${e.message.split("\n")[0]}`);
        }
      }
    }),
  );
  console.log(`${made} made, ${ids.length} finishes with a photo`);
} finally {
  await browser.close();
  server.close();
}
if (failed.length) {
  console.error(`No photo for ${failed.length}:\n${failed.join("\n")}`);
  process.exitCode = 1;
}
