// Price my plans: saves a customer's design, prices it on the server, takes the
// plan files, emails the customer a receipt and the owner the full report, and
// lets the owner review, reprice and send the final price by secret link.
//
// POST JSON { action, ... }. Actions:
//   table                                   sell table for the browser (cached)
//   create      customer, spec, files       -> { id, viewToken, customerPrice, uploads, skipped }
//   finalize    id, viewToken               -> status new, two emails (once); or, for a second design
//                                              with payments on, { ok: false, payment } and it waits
//   checkout    id, viewToken, plan         -> { url } Stripe Checkout for a waiting design
//   billing     id, viewToken               -> { url } Stripe page to manage a monthly plan
//   POST ?hook=stripe                        Stripe's webhook: a paid design is sent on (see pay.ts)
//   get         id, viewToken               -> customer-safe view
//   review      id, adminToken              -> everything, with costs (the owner's draft when there is one)
//   reprice     id, adminToken, spec        -> save the owner's edits as a draft, price them, review payload
//   send-final  id, adminToken, price, ...  -> draft promoted, final saved, customer emailed
//   status      id, adminToken, status      -> won | lost | new
//   cleanup     key                         -> retention now (optional daily cron; also runs on its own, see cleanup.ts)
// Internal costs only ever leave in review / reprice / send-final responses.
//
// Owner edits stay in draft_spec / draft_pricing: the customer's page keeps showing what
// they sent (spec, customer_price) until send-final promotes the draft.
//
// Spend caps (all counted in plan_events, across every function instance):
//   creates: 6 per connection (IP) per hour and 10 per day, refused past that;
//   past 150 creates a day for everyone together the design is still saved and the owner
//   still gets it, only the customer receipt is held back (the owner never loses a lead);
//   customer receipts: 3 per email address per day.
// Customer responses carry prices only: whole-hundred mids, never costs.

import { forZip, handover, needsDeliveryCheck } from "../_shared/plans/area.ts";
import { costReport, sellTable } from "../_shared/plans/engine.ts";
import { paymentSchedule, type SellTable } from "../_shared/plans/sell.ts";
import type { CostReport, CustomerPrice, ProjectSpec } from "../_shared/plans/types.ts";
import { cleanupIfDue, cleanupNow, inBackground } from "../_shared/plans-server/cleanup.ts";
import {
  ADMIN_LINK_DAYS,
  claimEmail,
  db,
  limit,
  type Limit,
  loadQuote,
  putJson,
  type QuoteRow,
  updateQuote,
  VIEW_LINK_DAYS,
} from "../_shared/plans-server/db.ts";
import {
  customerPageUrl,
  siteUrl,
  emailStatus,
  finalEmail,
  isTestCustomer,
  ownerEmail,
  ownerRecipients,
  receiptEmail,
  reviewPageUrl,
  sendEmail,
} from "../_shared/plans-server/emails.ts";
import { quoteFlags } from "../_shared/plans-server/flags.ts";
import { HttpError, ipOf, json, readJson, redact, serve } from "../_shared/plans-server/http.ts";
import { DAY, filePath, listFiles, removeMany, signedUpload, signMany, type StoredFile, uniqueNames } from "../_shared/plans-server/storage.ts";
import { newToken, safeEqual, sha256Hex } from "../_shared/plans-server/tokens.ts";
import {
  createSchema,
  FILE_KINDS,
  type FileKind,
  MAX_READ_CHARS,
  MAX_TOTAL_BYTES,
  MIN_DWELL_MS,
  ownerSpecSchema,
  parseOr,
  z,
} from "../_shared/plans-server/validate.ts";
import { safeFirstName } from "../_shared/plans-server/words.ts";
import { billingUrl, checkoutUrl, gate, keyOf, payOn, stripeWebhook } from "../_shared/plans-server/pay.ts";
import { DESIGN_FEE, MONTHLY_FEE, designCredit, emailKey, type Payment } from "../_shared/plans/paywall.ts";

const MAX_BODY = 2 * 1024 * 1024;
const HOUR = 3600;

/** Refused past these (one connection). */
const IP_CREATE_LIMITS: Limit[] = [
  { scope: "ip", max: 6, seconds: HOUR, name: "ip-hour" },
  { scope: "ip", max: 10, seconds: DAY, name: "ip-day" },
];
/** Past this the design is still saved and sent to the owner; only the customer receipt waits. */
const DAY_CREATE_LIMITS: Limit[] = [{ scope: "global", max: 150, seconds: DAY }];
/** A hard ceiling for everyone, so nobody can flood the owner's inbox or storage. */
const HARD_CREATE_LIMITS: Limit[] = [{ scope: "global", max: 400, seconds: DAY, name: "hard-day" }];
const RECEIPT_LIMITS: Limit[] = [{ scope: "detail", max: 3, seconds: DAY }];
const CLEANUP_LIMITS: Limit[] = [{ scope: "global", max: 6, seconds: HOUR }];

