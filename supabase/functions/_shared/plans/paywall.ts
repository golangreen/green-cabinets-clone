// Price my plans: who pays for a design (owner, 2026-11-28).
//
// A customer's first design is free: 3D, drawings, price and the owner's final price.
// From the second design on (same email), each design costs DESIGN_FEE, which comes off
// their cabinet order, or MONTHLY_FEE a month for as many designs as they like.
// Payments run through Stripe; with no Stripe key on the server nobody is ever asked to pay.
//
// Pure TypeScript, shared by the browser and Deno. No secrets in here.

/** One design, $ (comes off the cabinet order). */
export const DESIGN_FEE = 29;
/** Unlimited designs, $ a month. */
export const MONTHLY_FEE = 4.99;

export type PayPlan = "design" | "monthly";

/** What the server keeps on a design about paying for it (plan_quotes.payment). */
export interface Payment {
  /** The design waits for payment: a second design from this email, no monthly plan. */
  needed?: boolean;
  neededAt?: string;
  /** The plan picked at checkout and its Stripe checkout session. */
  plan?: PayPlan;
  session?: string;
  /** Paid (set by Stripe's webhook). credit: $ that comes off the cabinet order. */
  paid?: { plan: PayPlan; amount: number; currency: string; at: string; session: string; credit: number };
  /** Sent free because the email has a monthly plan that is active. */
  member?: boolean;
}

/** What finalize answers when a design waits for payment. */
export interface PaymentAsk {
  needed: true;
  design: number;
  monthly: number;
}

/**
 * One key per person: lower case, no "+tag", and for Gmail no dots (they all reach the same
 * inbox), so a second design cannot dodge the fee with "me+2@" or "m.e@gmail.com".
 */
export function emailKey(email: string | undefined | null): string {
  const e = String(email || "").trim().toLowerCase();
  const at = e.lastIndexOf("@");
  if (at < 1) return e;
  let local = e.slice(0, at).split("+")[0];
  let domain = e.slice(at + 1);
  if (domain === "googlemail.com") domain = "gmail.com";
  if (domain === "gmail.com") local = local.replace(/\./g, "");
  return `${local}@${domain}`;
}

/**
 * Does this design wait for payment? Only with payments switched on, only from the second
 * design (`earlier`: designs this email already sent), never with an active monthly plan,
 * and never once paid.
 */
export function needsPayment(o: { on: boolean; earlier: number; member: boolean; paid: boolean }): boolean {
  return o.on && o.earlier > 0 && !o.member && !o.paid;
}

/** $ that comes off the cabinet order: a paid design fee (monthly fees are not credited). */
export function designCredit(p: Payment | null | undefined): number {
  if (!p?.paid || p.paid.plan !== "design") return 0;
  const v = Number(p.paid.credit);
  return Number.isFinite(v) && v > 0 ? Math.round(v * 100) / 100 : 0;
}

/** "$29", "$4.99" */
export function feeWords(v: number): string {
  return Number.isInteger(v) ? `$${v}` : `$${v.toFixed(2)}`;
}

/** Customer words for the payment screen and the FAQ. */
export const PAY_WORDS = {
  title: "Your first design was free",
  lede: `Thank you for coming back. From your second design on, each design is ${feeWords(DESIGN_FEE)}, or ${feeWords(MONTHLY_FEE)} a month for as many as you like.`,
  design: { title: "This design", price: feeWords(DESIGN_FEE), hint: "Comes off your cabinet order" },
  monthly: { title: "Monthly plan", price: `${feeWords(MONTHLY_FEE)} a month`, hint: "Unlimited designs. Cancel any time." },
  credit: `Your ${feeWords(DESIGN_FEE)} comes off your cabinet order when you order with us.`,
  secure: "Secure card payment by Stripe. We never see your card.",
  faq: `Your first design is free: the 3D view, the drawings, your price and our final price. After that, each new design is ${feeWords(DESIGN_FEE)}, and it comes off your cabinet order when you order with us. Pros who design often can pick ${feeWords(MONTHLY_FEE)} a month for unlimited designs.`,
} as const;
