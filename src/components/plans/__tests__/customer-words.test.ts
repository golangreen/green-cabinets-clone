// What the customer reads: what is included, what was left out, heights that follow the type.
import { describe, expect, it } from "vitest";
import { layoutArea } from "@plans/layout.ts";
import { isSampleArea, makeArea, withBuiltinType } from "@/lib/plans/areas";
import { finishGroups, lookupFinish } from "@/lib/plans/finishLookup";
import { FINISH_LOOKS, finishLook, finishesByLook } from "@/lib/plans/finishTabs";
import { DEPTH_WORDS, HEIGHT_CHOICES, customerChecks, groupWords, includedFor, leftOutOf, roomNotes, stoneNote, tightWords } from "../describe";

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
  it("answers what people ask on install day: old cabinets, gas, tax, the gap above the cabinets", () => {
    const kitchen = includedFor(true, "picked", ["kitchen"]).notIncluded;
    for (const t of ["Plumbing and gas hookups", "Removing old cabinets", "Trim up to the ceiling", "Wall tile", "Sales tax, if any"]) expect(kitchen).toContain(t);
  });
  it("says nothing about sinks and stoves in a closet", () => {
    const closet = includedFor(true, undefined, ["closet"]).notIncluded.join(" ");
    expect(closet).not.toMatch(/appliance|sink|plumbing|ceiling/i);
    expect(closet).toMatch(/Removing old cabinets/);
    // one wet room in the job brings them back
    expect(includedFor(true, undefined, ["closet", "vanity"]).notIncluded).toContain("Sinks and faucets");
  });
  it("calls push to open what it is on the estimate", () => {
    expect(groupWords("handles", ["push"])).toBe("Push to open hardware");
    expect(groupWords("handles", ["brass"])).toBe("Handles");
    expect(groupWords("handles", ["brass", "push"])).toBe("Handles and push to open");
    expect(groupWords("cabinets", ["push"])).toBe("Cabinets");
  });
  it("natural stone says its price is confirmed by hand, quartz says nothing", () => {
    expect(stoneNote("raphael-blue-agate")).toMatch(/^Every slab of this stone is different/);
    expect(stoneNote("raphael-venatino-white")).toBe("");
    expect(stoneNote("none")).toBe("");
  });
});

describe("a small kitchen is not scolded", () => {
  const no = (id: string) => ({ id, ok: false, text: id });
  it("six misses become a few short lines and one promise", () => {
    const { fixes, closing } = customerChecks(["sink-landing", "sink-size", "range-landing", "fridge-landing", "triangle", "counter"].map(no));
    expect(fixes).toEqual([
      "There is little counter beside the sink, the stove and the fridge.",
      "The sink cabinet is on the small side.",
      "The walk between the sink, stove and fridge could be easier.",
    ]);
    expect(closing).toBe("We will suggest a fix for these with your price.");
  });
  it("a tight spot at the dishwasher has its own words, and none when there is no dishwasher", () => {
    const words = "It is a little tight to stand at the open dishwasher.";
    expect(customerChecks([{ id: "dw-stand", ok: false, text: "" }]).fixes).toEqual([words]);
    for (const out of ["dishwasher", "sink"] as const) expect(customerChecks([{ id: "dw-stand", ok: false, text: "" }], [out]).fixes).not.toContain(words);
  });
  it("nothing wrong, nothing promised", () => {
    expect(customerChecks([{ id: "sink-landing", ok: true, text: "Counter space on both sides of the sink" }]).closing).toBe("");
    expect(customerChecks([no("depth")]).closing).toBe(""); // it already asks for the sizes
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

describe("a kitchen that follows a plan", () => {
  it("says in plain words what the customer can fix, and promises no fix from us for it", () => {
    const r = customerChecks([
      { id: "drawn-length", ok: false, text: "The cabinets add up to the wall" },
      { id: "drawn-sink", ok: false, text: "A sink in the kitchen" },
    ]);
    expect(r.fixes).toEqual(["On one wall the pieces add up to more than the wall. Please check the sizes.", "There is no sink in this kitchen yet. Add one if yours has one."]);
    expect(r.closing).toBe("");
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