/** Links in emails: 7 days. Links on the pages: 1 day (the page asks again). */
const EMAIL_LINK_SECONDS = 7 * DAY;

let tableCache: SellTable | null = null;

const handler = serve("plan-quote", async (req) => {
    if (req.method === "GET") {
      const action = new URL(req.url).searchParams.get("action");
      if (action === "table") return table();
      throw new HttpError(405, "Not allowed.");
    }
    if (req.method !== "POST") throw new HttpError(405, "Not allowed.");
    const body = await readJson(req, MAX_BODY);
    switch (body.action) {
      case "table":
        return table();
      case "create":
        return json(await create(body, req));
      case "finalize":
        return json(await finalize(body));
      case "get": {
        const row = await loadQuote(body.id, body.viewToken, "view");
        return json(customerView(row, await signAll(row)));
      }
      case "review":
        return json(await reviewPayload(await loadQuote(body.id, body.adminToken, "admin"), body.emailStatus === true));
      case "reprice":
        return json(await reprice(body));
      case "send-final":
        return json(await sendFinal(body));
      case "status":
        return json(await setStatus(body));
      case "cleanup":
        return json(await cleanup(body, req));
      case "checkout":
        return json(await checkout(body, req));
      case "billing":
        return json(await billing(body));
      default:
        throw new HttpError(400, "Unknown action.");
    }
  });

Deno.serve(async (req) => {
  // Stripe's webhook: server to server, signed, raw body (pay.ts checks the signature)
  if (req.method === "POST" && new URL(req.url).searchParams.get("hook") === "stripe") {
    try {
      return await stripeWebhook(req, releasePaid);
    } catch (e) {
      console.error("plan-quote stripe hook", redact(String((e as Error)?.message || e)).slice(0, 300));
      return json({ error: "Failed." }, 500);
    }
  }
  return handler(req);
});

// ---------------------------------------------------------------- table

function table(): Response {
  if (!tableCache) tableCache = sellTable();
  return json(tableCache, 200, { "Cache-Control": "public, max-age=600" });
}

// ---------------------------------------------------------------- prices for customers

const hundred = (v: unknown) => Math.round((Number(v) || 0) / 100) * 100;
const priceRange = (r: unknown) => {
  const x = (r || {}) as Record<string, unknown>;
  return { low: Number(x.low) || 0, high: Number(x.high) || 0, mid: hundred(x.mid) };
};

/**
 * The price a customer may see: ranges, a mid rounded to whole hundreds (never the
 * exact computed sell), and handPriced when we price the job by hand. Only known
 * fields are copied, so nothing internal can ride along.
 */
function publicPrice(cp: CustomerPrice | Record<string, unknown> | null | undefined): CustomerPrice | null {
  if (!cp) return null;
  const c = cp as CustomerPrice;
  const out: CustomerPrice = {
    areas: (Array.isArray(c.areas) ? c.areas : []).map((a) => ({ areaId: String(a.areaId), name: String(a.name ?? ""), ...priceRange(a) })),
    total: priceRange(c.total),
  };
  if (c.handPriced) out.handPriced = { reason: String(c.handPriced.reason || "").slice(0, 300) };
  if (Array.isArray(c.groups)) out.groups = c.groups.map((g) => ({ id: g.id, low: Number(g.low) || 0, high: Number(g.high) || 0 }));
  if (c.install) out.install = { included: c.install.included !== false, amount: hundred(c.install.amount) };
  return out;
}

// ---------------------------------------------------------------- create

interface Planned {
  name: string;
  kind: FileKind;
  type: string;
  size: number;
  path: string;
}

/** Words that never blame a person: one connection may be a whole office. */
function limitError(which: string): HttpError {
  return which === "ip-hour"
    ? new HttpError(429, "We have received several designs from this internet connection in the last hour. Please try again a little later, or write to us at orders@greencabinetsny.com.", { code: "too-many-tries" })
    : new HttpError(429, "We have received a lot of designs from this internet connection today. Please try again tomorrow, or write to us at orders@greencabinetsny.com.", { code: "too-many-tries" });
}

