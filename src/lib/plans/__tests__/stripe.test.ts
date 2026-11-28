import { describe, expect, it } from "vitest";
import { checkoutParams, formEncode, periodEnd, stripeCall, verifyStripeSignature } from "../../../../supabase/functions/_shared/plans-server/stripe.ts";

async function sign(raw: string, secret: string, t: number): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(`${t}.${raw}`)));
  return [...mac].map((b) => b.toString(16).padStart(2, "0")).join("");
}

describe("Stripe helpers", () => {
  it("encodes nested params the way Stripe reads them", () => {
    const s = formEncode({ mode: "payment", line_items: [{ quantity: 1, price_data: { currency: "usd", unit_amount: 2900 } }], skip: undefined });
    expect(decodeURIComponent(s)).toBe("mode=payment&line_items[0][quantity]=1&line_items[0][price_data][currency]=usd&line_items[0][price_data][unit_amount]=2900");
  });

  it("asks $29 once for a design and $4.99 a month for the plan, and comes back to the flow", () => {
    const base = { quoteId: "q1", email: "a@b.co", emailKey: "a@b.co", site: "https://greencabinetsny.com" };
    const one = checkoutParams({ ...base, plan: "design" }) as Record<string, unknown>;
    expect(one.mode).toBe("payment");
    expect(JSON.stringify(one)).toContain('"unit_amount":2900');
    expect(one.success_url).toBe("https://greencabinetsny.com/price-my-plans?paid=1");
    expect(one.cancel_url).toBe("https://greencabinetsny.com/price-my-plans?paid=0");
    expect((one.metadata as Record<string, string>).quote_id).toBe("q1");
    const monthly = checkoutParams({ ...base, plan: "monthly" }) as Record<string, unknown>;
    expect(monthly.mode).toBe("subscription");
    expect(JSON.stringify(monthly)).toContain('"unit_amount":499');
    expect(JSON.stringify(monthly)).toContain('"interval":"month"');
    // the view token never goes to Stripe
    expect(JSON.stringify([one, monthly])).not.toMatch(/#k=|viewToken|token/);
  });

  it("accepts only a fresh, correctly signed webhook", async () => {
    const raw = JSON.stringify({ id: "evt_1", type: "checkout.session.completed" });
    const secret = "whsec_test_123";
    const t = 1_800_000_000;
    const good = await sign(raw, secret, t);
    expect(await verifyStripeSignature(raw, `t=${t},v1=${good}`, secret, t + 10)).toBe(true);
    expect(await verifyStripeSignature(raw, `t=${t},v1=deadbeef,v1=${good}`, secret, t)).toBe(true);
    expect(await verifyStripeSignature(raw + " ", `t=${t},v1=${good}`, secret, t)).toBe(false);
    expect(await verifyStripeSignature(raw, `t=${t},v1=${good}`, "whsec_other", t)).toBe(false);
    expect(await verifyStripeSignature(raw, `t=${t},v1=${good}`, secret, t + 3600)).toBe(false);
    expect(await verifyStripeSignature(raw, "", secret, t)).toBe(false);
  });

  it("reads the end of the paid month from either API shape", () => {
    expect(periodEnd({ current_period_end: 1_800_000_000 })).toBe(new Date(1_800_000_000_000).toISOString());
    expect(periodEnd({ items: { data: [{ current_period_end: 1_800_000_000 }] } })).toBe(new Date(1_800_000_000_000).toISOString());
    expect(periodEnd({})).toBeNull();
  });

  it("sends the secret key only in the header and reports Stripe's errors", async () => {
    const seen: Array<{ url: string; init: RequestInit }> = [];
    const ok = (async (url: string, init: RequestInit) => {
      seen.push({ url, init });
      return new Response(JSON.stringify({ id: "cs_1", url: "https://checkout.stripe.com/x" }), { status: 200 });
    }) as unknown as typeof fetch;
    const r = await stripeCall<{ url: string }>("sk_test_x", "POST", "checkout/sessions", { mode: "payment" }, ok);
    expect(r.url).toContain("checkout.stripe.com");
    expect(seen[0].url).toBe("https://api.stripe.com/v1/checkout/sessions");
    expect((seen[0].init.headers as Record<string, string>).Authorization).toBe("Bearer sk_test_x");
    expect(String(seen[0].init.body)).not.toContain("sk_test_x");
    const bad = (async () => new Response(JSON.stringify({ error: { type: "invalid_request_error", message: "No such price" } }), { status: 400 })) as unknown as typeof fetch;
    await expect(stripeCall("sk_test_x", "POST", "checkout/sessions", {}, bad)).rejects.toThrow(/400 invalid_request_error No such price/);
  });
});
