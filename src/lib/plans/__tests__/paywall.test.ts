import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { gate } from "../../../../supabase/functions/_shared/plans-server/pay.ts";
import { DESIGN_FEE, MONTHLY_FEE, PAY_WORDS, designCredit, emailKey, feeWords, needsPayment } from "@plans/paywall.ts";

// pay.ts reads Stripe keys from Deno.env and the database through db(); both are stood in for here.
// Plain closures (not vi.fn) so the config's mockReset does not wipe them between tests.
const touched: string[] = [];
let earlierCount = 0;
vi.mock("../../../../supabase/functions/_shared/plans-server/db.ts", () => {
  const builder = (table: string) => {
    const b: Record<string, unknown> = {};
    const chain = () => b;
    b.select = chain;
    b.eq = chain;
    b.in = chain;
    b.neq = chain;
    b.maybeSingle = async () => ({ data: null, error: null });
    // `await ...neq("id", id)` is how earlierDesigns reads its count
    b.then = (res: (v: unknown) => unknown) => {
      touched.push(table);
      return Promise.resolve({ count: earlierCount, error: null }).then(res);
    };
    return b;
  };
  return { db: () => ({ from: builder }) };
});

const row = (channel?: "web" | "app") =>
  ({ id: "q1", customer: { email: "sam@example.com" }, email_key: "sam@example.com", payment: null, ...(channel ? { channel } : {}) }) as unknown as Parameters<typeof gate>[0];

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

describe("the gate, with Stripe switched on", () => {
  beforeEach(() => {
    touched.length = 0;
    earlierCount = 1;
    vi.stubGlobal("Deno", { env: { get: (k: string) => (k === "STRIPE_SECRET_KEY" ? "sk_test_x" : k === "STRIPE_WEBHOOK_SECRET" ? "whsec_x" : undefined) } });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("still asks a website design from the second one on", async () => {
    expect(await gate(row("web"))).toEqual({ needed: true, member: false });
    expect(await gate(row())).toEqual({ needed: true, member: false });
  });

  it("never asks a design sent from the app, even from the second one on", async () => {
    expect(await gate(row("app"))).toEqual({ needed: false, member: false });
    // it does not even look at the person's earlier designs
    expect(touched).toEqual([]);
  });
});