async function create(body: Record<string, unknown>, req: Request) {
  const d = parseOr(createSchema, body, "Please check your details and try again.");
  if (d.guard.hp.trim() !== "" || d.guard.elapsedMs < MIN_DWELL_MS) {
    throw new HttpError(400, "Please take a moment to check your details, then send again.");
  }
  let read: unknown = null;
  if (d.read !== undefined && d.read !== null) {
    if (typeof d.read !== "object") throw new HttpError(400, "Please check your details and try again.", { fields: ["read"] });
    if (JSON.stringify(d.read).length > MAX_READ_CHARS) throw new HttpError(413, "Your plans are too big to save in one go. Please send fewer pages.");
    read = d.read;
  }

  const id = crypto.randomUUID();
  const ip = ipOf(req);
  const over = await limit("create", ip, IP_CREATE_LIMITS, id);
  if (over) throw limitError(over);
  if ((await limit("create-hard", ip, HARD_CREATE_LIMITS, id)) !== null) {
    throw new HttpError(429, "We are getting a very large number of designs today. Please write to us at orders@greencabinetsny.com and we will price yours by hand.", { code: "busy-today" });
  }
  inBackground("plan-quote cleanup", cleanupIfDue);
  // Past the daily cap for everyone we still keep the lead; only the customer receipt waits.
  const busyDay = (await limit("create-day", ip, DAY_CREATE_LIMITS, id)) !== null;

  // Customers never set extras (the schema drops them) and never set prices: we price here.
  // Outside our boroughs the delivery price comes later, so none of it is in this one.
  const spec = forZip(d.spec as unknown as ProjectSpec, d.customer.zip);
  // No rooms is only for "send my plans as they are": then plans must come with it.
  if (!spec.areas.length && !(d.files || []).some((f) => f.kind === "plan")) {
    throw new HttpError(400, "Please add your plans, or tell us about at least one room.", { fields: ["spec"] });
  }
  const report = costReport(spec);

  // Files are taken in the order sent until the design reaches MAX_TOTAL_BYTES;
  // the rest are skipped (a prefix, so uploads[i] still matches files[i]).
  const sent = d.files || [];
  const accepted: typeof sent = [];
  const skipped: string[] = [];
  let total = 0;
  for (const f of sent) {
    if (skipped.length || total + f.size > MAX_TOTAL_BYTES) {
      skipped.push(f.name.slice(0, 200));
      continue;
    }
    total += f.size;
    accepted.push(f);
  }

  const viewToken = newToken();
  const names = uniqueNames(accepted);
  const planned: Planned[] = accepted.map((f, i) => ({
    name: f.name.slice(0, 200),
    kind: f.kind,
    type: f.type,
    size: f.size,
    path: filePath(id, f.kind, names[i]),
  }));

  const { error } = await db()
    .from("plan_quotes")
    .insert({
      id,
      status: "draft",
      role: d.role,
      customer: d.customer,
      email_key: emailKey(d.customer.email),
      channel: d.channel,
      spec,
      read,
      pricing: report,
      customer_price: report.customer,
      submitted_price: report.customer,
      files: { planned, skipped },
      view_token: viewToken,
      view_token_hash: await sha256Hex(viewToken),
      // Nobody holds an admin link until finalize makes a fresh one.
      admin_token_hash: await sha256Hex(newToken()),
      admin_token_expires_at: null,
      view_expires_at: new Date(Date.now() + VIEW_LINK_DAYS * DAY * 1000).toISOString(),
      emails: busyDay ? { receipt: { skipped: new Date().toISOString(), reason: "daily-cap" } } : {},
      ip,
      user_agent: (req.headers.get("user-agent") || "").slice(0, 300),
    });
  if (error) throw new Error(`insert quote: ${error.message}`);

  const uploads = await Promise.all(
    planned.map(async (f) => {
      const s = await signedUpload(f.path);
      return { name: f.name, kind: f.kind, path: f.path, signedUrl: s.signedUrl, token: s.token };
    }),
  );
  return { id, viewToken, customerPrice: publicPrice(report.customer), uploads, skipped };
}

// ---------------------------------------------------------------- finalize

