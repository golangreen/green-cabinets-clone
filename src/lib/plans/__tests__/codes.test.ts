import { describe, expect, it } from "vitest";
import { GUESSED_CODE_CONFIDENCE, codeFronts, inchWords, isCornerBase, isSinkBase, parseCabinetCode } from "@plans/codes.ts";
import type { CabinetCode } from "@plans/types.ts";

type Want = Partial<Pick<CabinetCode, "kind" | "width" | "height" | "depth" | "qty">> & { label?: string | RegExp };

const CASES: Array<[string, Want]> = [
  ["B24", { kind: "base", width: 24, label: "Base cabinet, 24 in" }],
  ["DB30", { kind: "base", width: 30, label: "Drawer base, 30 in" }],
  ["SB33", { kind: "base", width: 33, label: "Sink base, 33 in" }],
  ["SB36", { kind: "base", width: 36 }],
  ["LS36", { kind: "base", width: 36, label: /lazy susan/ }],
  ["LS36/42", { kind: "base", width: 36, label: /lazy susan, 36 in/ }],
  ["BC36", { kind: "base", width: 36, label: "Blind corner base, 36 in" }],
  ["BBC42", { kind: "base", width: 42, label: /Blind corner/ }],
  ["TB18", { kind: "base", width: 18, label: "Tray base, 18 in" }],
  ["TB15", { kind: "base", width: 15 }],
  ["W3018", { kind: "wall", width: 30, height: 18, label: "Wall cabinet, 30 in wide, 18 in high" }],
  ["W1542", { kind: "wall", width: 15, height: 42 }],
  ["W2742", { kind: "wall", width: 27, height: 42 }],
  ["W3342", { kind: "wall", width: 33, height: 42 }],
  ["W2436", { kind: "wall", width: 24, height: 36 }],
  ["WC2442", { kind: "wall", width: 24, height: 42, label: /Corner wall/ }],
  ["WC3042", { kind: "wall", width: 30, height: 42, label: /Corner wall/ }],
  ["W301718", { kind: "wall", width: 30, height: 17, depth: 18 }],
  ["W304218", { kind: "wall", width: 30, height: 42, depth: 18 }],
  ["W361824", { kind: "wall", width: 36, height: 18, depth: 24 }],
  ["TP302494.8", { kind: "tall", width: 30, depth: 24, height: 94.8 }],
  ["TP301294", { kind: "tall", width: 30, depth: 12, height: 94 }],
  ["TP241294", { kind: "tall", width: 24, depth: 12, height: 94 }],
  ["TP182494.8", { kind: "tall", width: 18, depth: 24, height: 94.8 }],
  ["TP2496", { kind: "tall", width: 24, height: 96 }],
  ["OV30", { kind: "tall", width: 30, label: "Oven tower, 30 in" }],
  ["OT33", { kind: "tall", width: 33, label: /Oven tower/ }],
  ["V36", { kind: "vanity", width: 36, label: "Vanity, 36 in" }],
  ["VB36", { kind: "vanity", width: 36 }],
  ["VDB24", { kind: "vanity", width: 24, label: /drawers, 24 in/ }],
  ["F3", { kind: "filler", width: 3, label: "Filler strip, 3 in" }],
  ["F1", { kind: "filler", width: 1 }],
  ['F3-1/2"32"', { kind: "filler", width: 3.5, height: 32, label: "Filler strip, 3 1/2 in" }],
  ['F3-1/2"32', { kind: "filler", width: 3.5, height: 32 }],
  ['F.7/8"34', { kind: "filler", width: 0.875, height: 34 }],
  ['F1"94.8', { kind: "filler", width: 1, height: 94.8 }],
  ['F 3/16"94', { kind: "filler", height: 94 }],
  ["F1/4/34", { kind: "filler", width: 0.25, height: 34 }],
  ["F1/8/42", { kind: "filler", width: 0.125, height: 42 }],
  ['F1-7/8"42', { kind: "filler", width: 1.875, height: 42 }],
  ["REF36", { kind: "appliance", width: 36, label: "Fridge, 36 in" }],
  ["FRIDGE 36", { kind: "appliance", width: 36 }],
  ["Fridge 30", { kind: "appliance", width: 30 }],
  ["DW", { kind: "appliance", width: 24, label: "Dishwasher, 24 in" }],
  ["Oven 30", { kind: "appliance", width: 30, label: "Oven, 30 in" }],
  ["R30", { kind: "appliance", width: 30, label: "Range, 30 in" }],
  ["MICRO30", { kind: "appliance", width: 30, label: "Microwave, 30 in" }],
  // layout's own labels and other common catalog codes
  ["WBC2436", { kind: "wall", width: 24, height: 36 }],
  ["TP242490", { kind: "tall", width: 24, depth: 24, height: 90 }],
  ["PC2490", { kind: "tall", width: 24, height: 90 }],
  ["UC189024", { kind: "tall", width: 18, height: 90, depth: 24 }],
  ["BLB36", { kind: "base", width: 36 }],
  ["LSB36", { kind: "base", width: 36 }],
  ["CSB36", { kind: "base", width: 36 }],
  ["B09", { kind: "base", width: 9 }],
  ["3DB30", { kind: "base", width: 30, label: /Drawer base/ }],
  ["WF330", { kind: "filler", width: 3, height: 30 }],
  ["TF3X96", { kind: "filler", width: 3, height: 96 }],
  ["REP84", { kind: "panel", height: 84 }],
  ["FP4896", { kind: "panel", width: 48, height: 96 }],
  ["VAL30", { kind: "other", width: 30 }],
  ["w3018", { kind: "wall", width: 30, height: 18 }],
  ["2 B24", { kind: "base", width: 24, qty: 2 }],
  ["B24 (3)", { kind: "base", width: 24, qty: 3 }],
  ["W3018 x 2", { kind: "wall", width: 30, qty: 2 }],
  // codes the estimator judge found unread
  ["UF3", { kind: "filler", width: 3, label: "Filler strip, 3 in" }],
  ["UF342", { kind: "filler", width: 3, height: 42 }],
  ["BLS36", { kind: "base", width: 36, label: "Blind corner base with lazy susan, 36 in" }],
  ["RH36", { kind: "other", width: 36, label: "Range hood, 36 in" }],
  ["RH3630", { kind: "other", width: 36, label: "Range hood, 36 in" }],
  ["DWR30", { kind: "base", width: 30, label: "Drawer base, 30 in" }],
  ["DWR18", { kind: "base", width: 18, label: /Drawer base/ }],
  ["BWC2430", { kind: "wall", width: 24, height: 30, label: /^Blind corner wall cabinet/ }],
  ["WBC2442", { kind: "wall", width: 24, height: 42, label: /^Blind corner wall cabinet/ }],
  ["CRN96", { kind: "other", width: 96, label: "Crown molding, 8 ft" }],
  ["CRN 8'", { kind: "other", width: 96, label: "Crown molding, 8 ft" }],
  ["CRN12FT", { kind: "other", width: 144, label: "Crown molding, 12 ft" }],
  ["CROWN", { kind: "other", label: "Crown molding" }],
  ["FV3", { kind: "filler", width: 3, label: "Filler strip, 3 in" }],
  ["FV1-1/2", { kind: "filler", width: 1.5 }],
  ["FV30", { kind: "other", width: 30, label: "Valance, 30 in" }],
  ["W33X36", { kind: "wall", width: 33, height: 36, label: "Wall cabinet, 33 in wide, 36 in high" }],
  ["W33 X 36", { kind: "wall", width: 33, height: 36 }],
  ["W30X15X24", { kind: "wall", width: 30, height: 15, depth: 24 }],
  ["TP24X24X96", { kind: "tall", width: 24, depth: 24, height: 96 }],
  ["WS3036", { kind: "wall", width: 30, height: 36, label: "Open wall shelf, 30 in wide, 36 in high" }],
  ["WS36", { kind: "other", width: 36, label: "Open shelf, 36 in" }],
  ["TB9", { kind: "base", width: 9, label: "Tray base, 9 in" }],
  ["TB24", { kind: "base", width: 24, label: "Tray base, 24 in" }],
  // round 2: codes the estimator judge found unread
  ["FSB36", { kind: "base", width: 36, label: "Farm sink base, 36 in" }],
  ["ASB36", { kind: "base", width: 36, label: "Farm sink base, 36 in" }],
  ["SBF36", { kind: "base", width: 36, label: "Farm sink base, 36 in" }],
  ["BMW30", { kind: "base", width: 30, label: "Microwave base, 30 in" }],
  ["U2484", { kind: "tall", width: 24, height: 84, label: "Utility cabinet, 24 in wide, 84 in high" }],
  ["U182484", { kind: "tall", width: 18, height: 84, depth: 24 }],
  ["UB36", { kind: "tall", width: 36, label: "Utility cabinet, 36 in" }],
  ["BT18", { kind: "base", width: 18, label: "Tray base, 18 in" }],
  ["PANTRY 24", { kind: "tall", width: 24, label: "Tall pantry, 24 in" }],
  ["Pantry 24x84", { kind: "tall", width: 24, height: 84 }],
  ["OVEN TOWER 33", { kind: "tall", width: 33, label: "Oven tower, 33 in" }],
  ["Oven tower 30", { kind: "tall", width: 30, label: "Oven tower, 30 in" }],
  ["SINK BASE 36", { kind: "base", width: 36, label: "Sink base, 36 in" }],
  ["2 PANTRY 18", { kind: "tall", width: 18, qty: 2 }],
];

