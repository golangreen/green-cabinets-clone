import { describe, expect, it } from "vitest";
import { formatLength, lengthFieldText, parseLength } from "../units";

describe("parseLength", () => {
  const cases: Array<[string, number, ("ft" | "in")?]> = [
    [`12' 6"`, 150],
    [`12'6"`, 150],
    [`12'-6"`, 150],
    [`12' 6`, 150],
    [`12’ 6”`, 150],
    ["12 ft 6 in", 150],
    ["12ft 6in", 150],
    ["12 feet 6 inches", 150],
    ["12 ft", 144],
    ["12'", 144],
    ["12.5", 150],
    ["12.5 ft", 150],
    ["150 in", 150],
    ["150in", 150],
    [`150"`, 150],
    ["150 inches", 150],
    ["144", 144], // bare number over 40 on a feet field reads as inches
    ["36", 36, "in"],
    ["6 1/2", 6.5, "in"],
    ["6 1/2 in", 6.5],
    [`2' 6 1/2"`, 30.5],
    ["12-6", 150],
    ["3.5 m", 137.75],
    ["350 cm", 137.75],
    ["3500 mm", 137.75],
    ["3,5 m", 137.75],
    ["  9  ", 108],
    ["½", 0.5, "in"],
    // Said out loud: "twelve six" is 12 ft 6 in
    ["12 6", 150],
    ["12  6", 150],
    ["12 6 1/2", 150.5],
    ["3 6", 42, "in"],
    ["12 0", 144],
  ];
  for (const [text, want, unit] of cases) {
    it(`${JSON.stringify(text)} (${unit || "ft"}) -> ${want} in`, () => {
      expect(parseLength(text, unit)).toBe(want);
    });
  }
  it("rejects what is not a length", () => {
    for (const bad of ["", "abc", "-3", "0", "12 ft abc", "ft", "1/0", "12 13", "12 6 7"]) expect(parseLength(bad), bad).toBeNull();
  });
});

describe("formatLength", () => {
  it("writes feet and inches in plain words", () => {
    expect(formatLength(150)).toBe("12 ft 6 in");
    expect(formatLength(144)).toBe("12 ft");
    expect(formatLength(8)).toBe("8 in");
    expect(formatLength(30.5)).toBe("2 ft 6 1/2 in");
    expect(formatLength(0.5)).toBe("1/2 in");
    expect(formatLength(143.9)).toBe("12 ft");
  });
  it("round trips through the field text", () => {
    for (const v of [150, 144, 36, 30.5, 21, 96, 137.75]) {
      expect(parseLength(lengthFieldText(v, "ft"), "ft"), `ft ${v}`).toBe(v);
      expect(parseLength(lengthFieldText(v, "in"), "in"), `in ${v}`).toBe(v);
    }
  });
});