async function finalize(body: Record<string, unknown>) {
  let row = await loadQuote(body.id, body.viewToken, "view");
  inBackground("plan-quote cleanup", cleanupIfDue);

  if (row.status === "draft") {
    const meta = (row.files || {}) as { planned?: Planned[]; skipped?: string[] };
    // A design that waited for payment already has its files checked and saved.
    const checked = savedFiles(row.files);
    const planned = (meta.planned || []) as Planned[];
    const stored = await listFiles(row.id);
    const storedByPath = new Map<string, StoredFile>();
    for (const k of FILE_KINDS) for (const f of stored[k]) storedByPath.set(f.path, f);
    // A file is there only if it is no bigger than the size we signed it for.
    const ok = (f: Planned) => {
      const s = storedByPath.get(f.path);
      return Boolean(s && (!s.size || s.size <= f.size));
    };
    const missing = checked ? [] : planned.filter((f) => !ok(f));
    if (missing.length && body.skipMissing !== true) {
      throw new HttpError(409, "Some files did not finish uploading. Please try again.", { missing: missing.map((m) => m.name) });
    }
    let files = {} as Record<FileKind, StoredFile[]> & { skipped?: string[] };
    if (checked) files = checked;
    else {
      for (const k of FILE_KINDS) files[k] = [];
      for (const f of planned) {
        const s = storedByPath.get(f.path);
        if (s && ok(f)) files[f.kind].push({ name: f.name, path: f.path, type: s.type || f.type, size: s.size || f.size });
      }
      if (meta.skipped?.length) files.skipped = meta.skipped;
    }
    // "Send my plans as they are" (no rooms) is only a lead when a plan actually arrived.
    const areas = (row.spec as { areas?: unknown[] } | null)?.areas;
    if (!(Array.isArray(areas) && areas.length) && !files.plan.length) {
      throw new HttpError(409, "Your plans did not reach us. Please add them again and send, or tell us about at least one room.", { code: "no-plans" });
    }
    // From the second design on (payments switched on): the design waits until it is paid for.
    const pay = await gate(row);
    if (pay.needed) {
      const payment: Payment = { ...((row.payment || {}) as Payment), needed: true, neededAt: ((row.payment || {}) as Payment).neededAt || new Date().toISOString() };
      await db().from("plan_quotes").update({ files, payment }).eq("id", row.id).eq("status", "draft");
      return { ok: false, id: row.id, status: "draft", payment: { needed: true, design: DESIGN_FEE, monthly: MONTHLY_FEE } };
    }
    const payment = pay.member ? { ...((row.payment || {}) as Payment), member: true } : row.payment;
    // Only one caller moves draft -> new. From here on the upload links stop working (plan_guard_upload).
    const { data, error } = await db()
      .from("plan_quotes")
      .update({ status: "new", files, payment })
      .eq("id", row.id)
      .eq("status", "draft")
      .select("*")
      .maybeSingle();
    if (error) throw new Error(`finalize: ${error.message}`);
    row = (data as QuoteRow | null) || (await loadQuote(body.id, body.viewToken, "view"));
  }

  const emailed = await sendSubmitEmails(row);
  return {
    ok: true,
    id: row.id,
    status: row.status,
    emailed: { receipt: emailed.receipt, owner: emailed.owner },
    ...(emailed.receiptLimited ? { receiptLimited: true, receiptReason: emailed.receiptReason || "recipient-limit" } : {}),
  };
}

/** Files a waiting design already checked and saved (the final shape, not the upload plan). */
function savedFiles(v: unknown): (Record<FileKind, StoredFile[]> & { skipped?: string[] }) | null {
  const f = (v || {}) as Record<string, unknown>;
  if (Array.isArray(f.planned) || !FILE_KINDS.every((k) => Array.isArray(f[k]))) return null;
  return f as Record<FileKind, StoredFile[]> & { skipped?: string[] };
}

/** Stripe said a waiting design is paid: send it on, exactly as a free one goes (status new, two emails). */
async function releasePaid(id: string): Promise<void> {
  const { data, error } = await db().from("plan_quotes").select("*").eq("id", id).maybeSingle();
  if (error) throw new Error(`load paid: ${error.message}`);
  let row = data as QuoteRow | null;
  if (!row) return;
  if (row.status === "draft") {
    const files = savedFiles(row.files);
    // Paid before the files were checked (should not happen): the customer's page finishes it.
    if (!files) return;
    const { data: moved, error: e2 } = await db().from("plan_quotes").update({ status: "new", files }).eq("id", id).eq("status", "draft").select("*").maybeSingle();
    if (e2) throw new Error(`release paid: ${e2.message}`);
    if (moved) row = moved as QuoteRow;
  }
  await sendSubmitEmails(row);
}

const CHECKOUT_LIMITS: Limit[] = [{ scope: "ip", max: 12, seconds: HOUR }];

/** A Stripe Checkout page for a design that waits for payment. */
async function checkout(body: Record<string, unknown>, req: Request) {
  const row = await loadQuote(body.id, body.viewToken, "view");
  const plan = body.plan === "monthly" ? "monthly" : body.plan === "design" ? "design" : null;
  if (!plan) throw new HttpError(400, "Please pick one design or the monthly plan.");
  const pay = (row.payment || {}) as Payment;
  if (row.status !== "draft" || pay.paid) throw new HttpError(409, "This design is on its way to us already.", { code: "not-needed" });
  if (!pay.needed) throw new HttpError(409, "This design does not need paying for.", { code: "not-needed" });
  if (!(await payOn())) throw new HttpError(503, "Card payments are not open yet. Please write to us at orders@greencabinetsny.com.", { code: "pay-off" });
  const over = await limit("checkout", ipOf(req), CHECKOUT_LIMITS, row.id);
  if (over) throw new HttpError(429, "Please wait a little, then try again.", { code: "too-many-tries" });
  const s = await checkoutUrl(row, plan, siteUrl());
  await db().from("plan_quotes").update({ payment: { ...pay, plan, session: s.session } }).eq("id", row.id);
  return { url: s.url };
}

