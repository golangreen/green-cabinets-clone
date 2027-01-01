import { describe, expect, it } from "vitest";
import { DEFAULT_DESIGN } from "@/lib/vanity/defaults";
import { AWAY, check, deliveryWords, didYouMean, wantsFor, whereWords, type Contact } from "../contact";
import { quoteForm } from "../send";
import { short, summary } from "../words";

const ok: Contact = { name: "Maria", email: "maria@mail.com", phone: "", borough: "Queens", zip: "", wants: ["stone"], when: "", notes: "" };

describe("the quote form", () => {
  it("asks only for a name, an email and a borough, each with its own words", () => {
    expect(check(ok)).toEqual({});
    expect(Object.keys(check({ ...ok, name: " ", email: "", borough: "" }))).toEqual(["name", "email", "borough"]);
    expect(check({ ...ok, email: "maria@mail" }).email).toMatch(/name@mail.com/);
  });
  it("takes a phone in any shape, and a wrong one is said", () => {
    for (const phone of ["(718) 804-5488", "+1 718 804 5488", "7188045488"]) expect(check({ ...ok, phone })).toEqual({});
    expect(check({ ...ok, phone: "718 804" }).phone).toMatch(/10 digits/);
  });
  it("catches a mistyped mail provider and leaves real ones alone", () => {
    expect(didYouMean("bob@gmial.com")).toBe("bob@gmail.com");
    expect(didYouMean("bob@gmail.con")).toBe("bob@gmail.com");
    expect(didYouMean("bob@yaho.com")).toBe("bob@yahoo.com");
    for (const e of ["bob@gmail.com", "bob@mail.com", "bob@greencabinetsny.com", "bob@ymail.com", "bob@", ""]) expect(didYouMean(e)).toBeNull();
  });
  it("sends the price and link the customer saw, with no trade words in the customer part", async () => {
    const f = await quoteForm({ design: DEFAULT_DESIGN, contact: ok, picture: null, guard: { hp: "", elapsedMs: 9000 } });
    const customer = JSON.parse(String(f.get("customer")));
    expect(customer.total).toBe("$648");
    expect(customer.link).toMatch(/^https:\/\/greencabinetsny\.com\/designer/);
    expect(customer.wants).toEqual(["Stone top"]);
    expect(JSON.stringify(customer)).not.toMatch(/trap|u-cut|drain|\u2014/i);
    expect(String(f.get("quote"))).toContain("$648");
    expect(f.get("front_drawing_svg")).toBeTruthy();
    expect(f.get("ucut_plan_svg")).toBeTruthy();
  });
  it("outside our boroughs: asks for the ZIP, delivers, and never offers to install", async () => {
    const far = { ...ok, borough: AWAY, zip: "", wants: ["stone", "install"] as Contact["wants"] };
    expect(Object.keys(check(far))).toEqual(["zip"]);
    expect(check({ ...far, zip: "07102" })).toEqual({});
    expect(wantsFor(DEFAULT_DESIGN, true).map((w) => w.id)).toEqual(["stone", "sink", "splash"]);
    expect([whereWords(ok), whereWords({ ...far, zip: "07102" })]).toEqual(["Queens", "07102 New Jersey, delivery only"]);
    expect(deliveryWords(DEFAULT_DESIGN, { zip: "99501", name: "Alaska" })).toEqual({ price: null, words: "priced in your quote" });
    const f = await quoteForm({ design: DEFAULT_DESIGN, contact: { ...far, zip: "07102" }, picture: null, guard: { hp: "", elapsedMs: 9000 } });
    const customer = JSON.parse(String(f.get("customer")));
    expect(f.get("borough")).toBe("07102 New Jersey, delivery only");
    expect(customer.wants).toEqual(["Stone top"]);
    expect(customer.totalNote).toBe("Not in this price: stone top, sink, faucet, mirror and sales tax. Delivery to New Jersey: about $200. Your own installer puts it in and connects the water. With delivery: about $848.");
    expect(String(f.get("quote"))).toContain("Delivery to New Jersey: about $200");
  });
  it("five numbers that are no ZIP we deliver to get their own words", () => {
    const far = { ...ok, borough: AWAY };
    expect(check({ ...far, zip: "0710" }).zip).toBe("Please type your ZIP code. It has 5 numbers.");
    for (const zip of ["00802", "09012"]) expect(check({ ...far, zip }).zip).toBe("We do not know this ZIP code. Check it, or write to orders@greencabinetsny.com.");
  });
  it("far away the email shows the total with the delivery in it", async () => {
    const note = async (zip: string) => JSON.parse(String((await quoteForm({ design: DEFAULT_DESIGN, contact: { ...ok, borough: AWAY, zip }, picture: null, guard: { hp: "", elapsedMs: 9000 } })).get("customer"))).totalNote;
    expect(await note("07102")).toMatch(/With delivery: about \$848\.$/);
    expect(await note("99501")).not.toMatch(/With delivery/);
  });
  it("describes a mirror cabinet alone without a vanity", () => {
    const d = { ...DEFAULT_DESIGN, piece: "cabinet" as const };
    expect(short(d).join(" ")).not.toMatch(/drawers|sink|stone/);
    expect(summary(d).map(([k]) => k)).toEqual(["Color", "Mirror cabinet"]);
  });
});
