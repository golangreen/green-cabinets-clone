// What the customer reads: what is included, what was left out, heights that follow the type.
import { describe, expect, it } from "vitest";
import { layoutArea } from "@plans/layout.ts";
import { isSampleArea, makeArea, withBuiltinType } from "@/lib/plans/areas";
import { finishGroups, lookupFinish } from "@/lib/plans/finishLookup";
import { FINISH_LOOKS, finishLook, finishesByLook } from "@/lib/plans/finishTabs";
import { DEPTH_WORDS, HEIGHT_CHOICES, customerChecks, includedFor, leftOutOf, roomNotes, tightWords } from "../describe";

describe("what is included", () => {
  it("names the countertop when one is picked, and says so when it is not", () => {
    expect(includedFor(true, "picked").included).toContain("Countertop");
    expect(includedFor(true, "none").notIncluded[0]).toBe("Countertop");
    expect(includedFor(true, "none").included).not.toContain("Countertop");
    // Closets and paneling have no countertop to talk about.
    const plain = includedFor(true);
    expect([...plain.included, ...plain.notIncluded]).not.toContain("Countertop");
    expect(includedFor(false, "picked").notIncluded[0]).toBe("Installation");
  });
});

describe("a tight kitchen says what was left out", () => {
  it("in one plain sentence", () => {
    expect(tightWords(["dishwasher"])).toBe("This kitchen is tight. We left out the dishwasher for now and will work it out with you.");
    expect(tightWords(["sink", "range"])).toMatch(/the sink and the stove for now/);
    expect(tightWords(["island"])).toBe("");
    expect(tightWords([])).toBe("");
  });
  it("only when something asked for is missing", () => {
    expect(leftOutOf(makeArea("kitchen"))).toEqual([]);
    const k = makeArea("kitchen");
    k.kitchen = { ...k.kitchen!, shape: "one-wall", walls: [60], island: undefined };
    const out = leftOutOf(k);
    expect(out.length).toBeGreaterThan(0);
    expect(roomNotes(k, layoutArea(k)).join(" ")).toMatch(/This kitchen is tight\. We left out the/);
    expect(leftOutOf(makeArea("vanity"))).toEqual([]);
  });
  it("and never says 'room for everything' or blames the counter next to it", () => {
    const { good, fixes } = customerChecks(
      [
        { id: "fit", ok: true, text: "Room for everything you asked for" },
        { id: "range", ok: false, text: "Stove with counter on both sides" },
        { id: "sink-landing", ok: true, text: "Counter space on both sides of the sink" },
      ],
      ["range"],
    );
    expect(good).toEqual(["Counter space on both sides of the sink"]);
    expect(fixes).toEqual([tightWords(["range"])]);
  });
});

describe("cabinets longer than the room is deep", () => {
  it("asks to check the sizes, and says nothing about an island", () => {
    expect(customerChecks([{ id: "depth", ok: false, text: "" }], []).fixes).toEqual([DEPTH_WORDS]);
    const k = makeArea("kitchen");
    k.kitchen = { ...k.kitchen!, shape: "L", walls: [144, 120], across: 96 };
    expect(roomNotes(k, layoutArea(k))).toContain(DEPTH_WORDS);
  });
});

describe("a built-in's height follows its type", () => {
  const b = makeArea("builtin").builtin!;
  it("bench 18, desk 30, the others 90", () => {
    const bench = withBuiltinType(b, "bench");
    expect(bench).toMatchObject({ type: "bench", height: 18, depth: 18 });
    expect(withBuiltinType(bench, "desk")).toMatchObject({ type: "desk", height: 30, depth: 24 });
    expect(withBuiltinType(bench, "bookcase")).toMatchObject({ type: "bookcase", height: 90, depth: 14 });
  });
  it("a typed height stays between tall types", () => {
    expect(withBuiltinType({ ...b, height: 84 }, "media").height).toBe(84);
  });
});

describe("sample sizes", () => {
  it("are ours until the person changes one", () => {
    const k = makeArea("kitchen");
    expect(isSampleArea(k)).toBe(true);
    expect(isSampleArea({ ...k, name: "Downstairs kitchen" })).toBe(true);
    expect(isSampleArea({ ...k, kitchen: { ...k.kitchen!, walls: [200, 108] } })).toBe(false);
    expect(isSampleArea({ ...k, sources: [{ page: 0, box: [0, 0, 1, 1] }] })).toBe(false);
  });
});

describe("upper cabinet heights", () => {
  it("never promise the ceiling", () => {
    expect(HEIGHT_CHOICES.map((h) => h.title)).toEqual(["Shorter", "Standard", "Tall"]);
    expect(JSON.stringify(HEIGHT_CHOICES)).not.toMatch(/ceiling/i);
  });
});

describe("finishes", () => {
  it("solid colors named after a word with 'ash' or 'pine' in it have no wood grain", () => {
    expect(lookupFinish("egger-w1100-st9")?.woodgrain).toBe(false); // Alpine White
    expect(lookupFinish("egger-u156-st9")?.woodgrain).toBe(false); // Cashmere Grey
    expect(lookupFinish("shinnoki-s4-milk-oak")?.woodgrain).toBe(true);
    expect(lookupFinish("egger-h1277-st9")?.woodgrain).toBe(true); // Mountain Larch
  });
  it("only a finish with a supplier photo counts as exact", () => {
    expect(lookupFinish("tafisa-cashmere")?.realPhoto).toBe(true);
    expect(lookupFinish("egger-u961-st2")?.realPhoto).toBe(false);
    expect(lookupFinish("paint:navy")?.realPhoto).toBe(false);
  });
  it("names have no stray code in them", () => {
    for (const g of finishGroups()) for (const f of g.items) expect(f.name).not.toMatch(/&\w+;/);
  });
  it("every finish has one look, and no look is empty", () => {
    const looks = FINISH_LOOKS.map((l) => finishesByLook(l.id));
    for (const l of looks) expect(l.length).toBeGreaterThan(5);
    const all = finishGroups().reduce((n, g) => n + g.items.length, 0) + 8;
    expect(looks.reduce((n, l) => n + l.length, 0)).toBe(all);
    expect(finishLook(lookupFinish("tafisa-tuxedo")!)).toBe("dark-wood");
    expect(finishLook(lookupFinish("tafisa-sheer-beauty")!)).toBe("light-wood");
    expect(finishLook(lookupFinish("tafisa-white--")!)).toBe("white");
    expect(finishLook(lookupFinish("egger-u961-st2")!)).toBe("color");
  });
});