/** Stripe's page to update the card or cancel a monthly plan. */
async function billing(body: Record<string, unknown>) {
  const row = await loadQuote(body.id, body.viewToken, "view");
  const url = await billingUrl(keyOf(row), siteUrl());
  if (!url) throw new HttpError(404, "We could not find a monthly plan for this email.", { code: "no-plan" });
  return { url };
}

/** What a customer may see about paying for their design. */
function paymentView(row: QuoteRow) {
  const p = (row.payment || {}) as Payment;
  return {
    waiting: row.status === "draft" && Boolean(p.needed) && !p.paid,
    paid: p.paid ? p.paid.plan : null,
    credit: designCredit(p),
    monthly: Boolean(p.member) || p.paid?.plan === "monthly",
  };
}

function filesOf(row: QuoteRow): Record<FileKind, StoredFile[]> {
  const f = (row.files || {}) as Record<string, unknown>;
  const out = {} as Record<FileKind, StoredFile[]>;
  for (const k of FILE_KINDS) out[k] = Array.isArray(f[k]) ? (f[k] as StoredFile[]) : [];
  return out;
}

function heroFile(files: Record<FileKind, StoredFile[]>): StoredFile | undefined {
  return files.render3d.find((f) => /-angle\.[a-z]+$/.test(f.name)) || files.render3d[0];
}

/**
 * Customer receipt and owner report, each sent exactly once (a retry sends only
 * what failed). The receipt is held back when the address already got 3 today, or
 * when create found the daily cap for everyone reached; the owner report always goes.
 */
async function sendSubmitEmails(row: QuoteRow): Promise<{ receipt: boolean; owner: boolean; receiptLimited?: boolean; receiptReason?: string }> {
  const done = (k: string) => Boolean(row.emails?.[k]?.sent || row.emails?.[k]?.skipped);
  const out: { receipt: boolean; owner: boolean; receiptLimited?: boolean; receiptReason?: string } = { receipt: Boolean(row.emails?.receipt?.sent), owner: done("owner") };
  if (row.emails?.receipt?.skipped) {
    out.receiptLimited = true;
    out.receiptReason = String(row.emails.receipt.reason || "recipient-limit");
  }
  const receiptHeld = row.emails?.receipt?.reason === "daily-cap";
  if (done("receipt") && out.owner) return out;

  const spec = row.spec as unknown as ProjectSpec;
  const report = row.pricing as unknown as CostReport;
  const price = (row.customer_price || report.customer) as unknown as CustomerPrice;
  const files = filesOf(row);
  const customer = row.customer || {};
  const email = String(customer.email || "").trim().toLowerCase();
  const now = () => new Date().toISOString();

  const jobs: Promise<void>[] = [];
  if (!done("receipt") && row.view_token && (await claimEmail(row.id, "receipt"))) {
    jobs.push(
      (async () => {
        const over = await limit("email-receipt", row.ip || "server", RECEIPT_LIMITS, row.id, await sha256Hex(`receipt:${email}`));
        if (over) {
          await putJson(row.id, "emails", "receipt", { skipped: now(), reason: "recipient-limit" });
          out.receiptLimited = true;
          out.receiptReason = "recipient-limit";
          return;
        }
        const mail = receiptEmail({
          firstName: safeFirstName(customer.name),
          spec,
          price,
          pageUrl: customerPageUrl(row.id, row.view_token!),
          away: needsDeliveryCheck(spec, String(customer.zip || "")),
        });
        const r = await sendEmail({ to: [email], ...mail });
        await putJson(row.id, "emails", "receipt", r.ok ? { sent: now(), id: r.id } : { failed: now(), error: r.error });
        out.receipt = r.ok;
      })(),
    );
  }
  if (!out.owner && (await claimEmail(row.id, "owner"))) {
    jobs.push(
      (async () => {
        const hero = heroFile(files);
        const ownerFiles = [...files.plan, ...files.marked, ...files.drawing, ...files.render3d];
        const signed = await signMany([...ownerFiles.map((f) => f.path), hero?.path || ""], EMAIL_LINK_SECONDS);
        // A fresh admin link each time the owner report goes out; the old one stops working.
        const adminToken = newToken();
        await updateQuote(row.id, {
          admin_token_hash: await sha256Hex(adminToken),
          admin_token_expires_at: new Date(Date.now() + ADMIN_LINK_DAYS * DAY * 1000).toISOString(),
        });
        const mail = ownerEmail({
          quoteId: row.id,
          role: row.role,
          customer,
          spec,
          report,
          flags: quoteFlags(spec),
          files: ownerFiles.filter((f) => signed[f.path]).map((f) => ({ kind: kindOf(f.path), name: f.name, url: signed[f.path] })),
          heroUrl: hero ? signed[hero.path] : undefined,
          reviewUrl: reviewPageUrl(row.id, adminToken),
          skipped: ((row.files || {}) as { skipped?: string[] }).skipped || [],
          test: isTestCustomer(customer.email),
          receiptHeld,
          payment: (row.payment || null) as Payment | null,
        });
        // Replies go to orders@ (the default), never to the customer: this email has our costs.
        const r = await sendEmail({ to: ownerRecipients(customer.email), ...mail });
        await putJson(row.id, "emails", "owner", r.ok ? { sent: now(), id: r.id } : { failed: now(), error: r.error });
        out.owner = r.ok;
      })(),
    );
  }
  await Promise.all(jobs);
  return out;
}

