import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { POSTERS } from "../posters";

/** What a browser of w x h makes of these simple media lines. */
const fits = (media: string, w: number, h: number) =>
  media.split(" and ").every((m) => {
    const [k, v] = m.slice(1, -1).split(": ");
    const n = parseFloat(v);
    if (k === "orientation") return v === (w > h ? "landscape" : "portrait");
    return { "min-width": w >= n, "max-width": w <= n, "min-height": h >= n, "max-height": h <= n }[k];
  });

describe("the picture that ships with the page", () => {
  it("there is exactly one for every screen", () => {
    for (let w = 280; w <= 2000; w += 20)
      for (let h = 280; h <= 1400; h += 20) expect({ w, h, files: POSTERS.filter((p) => fits(p.media, w, h)).length }).toEqual({ w, h, files: 1 });
  });
  it("each screen it was made on gets that one", () => {
    for (const p of POSTERS) {
      expect(POSTERS.find((q) => fits(q.media, ...p.shot))?.file).toBe(p.file);
      expect(existsSync(`public${p.file}`)).toBe(true);
    }
  });
});
