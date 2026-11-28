// Price my plans: the small part of Stripe we use, with plain fetch and Web Crypto (no SDK).
// Pure apart from the network calls, so the tests can run it: no Deno globals in here.

import { DESIGN_FEE, MONTHLY_FEE, type PayPlan } from "../plans/paywall.ts";

const API = "https://api.stripe.com/v1";

type FormValue = string | number | boolean | null | undefined | FormValue[] | { [k: string]: FormValue };

/** Stripe's form encoding: nested keys in brackets (line_items[0][price_data][currency]=usd). */
export function formEncode(params: Record<string, FormValue>): string {
  const out: string[] = [];
  const walk = (v: FormValue, key: string) => {
    if (v === undefined || v === null) return;
    if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${key}[${i}]`));
    else if (typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, key ? `${key}[${k}]` : k);
    else out.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(v))}`);
  };
  walk(params, "");
  return out.join("&");
}

/** One call to Stripe. Throws with Stripe's own message (owner logs only, never shown to customers). */
export async function stripeCall<T = Record<string, unknown>>(
  key: string,
  method: "GET" | "POST",
  path: string,
  params: Record<string, FormValue> = {},
  fetcher: typeof fetch = fetch,
): Promise<T> {
  const body = formEncode(params);
  const url = method === "GET" && body ? `${API}/${path}?${body}` : `${API}/${path}`;
  const res = await fetcher(url, {
    method,
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/x-www-form-urlencoded", "Stripe-Version": "2025-08-27.basil" },
    body: method === "POST" ? body : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const err = (data.error || {}) as { message?: string; type?: string };
    throw new Error(`stripe ${path}: ${res.status} ${err.type || ""} ${err.message || ""}`.trim());
  }
  return data as T;
}

/** The Checkout session for one design ($29, comes off the order) or the monthly plan ($4.99). */
export function checkoutParams(o: { plan: PayPlan; quoteId: string; email: string; emailKey: string; site: string }): Record<string, FormValue> {
  const back = `${o.site}/price-my-plans`;
  const metadata = { quote_id: o.quoteId, plan: o.plan, email_key: o.emailKey };
  const common = {
    customer_email: o.email,
    client_reference_id: o.quoteId,
    success_url: `${back}?paid=1`,
    cancel_url: `${back}?paid=0`,
    metadata,
  };
  if (o.plan === "design") {
    return {
      ...common,
      mode: "payment",
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: "usd",
            unit_amount: Math.round(DESIGN_FEE * 100),
            product_data: { name: "Green Cabinets design", description: "Your 3D design, drawings and price. Comes off your cabinet order." },
          },
        },
      ],
      payment_intent_data: { metadata },
    };
  }
  return {
    ...common,
    mode: "subscription",
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: "usd",
          unit_amount: Math.round(MONTHLY_FEE * 100),
          recurring: { interval: "month" },
          product_data: { name: "Green Cabinets monthly design plan", description: "Unlimited designs. Cancel any time." },
        },
      },
    ],
    subscription_data: { metadata },
  };
}

function hex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/**
 * Check a Stripe-Signature header ("t=169...,v1=abc...,v1=def...") against the raw body:
 * HMAC-SHA256 of "t.body" with the endpoint's signing secret, and t within `toleranceSec`.
 */
export async function verifyStripeSignature(raw: string, header: string, secret: string, nowSec = Math.floor(Date.now() / 1000), toleranceSec = 300): Promise<boolean> {
  if (!header || !secret) return false;
  const parts = header.split(",").map((p) => p.trim().split("="));
  const t = Number(parts.find(([k]) => k === "t")?.[1]);
  const sigs = parts.filter(([k]) => k === "v1").map(([, v]) => v || "");
  if (!Number.isFinite(t) || !sigs.length) return false;
  if (Math.abs(nowSec - t) > toleranceSec) return false;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const want = hex(await crypto.subtle.sign("HMAC", key, enc.encode(`${t}.${raw}`)));
  return sigs.some((s) => sameText(s, want));
}

/** When a subscription's paid month ends (the field moved to its items in newer API versions), ISO. */
export function periodEnd(sub: Record<string, unknown>): string | null {
  const items = (sub.items as { data?: Array<{ current_period_end?: number }> } | undefined)?.data || [];
  const sec = Number(sub.current_period_end ?? items[0]?.current_period_end);
  return Number.isFinite(sec) && sec > 0 ? new Date(sec * 1000).toISOString() : null;
}