function kindOf(path: string): string {
  return path.split("/")[1] || "";
}

// ---------------------------------------------------------------- views

interface SignedFiles {
  urls: Record<string, string>;
}

/** Owner photos of unsent edits live under "draft:<area>-<view>" in renders. */
const isDraftKey = (key: string) => key.startsWith("draft:");

/** Signed links for the design's files and photos (draft photos only for the owner). */
async function signAll(row: QuoteRow, owner = false): Promise<SignedFiles> {
  const files = filesOf(row);
  const paths = FILE_KINDS.flatMap((k) => files[k].map((f) => f.path));
  for (const [key, r] of Object.entries(row.renders || {})) {
    if (!owner && isDraftKey(key)) continue;
    const p = (r as { path?: string })?.path;
    if (p) paths.push(p);
  }
  return { urls: await signMany(paths, DAY) };
}

function fileList(row: QuoteRow, s: SignedFiles) {
  const files = filesOf(row);
  const out = {} as Record<FileKind, Array<{ name: string; url: string; type: string; size: number }>>;
  for (const k of FILE_KINDS) {
    out[k] = files[k].filter((f) => s.urls[f.path]).map((f) => ({ name: f.name, url: s.urls[f.path], type: f.type, size: f.size }));
  }
  return out;
}

/**
 * Photos for a page. Customers never see draft photos. The owner sees the draft photo in
 * place of the sent one for the same room and view (same key, `draft: true`).
 */
function photoList(row: QuoteRow, s: SignedFiles, owner: boolean) {
  const renders = row.renders || {};
  return Object.entries(renders)
    .filter(([key]) => (owner ? !(!isDraftKey(key) && `draft:${key}` in renders) : !isDraftKey(key)))
    .map(([rawKey, v]) => {
      const r = (v || {}) as Record<string, unknown>;
      const path = String(r.path || "");
      if (!s.urls[path]) return null;
      const key = isDraftKey(rawKey) ? rawKey.slice(6) : rawKey;
      const base = { key, areaId: String(r.areaId || ""), view: String(r.view || ""), url: s.urls[path], createdAt: String(r.createdAt || "") };
      return owner ? { ...base, model: r.model, by: r.by, finish: r.finish, counter: r.counter, ...(isDraftKey(rawKey) ? { draft: true } : {}) } : base;
    })
    .filter(Boolean);
}

/** What a customer may see: no costs, no owner notes, no exact mids, no other people's data. */
function customerView(row: QuoteRow, s: SignedFiles) {
  const spec = structuredClone(row.spec || {}) as Record<string, unknown>;
  if (Array.isArray(spec.areas)) for (const a of spec.areas as Array<Record<string, unknown>>) delete a.notes;
  if (Array.isArray(spec.extras)) spec.extras = (spec.extras as Array<Record<string, unknown>>).map((e) => ({ id: e.id, label: e.label, price: e.price }));
  const shown = ["sent", "won", "lost"].includes(row.status);
  const f = row.final as Record<string, unknown> | null;
  return {
    id: row.id,
    status: row.status === "lost" ? "sent" : row.status,
    createdAt: row.created_at,
    firstName: safeFirstName(row.customer?.name),
    role: row.role,
    spec,
    customerPrice: publicPrice(row.customer_price),
    final: shown && f ? { price: f.price, credit: Number(f.credit) || 0, schedule: f.schedule, rows: f.rows, note: f.note || "", sentAt: f.sentAt } : null,
    files: fileList(row, s),
    photos: photoList(row, s, false),
    payment: paymentView(row),
    // delivery only, outside New York City: the page never promises a delivery price
    away: needsDeliveryCheck(row.spec as unknown as ProjectSpec, String(row.customer?.zip || "")),
  };
}