describe("parseCabinetCode", () => {
  for (const [code, want] of CASES) {
    it(code, () => {
      const c = parseCabinetCode(code);
      expect(c, code).not.toBeNull();
      const { label, ...rest } = want;
      for (const [k, v] of Object.entries(rest)) {
        if (typeof v === "number") expect((c as unknown as Record<string, number>)[k], `${code} ${k}`).toBeCloseTo(v, 2);
        else expect((c as unknown as Record<string, unknown>)[k], `${code} ${k}`).toBe(v);
      }
      if (!("qty" in rest)) expect(c!.qty).toBe(1);
      if (label instanceof RegExp) expect(c!.label).toMatch(label);
      else if (label) expect(c!.label).toBe(label);
      expect(c!.label).toBeTruthy();
      expect(c!.label).not.toMatch(/\u2014|linear feet|TFL|SKU/i);
    });
  }

  it("returns null for unknown codes", () => {
    for (const code of ["", "   ", "XYZ", "HELLO", "12345", "SINK", "KITCHEN", "Q24", "B", "W", "TP", "-", "B2", "N/A"]) {
      expect(parseCabinetCode(code), JSON.stringify(code)).toBeNull();
    }
  });

  it("reads every code on a real client kitchen plan", () => {
    // As written on a real client kitchen plan (sheet KF).
    const plan = [
      "WC2442", "LS36/42", "DB36", "DB18", "W1842", "W3018", "MICRO30", "W1542", "TB18", "SB33", "DW", "DB24", "W2742",
      "TP301294", "TP241294", "TP301294", "WC3042", "TP302494.8", "TP182494.8",
      "B24", "DB30", "Oven 30", "B24",
      "DB30", "W301718", "W304218", "DB33", "DB33", "W3342", "W2742", "SB24", "W2436", "TB15", "W1542", "FRIDGE 36",
      'F3-1/2"32', 'F.7/8"34', 'F1"94.8', 'F1-7/8"42', 'F 3/16"94', "F1/8/42", "F1/4/34", 'F.7/16"',
    ];
    const parsed = plan.map((c) => [c, parseCabinetCode(c)] as const);
    for (const [c, p] of parsed) expect(p, c).not.toBeNull();
    const kinds = parsed.map(([, p]) => p!.kind);
    const count = (k: CabinetCode["kind"]) => kinds.filter((x) => x === k).length;
    expect(count("base")).toBe(14);
    expect(count("wall")).toBe(12);
    expect(count("tall")).toBe(5);
    expect(count("appliance")).toBe(4);
    expect(count("filler")).toBe(8);
    const tall = parsed.filter(([, p]) => p!.kind === "tall").map(([, p]) => p!);
    expect(tall.reduce((s, t) => s + t.width, 0)).toBe(30 + 24 + 30 + 30 + 18);
    for (const t of tall) expect(t.height!).toBeGreaterThanOrEqual(94);
  });
});

