import { describe, expect, it } from "vitest";
import { DESIGN_FEE, MONTHLY_FEE, PAY_WORDS, designCredit, emailKey, feeWords, needsPayment } from "@plans/paywall.ts";

describe("who pays for a design", () => {
  it("the first design is always free", () => {
    expect(needsPayment({ on: true, earlier: 0, member: false, paid: false })).toBe(false);
  });

  it("charges from the second design on", () => {
    expect(needsPayment({ on: true, earlier: 1, member: false, paid: false })).toBe(true);
    expect(needsPayment({ on: true, earlier: 7, member: false, paid: false })).toBe(true);
  });

  it("never charges a monthly member, a paid design, or with payments switched off", () => {
    expect(needsPayment({ on: true, earlier: 3, member: true, paid: false })).toBe(false);
    expect(needsPayment({ on: true, earlier: 3, member: false, paid: true })).toBe(false);
    expect(needsPayment({ on: false, earlier: 3, member: false, paid: false })).toBe(false);
  });

  it("knows one person by one email key", () => {
    expect(emailKey("  Sarah.Chen+kitchen2@GMail.com ")).toBe("sarahchen@gmail.com");
    expect(emailKey("sarah.chen@googlemail.com")).toBe("sarahchen@gmail.com");
    // dots matter outside Gmail
    expect(emailKey("j.doe+x@studio.nyc")).toBe("j.doe@studio.nyc");
    expect(emailKey("")).toBe("");
  });

  it("credits a paid design fee to the order, not a monthly fee", () => {
    const at = "2026-11-28T00:00:00Z";
    expect(designCredit({ paid: { plan: "design", amount: DESIGN_FEE, currency: "usd", at, session: "cs_1", credit: DESIGN_FEE } })).toBe(DESIGN_FEE);
    expect(designCredit({ paid: { plan: "monthly", amount: MONTHLY_FEE, currency: "usd", at, session: "cs_2", credit: 0 } })).toBe(0);
    expect(designCredit({ needed: true })).toBe(0);
    expect(designCredit(null)).toBe(0);
  });

  it("says the prices the owner picked", () => {
    expect(DESIGN_FEE).toBe(29);
    expect(MONTHLY_FEE).toBe(4.99);
    expect(feeWords(DESIGN_FEE)).toBe("$29");
    expect(feeWords(MONTHLY_FEE)).toBe("$4.99");
    expect(PAY_WORDS.lede).toContain("$29");
    expect(PAY_WORDS.lede).toContain("$4.99 a month");
    for (const w of Object.values(PAY_WORDS).flatMap((v) => (typeof v === "string" ? [v] : Object.values(v)))) expect(w).not.toMatch(/—/);
  });
});