/**
 * The owner's review page. spec, pricing and customerPrice are the owner's working version:
 * the draft when there is one (hasDraft), else what the customer has. livePrice is what the
 * customer's page shows right now; submittedPrice what they saw when they sent it.
 */
async function reviewPayload(row: QuoteRow, withEmailStatus = false) {
  const s = await signAll(row, true);
  const draft = row.draft_spec ? (row.draft_spec as unknown as ProjectSpec) : null;
  const spec = (draft || row.spec) as unknown as ProjectSpec;
  const pricing = draft ? ((row.draft_pricing as unknown as CostReport | null) || costReport(draft)) : (row.pricing as unknown as CostReport | null);
  const emails: Record<string, Record<string, unknown>> = structuredClone(row.emails || {});
  if (withEmailStatus) {
    await Promise.all(
      Object.values(emails).map(async (e) => {
        if (typeof e.id === "string") Object.assign(e, await emailStatus(e.id));
      }),
    );
  }
  return {
    id: row.id,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    role: row.role,
    customer: row.customer,
    spec,
    read: row.read ?? null,
    pricing,
    customerPrice: draft ? pricing?.customer ?? null : row.customer_price,
    submittedPrice: row.submitted_price,
    hasDraft: Boolean(draft),
    livePrice: row.customer_price,
    // The customer's version while a draft exists (send it back with reprice to undo every edit).
    liveSpec: draft ? row.spec : null,
    final: row.final,
    files: fileList(row, s),
    photos: photoList(row, s, true),
    flags: spec && Array.isArray((spec as { areas?: unknown }).areas) ? quoteFlags(spec) : [],
    customerUrl: row.view_token ? customerPageUrl(row.id, row.view_token) : null,
    adminLinkExpiresAt: row.admin_token_expires_at,
    skippedFiles: ((row.files || {}) as { skipped?: string[] }).skipped || [],
    emails,
    payment: paymentView(row),
  };
}

// ---------------------------------------------------------------- owner actions

/** Same design? Key order and an empty extras list do not count as changes. */
function sameSpec(a: unknown, b: unknown): boolean {
  const norm = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(norm);
    if (v && typeof v === "object") {
      const o = v as Record<string, unknown>;
      const out: Record<string, unknown> = {};
      for (const k of Object.keys(o).sort()) {
        if (o[k] === undefined || o[k] === null) continue;
        if (k === "extras" && Array.isArray(o[k]) && !(o[k] as unknown[]).length) continue;
        out[k] = norm(o[k]);
      }
      return out;
    }
    return v;
  };
  return JSON.stringify(norm(a)) === JSON.stringify(norm(b));
}

/**
 * The owner's edits are saved as a draft and priced; the customer's page does not change
 * until send-final. Edits that take the design back to what the customer has drop the draft
 * (and any photos made from it).
 */
async function reprice(body: Record<string, unknown>) {
  const row = await loadQuote(body.id, body.adminToken, "admin");
  const spec = forZip(parseOr(ownerSpecSchema, body.spec, "Please check the sizes and try again.") as unknown as ProjectSpec, String(row.customer?.zip || ""));
  if (sameSpec(spec, row.spec)) {
    const updated = row.draft_spec ? await updateQuote(row.id, { draft_spec: null, draft_pricing: null }) : row;
    await dropDraftPhotos(row.id).catch((e) => console.error("plan-quote draft photos", redact(String((e as Error)?.message || e)).slice(0, 200)));
    return reviewPayload(updated);
  }
  const report = costReport(spec);
  const updated = await updateQuote(row.id, { draft_spec: spec, draft_pricing: report });
  return reviewPayload(updated);
}

/** Promote (send-final) or drop (draft undone) owner photos of unsent edits; old files are deleted. */
async function draftPhotos(id: string, promote: boolean): Promise<void> {
  const { data, error } = await db().rpc("plan_draft_photos", { p_id: id, p_promote: promote });
  if (error) throw new Error(`draft photos: ${error.message}`);
  const gone = ((data || []) as string[]).filter((p) => typeof p === "string" && p.startsWith(`${id}/photos/`));
  if (gone.length) await removeMany(gone);
}

const dropDraftPhotos = (id: string) => draftPhotos(id, false);

const sendFinalSchema = z.object({
  price: z.number().finite().min(1).max(10_000_000),
  schedule: z.enum(["homeowner", "contractor"]),
  note: z.string().trim().max(2000).optional(),
});