describe("unknown codes are read by their first letter, with low confidence", () => {
  const GUESSES: Array<[string, Want]> = [
    ["BKS30", { kind: "base", width: 30, label: "Base cabinet, 30 in" }],
    ["WXR3036", { kind: "wall", width: 30, height: 36, label: "Wall cabinet, 30 in wide, 36 in high" }],
    ["WXR2484", { kind: "tall", width: 24, height: 84 }],
    ["TXL2490", { kind: "tall", width: 24, height: 90 }],
    ["UXB24", { kind: "tall", width: 24 }],
    ["PNTRY24", { kind: "tall", width: 24, label: "Tall cabinet, 24 in" }],
    ["PB18", { kind: "tall", width: 18 }],
    ["VSD36", { kind: "vanity", width: 36, label: "Vanity, 36 in" }],
  ];
  for (const [code, want] of GUESSES) {
    it(code, () => {
      const c = parseCabinetCode(code);
      expect(c, code).not.toBeNull();
      const { label, ...rest } = want;
      for (const [k, v] of Object.entries(rest)) {
        if (typeof v === "number") expect((c as unknown as Record<string, number>)[k], `${code} ${k}`).toBeCloseTo(v, 2);
        else expect((c as unknown as Record<string, unknown>)[k], `${code} ${k}`).toBe(v);
      }
      if (typeof label === "string") expect(c!.label).toBe(label);
      expect(c!.confidence, code).toBe(GUESSED_CODE_CONFIDENCE);
      expect(c!.confidence!).toBeLessThan(0.5);
      expect(c!.code).toBe(code);
    });
  }

  it("codes we know carry no confidence (they are sure)", () => {
    for (const code of ["B24", "W3036", "TP2496", "V36", "FSB36", "PANTRY 24", "F3", "REF36"]) expect(parseCabinetCode(code)!.confidence, code).toBeUndefined();
  });

  it("short words that are not cabinets stay unread", () => {
    for (const code of ["TV60", "PNL24", "TOP30", "BENCH 60", "TOE KICK", "VENT30", "WINDOW 36", "B2", "W3", "P"]) {
      const c = parseCabinetCode(code);
      expect(c === null || c.kind === "other", code).toBe(true);
    }
  });
});

