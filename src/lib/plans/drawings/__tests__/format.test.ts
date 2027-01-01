import { describe, expect, it } from "vitest";
import { formatFtIn, formatIn, formatSize, plainLength } from "../format";

describe("formatFtIn", () => {
  it("writes feet and inches like a shop drawing", () => {
    expect(formatFtIn(126)).toBe(`10' 6"`);
    expect(formatFtIn(86.75)).toBe(`7' 2 3/4"`);
    expect(formatFtIn(144)).toBe(`12' 0"`);
    expect(formatFtIn(72.5)).toBe(`6' 0 1/2"`);
    expect(formatFtIn(12)).toBe(`1' 0"`);
    expect(formatFtIn(9)).toBe(`9"`);
    expect(formatFtIn(0)).toBe(`0"`);
  });

  it("rounds to the nearest 1/8 in and reduces the fraction", () => {
    expect(formatFtIn(34.5)).toBe(`2' 10 1/2"`);
    expect(formatFtIn(30.25)).toBe(`2' 6 1/4"`);
    expect(formatFtIn(30.125)).toBe(`2' 6 1/8"`);
    expect(formatFtIn(30.375)).toBe(`2' 6 3/8"`);
    expect(formatFtIn(30.875)).toBe(`2' 6 7/8"`);
    expect(formatFtIn(30.06)).toBe(`2' 6"`);
    expect(formatFtIn(30.07)).toBe(`2' 6 1/8"`);
    expect(formatFtIn(0.5)).toBe(`1/2"`);
    expect(formatFtIn(11.97)).toBe(`1' 0"`);
    expect(formatFtIn(23.99)).toBe(`2' 0"`);
  });

  it("handles negatives and junk", () => {
    expect(formatFtIn(-18)).toBe(`-1' 6"`);
    expect(formatFtIn(Number.NaN)).toBe(`0"`);
    expect(formatFtIn(-0.01)).toBe(`0"`);
  });
});

describe("formatIn and formatSize", () => {
  it("writes inches", () => {
    expect(formatIn(34.5)).toBe(`34 1/2"`);
    expect(formatIn(90)).toBe(`90"`);
    expect(formatIn(4.5)).toBe(`4 1/2"`);
    expect(formatIn(15.75)).toBe(`15 3/4"`);
  });
  it("uses inches for cabinets and feet for long runs", () => {
    expect(formatSize(24)).toBe(`24"`);
    expect(formatSize(59.5)).toBe(`59 1/2"`);
    expect(formatSize(96)).toBe(`8' 0"`);
  });
});

describe("plainLength", () => {
  it("rounds to the nearest half foot in customer words", () => {
    expect(plainLength(168)).toBe("14 ft");
    expect(plainLength(30)).toBe("2 1/2 ft");
    expect(plainLength(12)).toBe("1 ft");
    expect(plainLength(140)).toBe("11 1/2 ft");
    expect(plainLength(143)).toBe("12 ft");
    expect(plainLength(14)).toBe("1 ft");
    expect(plainLength(16)).toBe("1 1/2 ft");
  });
  it("says inches under a foot", () => {
    expect(plainLength(9)).toBe("9 in");
    expect(plainLength(0)).toBe("0 in");
  });
});
