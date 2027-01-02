// Price my plans (server only): the three emails, as email-safe HTML (tables and inline styles).
// Warm light background, charcoal text, brass buttons. Every customer string is escaped.
//
// Customer emails go to whatever address was typed, signed with our domain, so
// they never carry free text the sender typed: the greeting is a checked first
// name or "Hello,", areas are named by kind ("Kitchen", "Bathroom vanity"), and
// anything link-like is stripped. Link tokens sit in the URL fragment (#k=),
// which browsers never send to a server or to analytics.

import { resendAuthHeaders, RESEND_GATEWAY_URL } from "../resendGateway.ts";
import type { CostReport, CustomerPrice, ProjectSpec } from "../plans/types.ts";
import { coversWords, handover, needsDeliveryCheck, notCoveredWords, PICKUP_WORDS, type Handover } from "../plans/area.ts";
import { heldWords, outsourcedWords, projectWords } from "../plans/costWords.ts";
import { handPricedWords } from "../plans/hand.ts";
import type { Flag } from "./flags.ts";
import { designCredit, feeWords, type Payment } from "../plans/paywall.ts";
import { redact } from "./http.ts";
import { areaLabels, areaMaterials, areaSummary, customerMaterialsLine, materialsLine, money, pct, ROLE_WORDS, sizeWords, stripUrls } from "./words.ts";

export const FROM = "Green Cabinets <orders@greencabinetsny.com>";
export const ORDERS = "orders@greencabinetsny.com";
const TEST_INBOX = "delivered@resend.dev";
/** The site's mark on a charcoal tile (public/email-logo.png, 160 px, shown at 52 px). */
const LOGO = "https://greencabinetsny.com/email-logo.png";

export function siteUrl(): string {
  return (Deno.env.get("PLAN_SITE_URL") || "https://greencabinetsny.com").replace(/\/+$/, "");
}

export function customerPageUrl(id: string, viewToken: string): string {
  return `${siteUrl()}/price-my-plans/p/${id}#k=${viewToken}`;
}

export function reviewPageUrl(id: string, adminToken: string): string {
  return `${siteUrl()}/price-my-plans/review/${id}#k=${adminToken}`;
}

/** Test mode: a customer at @resend.dev sends the owner report to Resend's test inbox. */
export function isTestCustomer(email: string | undefined): boolean {
  return /@resend\.dev$/i.test(String(email || "").trim());
}

