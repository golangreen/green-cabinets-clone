// Price my plans (server only): paying for a second design (see ../plans/paywall.ts).
//
// Switched on only when both Stripe secrets are set (STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET)
// and plan_settings "paywall" is not "off". Until then every design is free, as before.

import { db, type QuoteRow } from "./db.ts";
import { emailKey, needsPayment, type Payment, type PayPlan } from "../plans/paywall.ts";
import { checkoutParams, periodEnd, stripeCall, verifyStripeSignature } from "./stripe.ts";

export function stripeKey(): string | null {
  return Deno.env.get("STRIPE_SECRET_KEY") || null;
}

function webhookSecret(): string | null {
  return Deno.env.get("STRIPE_WEBHOOK_SECRET") || null;
}

let setting: { value: string; at: number } | null = null;

/** The owner's switch: plan_settings key "paywall" = "off" turns paying off even with Stripe set up. */
async function ownerSwitch(): Promise<string> {
  if (setting && Date.now() - setting.at < 60_000) return setting.value;
  const { data } = await db().from("plan_settings").select("value").eq("key", "paywall").maybeSingle();
  const v = data?.value;
  const value = typeof v === "string" ? v : typeof (v as { mode?: unknown } | null)?.mode === "string" ? String((v as { mode: string }).mode) : "on";
  setting = { value, at: Date.now() };
  return value;
}

export async function payOn(): Promise<boolean> {
  if (!stripeKey() || !webhookSecret()) return false;
  return (await ownerSwitch()) !== "off";
}

export function keyOf(row: Pick<QuoteRow, "customer"> & { email_key?: string | null }): string {
  return row.email_key || emailKey(row.customer?.email);
}

/** An active monthly plan for this person, or null. */
export async function memberFor(key: string): Promise<{ stripe_customer: string | null; subscription: string | null } | null> {
  if (!key) return null;
  const { data, error } = await db()
    .from("plan_members")
    .select("stripe_customer, subscription, status, current_period_end")
    .eq("email_key", key)
    .maybeSingle();
  if (error) throw new Error(`member: ${error.message}`);
  if (!data || !["active", "trialing", "past_due"].includes(String(data.status))) return null;
  const end = Date.parse(String(data.current_period_end || ""));
  // a day of grace past the paid month, for Stripe's renewal to arrive
  if (Number.isFinite(end) && end + 86_400_000 < Date.now()) return null;
  return { stripe_customer: data.stripe_customer, subscription: data.subscription };
}

/** Designs this person already sent (drafts do not count), not counting this one. */
async function earlierDesigns(key: string, id: string): Promise<number> {
  if (!key) return 0;
  const { count, error } = await db()
    .from("plan_quotes")
    .select("id", { count: "exact", head: true })
    .eq("email_key", key)
    .in("status", ["new", "sent", "won", "lost"])
    .neq("id", id);
  if (error) throw new Error(`earlier designs: ${error.message}`);
  return count || 0;
}

/** Does this draft wait for payment? `member` is true when a monthly plan let it through. */
export async function gate(row: QuoteRow & { email_key?: string | null; payment?: Payment | null }): Promise<{ needed: boolean; member: boolean }> {
  // Designs sent from the iPhone app stay free, even with Stripe on (owner, 2026-11-30).
  if (row.channel === "app") return { needed: false, member: false };
  if (!(await payOn())) return { needed: false, member: false };
  const pay = (row.payment || {}) as Payment;
  if (pay.paid) return { needed: false, member: false };
  const key = keyOf(row);
  const earlier = await earlierDesigns(key, row.id);
  if (!earlier) return { needed: false, member: false };
  const member = Boolean(await memberFor(key));
  return { needed: needsPayment({ on: true, earlier, member, paid: false }), member };
}

/** A Stripe Checkout page for this design. */
export async function checkoutUrl(row: QuoteRow & { email_key?: string | null }, plan: PayPlan, site: string): Promise<{ url: string; session: string }> {
  const key = stripeKey();
  if (!key) throw new Error("stripe is not set up");
  const s = await stripeCall<{ id: string; url: string }>(
    key,
    "POST",
    "checkout/sessions",
    checkoutParams({ plan, quoteId: row.id, email: String(row.customer?.email || ""), emailKey: keyOf(row), site }),
  );
  return { url: s.url, session: s.id };
}

