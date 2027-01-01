// Makes the vanity designer's first pictures from the live 3D view: public/finishes/vanity/first-*.webp
// Run again when the first vanity, its materials, the light or the camera change.
//   1. npx vite --port 5233 --strictPort   (in another window)
//   2. node scripts/build-vanity-posters.mjs
import { mkdtempSync, readFileSync, rmSync, writeFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { transformSync } from "esbuild";

const base = process.env.BASE || "http://localhost:5233";
const dir = mkdtempSync(join(tmpdir(), "posters-"));
writeFileSync(join(dir, "posters.mjs"), transformSync(readFileSync("src/components/vanity/posters.ts", "utf8"), { loader: "ts", format: "esm" }).code);
const { POSTERS } = await import(join(dir, "posters.mjs"));
rmSync(dir, { recursive: true });

const browser = await chromium.launch({ args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] });
for (const { file, shot } of POSTERS) {
  const [width, height] = shot;
  const page = await (await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2 })).newPage();
  await page.goto(`${base}/designer`);
  await page.waitForFunction(() => window.vanityScene?.__debug.mode === "done", null, { timeout: 30000 });
  await page.addStyleTag({ content: ".vd-over, .vd-real, .vd-head, header { visibility: hidden !important } .vd-stage picture { display: none }" });
  await page.waitForTimeout(400);
  const box = await page.locator(".vd-stage").boundingBox();
  const png = await page.screenshot({ clip: { ...box, height: Math.min(box.height, height - box.y) } });
  // the browser turns it into webp, no extra tools
  const webp = await page.evaluate(async (b64) => {
    const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
    const c = document.createElement("canvas");
    [c.width, c.height] = [img.width, img.height];
    c.getContext("2d").drawImage(img, 0, 0);
    return c.toDataURL("image/webp", 0.8).split(",")[1];
  }, png.toString("base64"));
  writeFileSync(`public${file}`, Buffer.from(webp, "base64"));
  console.log(file, `${Math.round(box.width)} x ${Math.round(box.height)}`, `${Math.round(statSync(`public${file}`).size / 1024)} KB`);
  await page.close();
}
await browser.close();