export function ownerRecipients(customerEmail: string | undefined): string[] {
  if (isTestCustomer(customerEmail)) return [TEST_INBOX];
  const extra = (Deno.env.get("PLAN_QUOTE_NOTIFY") || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter((s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s));
  return Array.from(new Set([ORDERS, ...extra]));
}

export const esc = (s: unknown): string =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const multiline = (s: unknown) => esc(s).replace(/\r?\n/g, "<br>");

// ---------------------------------------------------------------- building blocks

const C = {
  page: "#F4EFE6",
  card: "#FFFDF9",
  line: "#E7DFD1",
  text: "#2B2A28",
  muted: "#6E675D",
  brass: "#C6A15B",
  onBrass: "#1F1D1A",
  soft: "#F8F3EA",
  warn: "#8A5A14",
};
const SANS = "Helvetica, Arial, sans-serif";
const SERIF = "Georgia, 'Times New Roman', serif";

function frame(opts: { preheader: string; body: string; footerNote?: string }): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light"><title>Green Cabinets</title></head>
<body style="margin:0;padding:0;background:${C.page};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${C.page};">${esc(opts.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.page};">
<tr><td align="center" style="padding:28px 12px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:${C.card};border:1px solid ${C.line};border-radius:14px;">
<tr><td style="padding:22px 28px 8px 28px;">
  <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
    <td style="padding-right:14px;"><img src="${LOGO}" width="52" height="52" alt="" style="display:block;width:52px;height:52px;border-radius:10px;background:#141210;"></td>
    <td style="font-family:${SERIF};font-size:20px;color:${C.text};">Green Cabinets</td>
  </tr></table>
</td></tr>
${opts.body}
<tr><td style="padding:20px 28px 26px 28px;border-top:1px solid ${C.line};font-family:${SANS};font-size:13px;line-height:20px;color:${C.muted};">
  ${opts.footerNote ? `${opts.footerNote}<br><br>` : ""}Green Cabinets, custom cabinets and millwork. Designed in Bushwick.<br>
  <a href="https://greencabinetsny.com" style="color:${C.muted};">greencabinetsny.com</a>
</td></tr>
</table>
</td></tr></table>
</body></html>`;
}

function row(inner: string, pad = "8px 28px"): string {
  return `<tr><td style="padding:${pad};">${inner}</td></tr>`;
}

function h1(t: string): string {
  return row(`<h1 style="margin:0;font-family:${SERIF};font-weight:normal;font-size:28px;line-height:34px;color:${C.text};">${t}</h1>`, "10px 28px 4px 28px");
}

function p(t: string, size = 16): string {
  return row(`<p style="margin:0;font-family:${SANS};font-size:${size}px;line-height:${Math.round(size * 1.55)}px;color:${C.text};">${t}</p>`);
}

function h2(t: string): string {
  return row(`<h2 style="margin:12px 0 0 0;font-family:${SERIF};font-weight:normal;font-size:20px;color:${C.text};">${t}</h2>`, "14px 28px 2px 28px");
}

/** A brass button, or an outline one for a second, quieter action next to a brass one. */
function button(href: string, label: string, big = false, outline = false): string {
  const cell = outline ? `style="border-radius:10px;border:2px solid ${C.brass};"` : `bgcolor="${C.brass}" style="border-radius:10px;"`;
  const pad = big ? "18px 34px" : outline ? "13px 28px" : "15px 30px";
  return row(
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:10px auto;"><tr>
      <td align="center" ${cell}>
        <a href="${esc(href)}" style="display:inline-block;padding:${pad};font-family:${SANS};font-size:${big ? 18 : 16}px;font-weight:bold;color:${outline ? C.text : C.onBrass};text-decoration:none;border-radius:10px;">${esc(label)}</a>
      </td></tr></table>`,
    "14px 28px",
  );
}

function image(url: string | undefined, alt: string): string {
  if (!url) return "";
  return row(`<img src="${esc(url)}" width="544" alt="${esc(alt)}" style="display:block;width:100%;max-width:544px;height:auto;border-radius:10px;border:1px solid ${C.line};">`, "12px 28px");
}

/** Two-column rows: [left, right, bold?] */
function table(rows: Array<[string, string, boolean?]>, opts: { shade?: boolean } = {}): string {
  const trs = rows
    .map(
      ([l, r, bold], i) => `<tr>
        <td style="padding:10px 12px;font-family:${SANS};font-size:15px;line-height:21px;color:${C.text};${bold ? "font-weight:bold;" : ""}${i ? `border-top:1px solid ${C.line};` : ""}">${l}</td>
        <td align="right" style="padding:10px 12px;font-family:${SANS};font-size:15px;line-height:21px;color:${C.text};white-space:nowrap;${bold ? "font-weight:bold;" : ""}${i ? `border-top:1px solid ${C.line};` : ""}">${r}</td>
      </tr>`,
    )
    .join("");
  return row(
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid ${C.line};border-radius:10px;${opts.shade ? `background:${C.soft};` : ""}">${trs}</table>`,
  );
}

