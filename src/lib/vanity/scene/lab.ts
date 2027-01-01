// Dev only (vanity-lab.html): one 3D vanity from ?d= (JSON patch), for looking and measuring.
import { createVanityScene } from "./index";
import { DEFAULT_DESIGN } from "../defaults";

const q = new URLSearchParams(location.search);
const patch = q.get("d") ? JSON.parse(q.get("d")!) : {};
const design = { ...DEFAULT_DESIGN, ...patch, cabinet: { ...DEFAULT_DESIGN.cabinet, ...(patch.cabinet || {}) } };
const s = createVanityScene(document.getElementById("v")!, { quality: (q.get("q") as "high" | "low") || "high" });
(window as unknown as { lab: unknown }).lab = s;
const t0 = performance.now();
if (q.get("view")) s.setView(q.get("view") as "front");
s.show(design).then(() => {
  if (q.get("open")) s.setOpen(true);
  (window as unknown as { shownMs: number }).shownMs = performance.now() - t0;
});
