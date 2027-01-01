import { describe, expect, it } from "vitest";
import { boroughOf, deliveryTo, placeOf } from "../delivery";

describe("delivery anywhere in the USA", () => {
  it.each([
    ["07102", "New Jersey"], ["10601", "New York"], ["06390", "New York"], ["06103", "Connecticut"], ["19103", "Pennsylvania"], ["02108", "Massachusetts"], ["33101", "Florida"], ["60601", "Illinois"],
    ["75201", "Texas"], ["73301", "Texas"], ["88510", "Texas"], ["90210", "California"], ["98101", "Washington"], ["20001", "Washington, D.C."], ["20101", "Virginia"], ["99501", "Alaska"], ["96813", "Hawaii"], ["00901", "Puerto Rico"],
  ])("knows that %s is in %s", (zip, name) => expect(placeOf(zip)?.name).toBe(name));
  it("knows every state once, and says no to what is not a ZIP", () => {
    const names = new Set<string>();
    for (let i = 0; i < 1000; i++) {
      const p = placeOf(`${String(i).padStart(3, "0")}01`);
      if (p) names.add(p.name);
    }
    expect([...names].filter((n) => n !== "Washington, D.C." && n !== "Puerto Rico")).toHaveLength(50);
    for (const no of ["", "1", "1120", "112061", "00000", "abcde", "09012"]) expect(placeOf(no), no).toBeNull();
  });
  it("has one price for one piece, and asks us for islands, Alaska and bigger orders", () => {
    const price = (zip: string, pieces = 1) => deliveryTo(placeOf(zip)!, pieces);
    expect(["10601", "07102", "06103", "19103", "90210"].map((z) => price(z))).toEqual([150, 200, 250, 300, 400]);
    expect([price("99501"), price("96813"), price("00901"), price("07102", 3)]).toEqual([null, null, null, null]);
  });
  it("sees a ZIP where we install", () => {
    expect(["11206", "10012", "11101", "11691", "11004", "10301"].map(boroughOf)).toEqual(["Brooklyn", "Manhattan", "Queens", "Queens", "Queens", "Staten Island"]);
    for (const no of ["10451", "11030", "07102", "1120"]) expect(boroughOf(no), no).toBeNull();
  });
});