async function sendFinal(body: Record<string, unknown>) {
  const row = await loadQuote(body.id, body.adminToken, "admin");
  if (row.status === "draft") throw new HttpError(409, "This design was never sent, so there is no one to send a price to.");
  const d = parseOr(sendFinalSchema, { price: body.price, schedule: body.schedule, note: body.note }, "Please check the price and try again.");
  const price = Math.round(d.price);
  const note = d.note || "";

  // A double click within a few seconds does not send twice.
  const prev = row.final as Record<string, unknown> | null;
  if (prev && prev.price === price && (prev.note || "") === note && prev.schedule === d.schedule && Date.now() - Date.parse(String(prev.sentAt)) < 20_000) {
    return { ...(await reviewPayload(row)), emailed: true, duplicate: true };
  }

  const finalSpec = (row.draft_spec || row.spec || {}) as unknown as ProjectSpec;
  const how = handover(finalSpec);
  // a paid design fee comes off what the customer pays
  const credit = Math.min(price, designCredit((row.payment || {}) as Payment));
  const rows = paymentSchedule(d.schedule, price - credit, how);
  const sentAt = new Date().toISOString();
  const final = { price, credit, schedule: d.schedule, rows, note, sentAt };
  // The owner's draft becomes what the customer sees, priced again now; the link gets a fresh 400 days.
  const patch: Record<string, unknown> = { final, status: "sent", view_expires_at: new Date(Date.now() + VIEW_LINK_DAYS * DAY * 1000).toISOString() };
  const promoted = row.draft_spec ? costReport(row.draft_spec as unknown as ProjectSpec) : null;
  if (promoted) Object.assign(patch, { spec: row.draft_spec, pricing: promoted, customer_price: promoted.customer, draft_spec: null, draft_pricing: null });
  const updated = await updateQuote(row.id, patch);
  // A photo that cannot be promoted must not stop the price from going out.
  await draftPhotos(row.id, true).catch((e) => console.error("plan-quote draft photos", redact(String((e as Error)?.message || e)).slice(0, 200)));

  const customer = row.customer || {};
  const mail = finalEmail({
    firstName: safeFirstName(customer.name),
    price,
    rows,
    note,
    how,
    away: needsDeliveryCheck(finalSpec, String(customer.zip || "")),
    credit,
    pageUrl: customerPageUrl(row.id, String(row.view_token || "")),
  });
  const r = await sendEmail({ to: [String(customer.email)], ...mail });
  await putJson(row.id, "emails", `final-${sentAt}`, r.ok ? { sent: new Date().toISOString(), id: r.id, price } : { failed: new Date().toISOString(), error: r.error, price });

  const floor = Number(((updated.pricing || row.pricing) as { totals?: { floor?: number } } | null)?.totals?.floor || 0);
  const fresh = await loadQuote(body.id, body.adminToken, "admin").catch(() => updated);
  return { ...(await reviewPayload(fresh)), emailed: r.ok, belowFloor: floor > 0 && price < floor };
}

const statusSchema = z.object({ status: z.enum(["won", "lost", "new"]) });

async function setStatus(body: Record<string, unknown>) {
  const row = await loadQuote(body.id, body.adminToken, "admin");
  if (row.status === "draft") throw new HttpError(409, "This design was never sent.");
  const d = parseOr(statusSchema, { status: body.status }, "Please pick won, lost or new.");
  await updateQuote(row.id, { status: d.status });
  return { ok: true, id: row.id, status: d.status };
}

// ---------------------------------------------------------------- cleanup (optional cron)

/**
 * Data retention right now (see cleanup.ts). It also runs on its own at most once a day,
 * started in the background by create and finalize, so no cron job is needed. The caller
 * needs the key kept in plan_settings ("cleanup_key"), which the optional cron job reads.
 */
async function cleanup(body: Record<string, unknown>, req: Request) {
  const { data: setting, error: settingError } = await db().from("plan_settings").select("value").eq("key", "cleanup_key").maybeSingle();
  if (settingError) throw new Error(`cleanup key: ${settingError.message}`);
  const want = typeof setting?.value === "string" ? setting.value : "";
  const given = typeof body.key === "string" ? body.key.slice(0, 200) : "";
  const match = safeEqual(await sha256Hex(given), await sha256Hex(want));
  if (want.length < 32 || !match) throw new HttpError(403, "Not allowed.");
  if (await limit("cleanup", ipOf(req), CLEANUP_LIMITS)) throw new HttpError(429, "Cleanup ran a moment ago.", { code: "too-many-tries" });
  return await cleanupNow();
}