function callout(t: string): string {
  return row(
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="padding:14px 16px;background:${C.soft};border-left:4px solid ${C.brass};border-radius:6px;font-family:${SANS};font-size:15px;line-height:22px;color:${C.text};">${t}</td></tr></table>`,
  );
}

const range = (low: number, high: number) => `${money(low)} to ${money(high)}`;

// ---------------------------------------------------------------- customer receipt

/** Delivery only, outside New York City. */
const AWAY_WORDS = "It goes outside New York City, so we look at the distance first. We tell you the delivery price before you pay anything.";

const greet = (firstName: string) => (firstName ? `Hi ${esc(firstName)},` : "Hello,");

export function receiptEmail(input: {
  /** Already checked with safeFirstName ("" for "Hello,"). */
  firstName: string;
  spec: ProjectSpec;
  price: CustomerPrice;
  pageUrl: string;
  /** Goes outside New York City (needsDeliveryCheck): its delivery price is told after we look at the distance. */
  away?: boolean;
}): { subject: string; html: string } {
  const { spec, price } = input;
  const plansOnly = spec.areas.length === 0;
  const byHandWords = handPricedWords(spec);
  const labels = areaLabels(spec);
  const byPrice = new Map(price.areas.map((a) => [a.areaId, a]));
  const byHand = Boolean(price.handPriced);
  const areaRows: Array<[string, string, boolean?]> = spec.areas.map((area) => {
    const mats = stripUrls(customerMaterialsLine(areaMaterials(spec, area), area));
    const r = byPrice.get(area.id);
    return [
      `${esc(labels.get(area.id) || "Cabinets")}${mats ? `<br><span style="font-size:13px;color:${C.muted};">${esc(mats)}</span>` : ""}`,
      !byHand && r ? range(r.low, r.high) : "",
    ];
  });
  if (!byHand) areaRows.push(["Total", range(price.total.low, price.total.high), true]);
  const body = [
    h1("We got your plans"),
    p(
      plansOnly
        ? `${greet(input.firstName)} thank you for sending your plans to Green Cabinets. They are with us now.`
        : byHand
          ? `${greet(input.firstName)} thank you for sending your design to Green Cabinets. Here is everything you picked.`
        : `${greet(input.firstName)} thank you for sending your design to Green Cabinets. Here is the price range for everything you picked.`,
    ),
    plansOnly ? "" : table(areaRows),
    callout(
      byHand
        ? `<strong>${esc(byHandWords)}</strong>`
        : `<strong>Your final price comes within 1 business day, after we check your plans.</strong> ${
            `It includes ${coversWords(handover(input.spec), input.away).toLowerCase()}. ${notCoveredWords(handover(input.spec), input.away)}`.trim()
          }`,
    ),
    input.away ? callout(AWAY_WORDS) : "",
    handover(input.spec) === "pickup" && !plansOnly ? callout(PICKUP_WORDS) : "",
    button(input.pageUrl, plansOnly ? "See your page" : "See your design", true),
    p(`Questions or changes? Just reply to this email and we will help.`, 15),
  ].join("\n");
  if (byHand) {
    return {
      subject: "We got your plans: Green Cabinets",
      html: frame({ preheader: byHandWords, body }),
    };
  }
  return {
    subject: `Your Green Cabinets price range: ${range(price.total.low, price.total.high)}`,
    html: frame({ preheader: `Your price range is ${range(price.total.low, price.total.high)}. Your final price comes within 1 business day.`, body }),
  };
}

// ---------------------------------------------------------------- owner report

export function ownerEmail(input: {
  quoteId: string;
  role: string;
  customer: Record<string, string | undefined>;
  spec: ProjectSpec;
  report: CostReport & { extras?: Array<{ label: string; price: number; cost: number }>; minimumAdded?: number; heldAdded?: number };
  flags: Flag[];
  files: Array<{ kind: string; name: string; url: string }>;
  heroUrl?: string;
  reviewUrl: string;
  /** Files left out because the design went over the per-design size limit. */
  skipped?: string[];
  test: boolean;
  /** The customer got no receipt from us (our daily cap for receipts was reached): write to them yourself. */
  receiptHeld?: boolean;
  /** Paying for a second design (null for a free first design). */
  payment?: Payment | null;
}): { subject: string; html: string } {
  const { spec, report, customer } = input;
  const t = report.totals;
  const cp = report.customer;
  const extrasList = report.extras || [];
  const minimumAdded = Number(report.minimumAdded || 0);
  const heldAdded = Number(report.heldAdded || 0);
  const summary = areaSummary(spec) || "Plans";
  const hand = cp.handPriced;
  const shown = hand ? `no price (we price this one by hand: ${esc(hand.reason)})` : `<strong>${range(cp.total.low, cp.total.high)}</strong>`;
  const mailto = `mailto:${String(customer.email || "")}?subject=${encodeURIComponent("Your Green Cabinets design")}`;

  const cust: Array<[string, string, boolean?]> = [
    ["Name", esc(customer.name)],
    ["Email", `<a href="mailto:${esc(customer.email)}" style="color:${C.text};">${esc(customer.email)}</a>`],
  ];
  if (customer.phone) cust.push(["Phone", `<a href="tel:${esc(String(customer.phone).replace(/[^\d+]/g, ""))}" style="color:${C.text};">${esc(customer.phone)}</a>`]);
  if (customer.address) cust.push(["Address", esc(customer.address)]);
  if (customer.zip) cust.push(["ZIP", esc(customer.zip)]);
  cust.push(["I am a", esc(ROLE_WORDS[input.role] || input.role)]);
  const paid = input.payment?.paid;
  const credit = designCredit(input.payment);
  cust.push([
    "Design fee",
    paid?.plan === "design"
      ? `<strong>Paid ${feeWords(credit)}</strong>: take it off their cabinet order`
      : paid?.plan === "monthly" || input.payment?.member
        ? "Monthly plan member"
        : "First design, free",
  ]);
  if (customer.timing) cust.push(["Timing", esc(customer.timing)]);

  // Per-area sell and cost from the cost lines.
  const perArea = new Map<string, { sell: number; cost: number }>();
  for (const l of report.lines) {
    const v = perArea.get(l.areaId) || { sell: 0, cost: 0 };
    v.sell += l.sell;
    v.cost += l.cost;
    perArea.set(l.areaId, v);
  }
  const rangeById = new Map(cp.areas.map((a) => [a.areaId, a]));
  const areaBlocks = spec.areas
    .map((a) => {
      const m = areaMaterials(spec, a);
      const r = rangeById.get(a.id);
      const pa = perArea.get(a.id);
      const conf = typeof a.confidence === "number" ? ` &middot; read ${Math.round(a.confidence * 100)}% sure` : "";
      return `<tr><td style="padding:10px 12px;border-top:1px solid ${C.line};font-family:${SANS};font-size:14px;line-height:20px;color:${C.text};">
        <strong>${esc(a.name)}</strong> <span style="color:${C.muted};">(${esc(a.kind)}${conf})</span><br>
        ${esc(sizeWords(a))}<br>
        <span style="color:${C.muted};">${esc(materialsLine(m, a))}</span><br>
        ${r ? `Shown: ${range(r.low, r.high)}` : ""}${pa ? ` &middot; sell ${money(pa.sell)} &middot; cost ${money(pa.cost)}` : ""}
        ${a.check ? `<br><span style="color:${C.warn};">Check: ${esc(a.check)}</span>` : ""}
      </td></tr>`;
    })
    .join("");
  const projectLines = perArea.get("project");

  const costRows: Array<[string, string, boolean?]> = [
    ["Cabinets and parts, built", money(t.material)],
    [
      "Installation",
      spec.install === false
        ? handover(spec) === "pickup" ? "Left out: they pick it up" : "Left out: supply and delivery only"
        : `${round1(t.installFt)} ft at ${money(report.rates.install.perFt)}/ft = ${money(t.install)}`,
    ],
    [`Design, ${round1(t.designHrs)} h at ${money(report.rates.designHour)}/h`, money(t.labor - t.install)],
    ...(t.sub > 0 ? ([[`${outsourcedWords(report.lines, extrasList.length > 0)} (outsourced)`, money(t.sub)]] as Array<[string, string]>) : []),
    ["Direct cost", money(t.direct)],
    [`Overhead ${pct(report.rates.overhead)}`, money(t.overhead)],
    [`Contingency ${pct(report.rates.contingency)}`, money(t.contingency)],
    ["Floor (no profit)", money(t.floor), true],
    [`Profit ${pct(report.rates.profit)}`, money(t.profit)],
    ...(Math.abs(heldAdded) >= 0.5 ? ([[heldWords(heldAdded), money(heldAdded)]] as Array<[string, string]>) : []),
    ...(minimumAdded > 0 ? ([["Added to reach the minimum job", money(minimumAdded)]] as Array<[string, string]>) : []),
    ["Sell", money(t.sell), true],
    ["Margin", pct(t.margin)],
  ];

  const flagHtml = input.flags.length
    ? row(
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid ${C.line};border-radius:10px;">${input.flags
          .map(
            (f, i) =>
              `<tr><td style="padding:9px 12px;${i ? `border-top:1px solid ${C.line};` : ""}font-family:${SANS};font-size:14px;line-height:20px;color:${C.warn};"><strong>${esc(f.area)}:</strong> ${esc(f.text)}</td></tr>`,
          )
          .join("")}</table>`,
      )
    : p("Nothing flagged.", 14);

  const fileHtml = input.files.length
    ? row(
        input.files
          .map(
            (f) =>
              `<a href="${esc(f.url)}" style="font-family:${SANS};font-size:14px;line-height:24px;color:${C.text};">${esc(f.name)}</a> <span style="font-family:${SANS};font-size:12px;color:${C.muted};">${esc(KIND_LABEL[f.kind] || f.kind)}</span>`,
          )
          .join("<br>"),
      )
    : p("No files were uploaded (sizes were typed in).", 14);

  const away = needsDeliveryCheck(spec, customer.zip);
  const body = [
    away ? callout(`<strong>Outside New York City, ZIP ${esc(customer.zip)}: delivery only.</strong> Check the distance and tell them the delivery price before they pay anything.`) : "",
    handover(spec) === "pickup" ? callout("<strong>They pick it up.</strong> No delivery and no installation in this price. Tell them the day and where to come.") : "",
    input.test ? callout("<strong>Test lead.</strong> The customer email is a Resend test address.") : "",
    input.receiptHeld ? callout("<strong>No receipt went to the customer.</strong> We had a lot of designs today, so we kept this lead but did not email them. Please write to them.") : "",
    h1(hand ? "New plans to price by hand" : "New plans priced"),
    p(`${esc(summary)}. Customer saw ${shown}. Computed sell ${money(t.sell)}, floor ${money(t.floor)}, margin ${pct(t.margin)}.`),
    button(input.reviewUrl, "Review and send final price", true),
    image(input.heroUrl, "3D view"),
    h2("Customer"),
    table(cust),
    button(mailto, "Write to the customer", false, true),
    p("Replying to this email goes to orders@greencabinetsny.com, not to the customer: this email has your costs in it.", 13),
    customer.notes ? p(`<strong>Notes:</strong> ${multiline(customer.notes)}`, 15) : "",
    h2("Areas"),
    row(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid ${C.line};border-radius:10px;">${areaBlocks.replace(/border-top:1px solid [^;]+;/, "")}</table>`),
    projectLines ? p(`Project lines (${projectWords(spec).toLowerCase().replace(" and ", ", ")}): sell ${money(projectLines.sell)}, cost ${money(projectLines.cost)}.`, 14) : "",
    extrasList.length ? p(`Extras: ${extrasList.map((e) => `${esc(e.label)} ${money(e.price)} (cost ${money(e.cost)})`).join(", ")}`, 14) : "",
    h2("Cost summary"),
    table(costRows, { shade: true }),
    h2("Please check"),
    flagHtml,
    h2("Plan files"),
    fileHtml,
    input.skipped?.length ? p(`Not attached (over the size limit for one design): ${input.skipped.map(esc).join(", ")}`, 14) : "",
    // one filled brass button (at the top); down here a plain link does the same
    row(
      `<p style="margin:0;text-align:center;font-family:${SANS};font-size:15px;line-height:24px;"><a href="${esc(input.reviewUrl)}" style="color:${C.text};text-decoration:underline;">Review and send final price</a></p>`,
      "10px 28px 16px 28px",
    ),
  ].join("\n");

  return {
    subject: hand ? `New plans to price by hand: ${summary}` : `New plans priced: ${summary}, ${range(cp.total.low, cp.total.high)}`,
    html: frame({
      preheader: `${customer.name || "A customer"} sent plans. ${hand ? "Price by hand." : `${range(cp.total.low, cp.total.high)}.`}`,
      body,
      footerNote: `Lead ${esc(input.quoteId.slice(0, 8))}. The review button works for anyone who has this email: do not forward it. This link works for 90 days. File links work for 7 days.`,
    }),
  };
}

const KIND_LABEL: Record<string, string> = {
  plan: "plan",
  marked: "marked up",
  render3d: "3D view",
  drawing: "drawing",
};

function round1(n: number): string {
  return (Math.round((Number(n) || 0) * 10) / 10).toString();
}

// ---------------------------------------------------------------- final price

export function finalEmail(input: {
  /** Already checked with safeFirstName ("" for "Hello,"). */
  firstName: string;
  price: number;
  rows: Array<{ label: string; pct: number; amount: number; when: string }>;
  note?: string;
  pageUrl: string;
  /** Installed by us (also when missing), delivered, or picked up. */
  how?: Handover;
  /** Delivery only, outside New York City: its delivery price is not in here. */
  away?: boolean;
  /** A paid design fee that comes off the price, $. */
  credit?: number;
}): { subject: string; html: string } {
  const hi = `${greet(input.firstName)} we`;
  const how = input.how ?? "install";
  const left = [notCoveredWords(how, input.away), how === "pickup" ? PICKUP_WORDS : input.away ? AWAY_WORDS : ""].filter(Boolean).join(" ");
  const credit = Math.max(0, Number(input.credit) || 0);
  const sched: Array<[string, string, boolean?]> = input.rows.map((r) => [
    `${esc(r.label)} (${Math.round(r.pct)}%)<br><span style="font-size:13px;color:${C.muted};">${esc(r.when)}</span>`,
    money(r.amount),
  ]);
  if (credit > 0) {
    sched.push(["Your price", money(input.price)]);
    sched.push(["Your design fee, already paid", `- ${money(credit)}`]);
    sched.push(["Left to pay", money(input.price - credit), true]);
  } else sched.push(["Total", money(input.price), true]);
  const body = [
    h1("Your price is ready"),
    p(`${hi} checked your plans. Here is your price from Green Cabinets.`),
    row(
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" style="padding:18px 12px;background:${C.soft};border-radius:12px;">
        <div style="font-family:${SANS};font-size:14px;color:${C.muted};">Your price</div>
        <div style="font-family:'Times New Roman', Times, serif;font-variant-numeric:lining-nums;font-feature-settings:'lnum' 1;font-size:40px;line-height:48px;color:${C.text};">${money(input.price)}</div>
        <div style="font-family:${SANS};font-size:14px;color:${C.muted};">${coversWords(how, input.away)}</div>
      </td></tr></table>`,
      "12px 28px",
    ),
    left ? p(left, 15) : "",
    input.note ? callout(multiline(input.note)) : "",
    h2("How you pay"),
    table(sched),
    button(input.pageUrl, "See your proposal", true),
    p("Questions or changes? Just reply to this email and we will help.", 15),
  ].join("\n");
  return {
    subject: `Your price from Green Cabinets: ${money(input.price)}`,
    html: frame({ preheader: `Your price is ${money(input.price)}. See your proposal and payment schedule.`, body }),
  };
}

// ---------------------------------------------------------------- send

export interface SendResult {
  ok: boolean;
  id?: string;
  error?: string;
}

export async function sendEmail(msg: { to: string[]; subject: string; html: string; replyTo?: string }): Promise<SendResult> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(`${RESEND_GATEWAY_URL}/emails`, {
        method: "POST",
        headers: resendAuthHeaders(),
        body: JSON.stringify({
          from: FROM,
          to: msg.to,
          subject: msg.subject,
          html: msg.html,
          reply_to: msg.replyTo || ORDERS,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok && body?.id) return { ok: true, id: String(body.id) };
      const err = `resend ${res.status}: ${redact(String(body?.message || body?.name || "")).slice(0, 200)}`;
      if (res.status < 500 && res.status !== 429) return { ok: false, error: err };
      console.error("plan email retry", err);
    } catch (e) {
      console.error("plan email retry", redact(e instanceof Error ? e.message : String(e)).slice(0, 200));
    }
    await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
  }
  return { ok: false, error: "resend unavailable" };
}

/** Resend's delivery state for a sent email ("delivered", "bounced", ...), or why it is unknown. */
export async function emailStatus(id: string): Promise<{ lastEvent?: string; unknown?: string }> {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 4000);
    const res = await fetch(`${RESEND_GATEWAY_URL}/emails/${encodeURIComponent(id)}`, { headers: resendAuthHeaders(), signal: ctrl.signal });
    clearTimeout(timer);
    const body = await res.json().catch(() => ({}));
    if (!res.ok) return { unknown: `resend ${res.status} ${String(body?.name || "").slice(0, 60)}` };
    return typeof body?.last_event === "string" ? { lastEvent: body.last_event } : { unknown: "no event yet" };
  } catch {
    return { unknown: "timeout" };
  }
}
