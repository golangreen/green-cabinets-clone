// The Send form: a mistyped email gets a suggestion, a place we do not serve gets a kind note,
// and neither ever stops a real customer.
import { describe, expect, it } from "vitest";
import { addressProblem, emailSuggestion, outsideArea } from "../contact";
import { validateContact } from "../SendStep";
import { EMPTY_CONTACT } from "@/lib/plans/store";

describe("email typos", () => {
  it("suggests the address the person most likely meant", () => {
    expect(emailSuggestion("bob@gmial.com")).toBe("bob@gmail.com");
    expect(emailSuggestion("bob@gmail.con")).toBe("bob@gmail.com");
    expect(emailSuggestion("bob@gmail.co")).toBe("bob@gmail.com");
    expect(emailSuggestion("Bob.Smith@yaho.com")).toBe("Bob.Smith@yahoo.com");
    expect(emailSuggestion("bob@hotmial.com")).toBe("bob@hotmail.com");
    expect(emailSuggestion("bob@iclould.com")).toBe("bob@icloud.com");
    expect(emailSuggestion("bob@buildersnyc.con")).toBe("bob@buildersnyc.com");
  });
  it("leaves real addresses alone", () => {
    for (const ok of [
      "bob@gmail.com",
      "a@mail.com",
      "a@ymail.com",
      "a@gmx.com",
      "a@me.com",
      "a@live.com",
      "a@email.com",
      "a@yahoo.ca",
      "a@hotmail.co.uk",
      "a@smithbuild.co",
      "a@nyu.edu",
      "a@aol.com",
      "a@msn.com",
      "nonsense",
      "",
    ])
      expect(emailSuggestion(ok)).toBeNull();
  });
});

describe("where the cabinets go", () => {
  it("needs something we can find", () => {
    expect(addressProblem("")).toMatch(/address or the ZIP/);
    expect(addressProblem("x")).toMatch(/5 number ZIP/);
    expect(addressProblem("1120")).toMatch(/5 number ZIP/);
    for (const ok of ["11211", "10314-2201", "123 Main St, Brooklyn", "LIC", "90210", "12 W 45th St"]) expect(addressProblem(ok)).toBeNull();
    expect(validateContact({ ...EMPTY_CONTACT, name: "Bob", email: "bob@gmail.com", address: "x" }).address).toBeTruthy();
    expect(validateContact({ ...EMPTY_CONTACT, name: "Bob", email: "bob@gmail.com", address: "90210" })).toEqual({});
  });
  it("knows our four boroughs", () => {
    for (const inside of [
      "11211",
      "10013",
      "10282",
      "11101",
      "11375",
      "11004",
      "11691",
      "10314",
      "123 Main St, Brooklyn, NY 11222",
      "Long Island City",
      "12345 Ocean Pkwy, Brooklyn",
      "",
    ])
      expect(outsideArea(inside)).toBe(false);
    for (const outside of ["90210", "10451", "07302", "10701", "11530", "400 Grand Concourse, Bronx", "5 Main St, Hoboken, NJ"]) expect(outsideArea(outside)).toBe(true);
  });
});
