// A picked color has to show at once, not when the supplier's server answers: every finish with a
// supplier photo has our own small copy (made by scripts/build-first-looks.mjs).
import { existsSync, readdirSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ALL_PANELS } from "@/data/finishes";
import { finishGroups, firstLookUrl, lookupFinish } from "@/lib/plans/finishLookup";

const DIR = "public/finishes/plans";
const withPhoto = ALL_PANELS.map((p) => lookupFinish(p.id)!).filter((f) => f.realPhoto);
const egger = finishGroups().find((g) => g.brand === "Egger")!.items;

describe("our own small photos", () => {
  it("there is one for every finish and countertop that has a supplier photo", () => {
    expect(withPhoto.length).toBeGreaterThan(200);
    expect(withPhoto.filter((f) => !existsSync(`public${firstLookUrl(f)}`)).map((f) => f.id)).toEqual([]);
  });

  it("none is left over from a finish we no longer show", () => {
    const wanted = new Set(withPhoto.map((f) => firstLookUrl(f)!.split("/").pop()));
    expect(readdirSync(DIR).filter((n) => !wanted.has(n))).toEqual([]);
  });

  it("they are small enough to arrive at once on a phone", () => {
    const sizes = readdirSync(DIR).map((n) => statSync(`${DIR}/${n}`).size);
    expect(Math.max(...sizes)).toBeLessThan(220_000);
    expect(sizes.reduce((a, b) => a + b, 0) / sizes.length).toBeLessThan(60_000);
  });

  it("every Egger wood has its photos on our own site, and its real size", () => {
    const woods = egger.filter((f) => f.woodgrain);
    expect(egger.length).toBe(38);
    expect(woods.length).toBe(23);
    for (const f of woods) {
      for (const u of [f.image, f.thumb, firstLookUrl(f)]) expect(existsSync(`public${u}`), `${f.id} ${u}`).toBe(true);
      expect(f.size?.[0]).toBeGreaterThan(20);
      expect(f.codes[0]).toMatch(/^H\d{4} ST\d+$/);
    }
  });

  it("Egger colors carry Egger's own names, and a color we stopped offering still opens", () => {
    expect(lookupFinish("egger-h1180-st37")?.name).toBe("Natural Halifax Oak");
    expect(lookupFinish("egger-u702-st9")?.name).toBe("Cashmere Grey");
    expect(egger.some((f) => f.id === "egger-h1277-st9")).toBe(false);
    expect(lookupFinish("egger-h1277-st9")?.brand).toBe("Egger");
  });

  it("a color without a photo has none", () => {
    expect(firstLookUrl(lookupFinish("paint:navy") ?? lookupFinish("egger-u961-st2"))).toBeUndefined();
    expect(firstLookUrl(undefined)).toBeUndefined();
  });
});