/** Stripe's page where a monthly member updates the card or cancels. */
export async function billingUrl(key: string, site: string): Promise<string | null> {
  const sk = stripeKey();
  const m = await memberFor(key);
  if (!sk || !m?.stripe_customer) return null;
  const s = await stripeCall<{ url: string }>(sk, "POST", "billing_portal/sessions", { customer: m.stripe_customer, return_url: `${site}/price-my-plans` });
  return s.url;
}

async function saveMember(key: string, email: string, sub: Record<string, unknown>, customer: string | null) {
  const { error } = await db()
    .from("plan_members")
    .upsert(
      {
        email_key: key,
        email,
        stripe_customer: customer,
        subscription: String(sub.id),
        status: String(sub.status || "incomplete"),
        current_period_end: periodEnd(sub),
        updated_at: new Date().toISOString(),
      },
      { onConflict: "email_key" },
    );
  if (error) throw new Error(`save member: ${error.message}`);
}

/**
 * Handle one Stripe webhook call: check the signature, handle each event once, and on a
 * paid checkout mark the design paid and `release` it (send it on, as a free one would be).
 */
export async function stripeWebhook(req: Request, release: (id: string) => Promise<void>): Promise<Response> {
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  const sk = stripeKey();
  const secret = webhookSecret();
  if (!sk || !secret) return reply({ error: "Not set up." }, 503);
  const raw = await req.text();
  if (raw.length > 512 * 1024) return reply({ error: "Too big." }, 413);
  if (!(await verifyStripeSignature(raw, req.headers.get("stripe-signature") || "", secret))) return reply({ error: "Bad signature." }, 400);
  const event = JSON.parse(raw) as { id: string; type: string; data: { object: Record<string, unknown> } };

  // once per event: a second delivery of the same event is a no-op
  const { error: dup } = await db().from("plan_stripe_events").insert({ id: event.id, type: event.type });
  if (dup) {
    if (dup.code === "23505") return reply({ ok: true, duplicate: true });
    throw new Error(`stripe event: ${dup.message}`);
  }
  try {
    await onEvent(sk, event, release);
  } catch (e) {
    // let Stripe send it again
    await db().from("plan_stripe_events").delete().eq("id", event.id);
    console.error("plan-quote stripe", String((e as Error)?.message || e).slice(0, 300));
    return reply({ error: "Failed." }, 500);
  }
  return reply({ ok: true });
}

async function onEvent(sk: string, event: { type: string; data: { object: Record<string, unknown> } }, release: (id: string) => Promise<void>) {
  const o = event.data.object;
  if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
    const meta = (o.metadata || {}) as Record<string, string>;
    const id = meta.quote_id;
    if (!id) return;
    // a bank payment still on its way: async_payment_succeeded comes when it lands
    if (o.mode === "payment" && o.payment_status !== "paid") return;
    const plan: PayPlan = meta.plan === "monthly" ? "monthly" : "design";
    const { data: row, error } = await db().from("plan_quotes").select("*").eq("id", id).maybeSingle();
    if (error) throw new Error(`load paid quote: ${error.message}`);
    if (!row) return;
    const q = row as QuoteRow & { email_key?: string | null; payment?: Payment | null };
    const key = keyOf(q);
    if (plan === "monthly" && typeof o.subscription === "string") {
      const sub = await stripeCall<Record<string, unknown>>(sk, "GET", `subscriptions/${o.subscription}`);
      await saveMember(key, String(q.customer?.email || ""), sub, typeof o.customer === "string" ? o.customer : null);
    }
    const amount = Math.round(Number(o.amount_total || 0)) / 100;
    const payment: Payment = {
      ...((q.payment || {}) as Payment),
      paid: { plan, amount, currency: String(o.currency || "usd"), at: new Date().toISOString(), session: String(o.id || ""), credit: plan === "design" ? amount : 0 },
    };
    const { error: up } = await db().from("plan_quotes").update({ payment }).eq("id", id);
    if (up) throw new Error(`mark paid: ${up.message}`);
    await release(id);
    return;
  }
  if (event.type === "customer.subscription.updated" || event.type === "customer.subscription.deleted") {
    const { error } = await db()
      .from("plan_members")
      .update({ status: String(o.status || (event.type.endsWith("deleted") ? "canceled" : "active")), current_period_end: periodEnd(o), updated_at: new Date().toISOString() })
      .eq("subscription", String(o.id));
    if (error) throw new Error(`update member: ${error.message}`);
  }
}