describe("codeFronts", () => {
  const f = (code: string) => codeFronts(parseCabinetCode(code)!);
  it("counts doors and drawers for handles", () => {
    expect(f("DB30")).toEqual({ doors: 0, drawers: 3 });
    expect(f("TB18")).toEqual({ doors: 0, drawers: 1 });
    expect(f("B24")).toEqual({ doors: 2, drawers: 1 });
    expect(f("B15")).toEqual({ doors: 1, drawers: 1 });
    expect(f("SB33")).toEqual({ doors: 2, drawers: 0 });
    expect(f("W3018")).toEqual({ doors: 2, drawers: 0 });
    expect(f("W1542")).toEqual({ doors: 1, drawers: 0 });
    expect(f("TP2496")).toEqual({ doors: 4, drawers: 0 });
    for (const none of ["F3", "REF36", "DW", "FP4896", "VAL30"]) expect(f(none)).toEqual({ doors: 0, drawers: 0 });
    expect(f("DWR30")).toEqual({ doors: 0, drawers: 3 });
    expect(f("TB9")).toEqual({ doors: 0, drawers: 1 });
    expect(f("BLS36")).toEqual({ doors: 1, drawers: 1 });
    for (const none of ["WS3036", "UF3", "FV30", "CRN96", "RH36"]) expect(f(none)).toEqual({ doors: 0, drawers: 0 });
    expect(f("BT18")).toEqual({ doors: 0, drawers: 1 });
    expect(f("BMW30")).toEqual({ doors: 0, drawers: 1 });
    expect(f("FSB36")).toEqual({ doors: 2, drawers: 0 });
    expect(f("U2484")).toEqual({ doors: 4, drawers: 0 });
    expect(f("OVEN TOWER 33")).toEqual({ doors: 4, drawers: 0 });
  });
});

describe("corner and sink cabinets", () => {
  const c = (code: string) => parseCabinetCode(code)!;
  it("corner bases get the corner premium, plain bases and corner wall cabinets do not", () => {
    for (const code of ["LS36", "LS36/42", "LSB36", "BLS36", "BBC42", "BC36", "BLB36", "EZR36"]) expect(isCornerBase(c(code)), code).toBe(true);
    for (const code of ["B36", "DB30", "SB36", "WBC2436", "BWC2430", "WC2442", "TB18"]) expect(isCornerBase(c(code)), code).toBe(false);
  });
  it("sink bases mean a sink cutout", () => {
    for (const code of ["SB36", "SB33", "SBA30", "CSB36", "FSB36", "ASB36", "SBF36", "SINK BASE 36"]) expect(isSinkBase(c(code)), code).toBe(true);
    for (const code of ["BMW30", "BT18", "PANTRY 24", "BKS30"]) expect(isSinkBase(c(code)), code).toBe(false);
    for (const code of ["B36", "DB30", "LS36", "V36"]) expect(isSinkBase(c(code)), code).toBe(false);
  });
});

describe("inchWords", () => {
  it("writes inches in plain words", () => {
    expect(inchWords(30)).toBe("30");
    expect(inchWords(3.5)).toBe("3 1/2");
    expect(inchWords(0.875)).toBe("7/8");
    expect(inchWords(94.8)).toBe("94.8");
    expect(inchWords(1.875)).toBe("1 7/8");
  });
});

describe("vanity fillers", () => {
  it("VF6 and VF3 are fillers, not vanities", async () => {
    const { parseCabinetCode } = await import("@plans/codes.ts");
    expect(parseCabinetCode("VF6")?.kind).toBe("filler");
    expect(parseCabinetCode("VF6")?.width).toBe(6);
    expect(parseCabinetCode("VF3")?.kind).toBe("filler");
    expect(parseCabinetCode("V36")?.kind).toBe("vanity");
  });
});
