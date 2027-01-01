// Price my plans: typed browser client for the plan-quote and plan-render functions.
//
// Only sell prices and the customer's own data come back to customers. The
// owner's review calls (adminToken) return the private cost report; they are
// used only on the secret review page.
//
// Runtime imports stay type-only from @plans so nothing server-side ships.

import type { CostReport, CustomerPrice, HardwareStyle, PlanRead, ProjectSpec } from "@plans/types.ts";
import type { SellTable } from "@plans/sell.ts";

// ---------------------------------------------------------------- types

export type Role = "homeowner" | "designer" | "contractor";
export type FileKind = "plan" | "marked" | "render3d" | "drawing";
export type QuoteStatus = "draft" | "new" | "sent" | "won" | "lost";
export type PhotoView = "angle" | "front";
export type ImageModel = "gemini-3-pro-image" | "gemini-3.1-flash-image" | "gemini-nano-banana-2.1";

export interface CustomerDetails {
  name: string;
  email: string;
  phone?: string;
  address?: string;
  zip?: string;
  timing?: string;
  notes?: string;
}

/**
 * A file the customer will upload. Types: pdf, png, jpeg, webp (no SVG).
 * At most 40 files, 25 MB each, 120 MB together: files past 120 MB (in the order
 * sent) are skipped and listed in CreateResult.skipped. Put the most useful first.
 */
export interface UploadRequest {
  name: string;
  type: "application/pdf" | "image/png" | "image/jpeg" | "image/webp";
  size: number;
  kind: FileKind;
}

export interface UploadTarget {
  /** The name sent in create. */
  name: string;
  kind: FileKind;
  /** Storage path, `<id>/<kind>/<safe name>`. */
  path: string;
  /**
   * PUT the file body here. Works once per file, only within 60 minutes of create,
   * only until finalize, and only for a body no bigger than the size sent in create.
   */
  signedUrl: string;
  token: string;
}

export interface CreateInput {
  spec: ProjectSpec;
  read?: PlanRead | null;
  customer: CustomerDetails;
  role: Role;
  /** Honeypot (must be empty) and time on the page in ms (at least 3000). */
  guard: { hp: string; elapsedMs: number };
  files: UploadRequest[];
}

export interface CreateResult {
  id: string;
  viewToken: string;
  /**
   * The server's price for the design (from the same sell table as the browser).
   * `mid` is rounded to whole hundreds. When `handPriced` is set, show no numbers.
   */
  customerPrice: CustomerPrice;
  /** One per accepted file, in the order sent (a prefix of `files`). */
  uploads: UploadTarget[];
  /** Names of files not accepted because the design went over 120 MB. */
  skipped?: string[];
}

/** A second design with payments switched on: it waits until it is paid for. */
export interface PaymentNeeded {
  ok: false;
  id: string;
  status: "draft";
  payment: { needed: true; design: number; monthly: number };
}

export interface FinalizeResult {
  ok: true;
  id: string;
  status: QuoteStatus;
  /** True once each email has gone out. Call finalize again later if one is false. */
  emailed: { receipt: boolean; owner: boolean };
  /**
   * The receipt was held back. Do not retry for it. The design is saved and we have it either way.
   * receiptReason: "recipient-limit" (this address already got 3 receipts today) or
   * "daily-cap" (a very busy day for everyone: we write to the customer ourselves).
   */
  receiptLimited?: boolean;
  receiptReason?: "recipient-limit" | "daily-cap";
}

export interface FileLink {
  name: string;
  /** Signed URL, valid for 1 day. Plan originals (kind "plan") download as a file instead of opening. */
  url: string;
  type: string;
  size: number;
}

export type FileLinks = Record<FileKind, FileLink[]>;

export interface PaymentRow {
  label: string;
  /** Whole percent, e.g. 50. */
  pct: number;
  amount: number;
  when: string;
}

export interface FinalPrice {
  price: number;
  /** A paid design fee that comes off the price, $ (the rows add up to price - credit). */
  credit?: number;
  schedule: "homeowner" | "contractor";
  rows: PaymentRow[];
  note: string;
  sentAt: string;
}

export interface Photo {
  key: string;
  areaId: string;
  view: PhotoView;
  /** Signed URL, valid for 1 day. */
  url: string;
  createdAt: string;
}

/** What the customer page gets. Never costs. */
export interface QuoteView {
  id: string;
  status: Exclude<QuoteStatus, "lost">;
  createdAt: string;
  firstName: string;
  role: Role;
  spec: ProjectSpec;
  /** Ranges as shown; `mid` rounded to whole hundreds. When `handPriced` is set, show no numbers. */
  customerPrice: CustomerPrice;
  /** Present once the final price was sent. */
  final: FinalPrice | null;
  files: FileLinks;
  photos: Photo[];
  /** Paying for a second design (see @plans/paywall.ts). */
  payment?: PaymentView;
  /** Delivery only, outside New York City: the delivery price is told after we look at the distance. */
  away?: boolean;
}

/** What a page may show about paying for a design. */
export interface PaymentView {
  /** The design waits for payment before it comes to us. */
  waiting: boolean;
  /** How it was paid for, when it was. */
  paid: "design" | "monthly" | null;
  /** $ that comes off the cabinet order. */
  credit: number;
  /** The customer has the monthly plan. */
  monthly: boolean;
}

export interface OwnerPhoto extends Photo {
  /** Made from the owner's unsent edits: the customer sees it only after the final price goes out. */
  draft?: boolean;
  model?: string;
  by?: "owner" | "customer";
  finish?: string;
  counter?: string;
}

export interface QuoteFlag {
  areaId: string;
  area: string;
  kind: "check" | "confidence" | "nkba" | "default-size";
  text: string;
}

export interface EmailLog {
  sent?: string;
  failed?: string;
  claimed?: string;
  /** Not sent on purpose (reason "recipient-limit": 3 receipts to this address today). */
  skipped?: string;
  reason?: string;
  id?: string;
  error?: string;
  price?: number;
  /** Only with review({ emailStatus: true }) when Resend reports it. */
  lastEvent?: string;
  unknown?: string;
}

export interface OwnerCostReport extends CostReport {
  extras?: Array<{ id: string; label: string; price: number; cost: number }>;
  minimumAdded?: number;
  heldAdded?: number;
  tableVersion?: string;
}

/**
 * The owner's review page payload (secret link only).
 *
 * Owner edits are a draft: spec, pricing and customerPrice here are the owner's working
 * version (the draft when hasDraft, else what the customer has). The customer's page keeps
 * showing what they sent (livePrice) until sendFinal, which makes the draft theirs.
 */
export interface QuoteReview {
  id: string;
  status: QuoteStatus;
  createdAt: string;
  /** Paying for a second design (see @plans/paywall.ts). */
  payment?: PaymentView;
  updatedAt: string;
  role: Role;
  customer: CustomerDetails;
  /** The owner's working version (the draft when hasDraft). */
  spec: ProjectSpec;
  read: PlanRead | null;
  /** Costs of the working version. */
  pricing: OwnerCostReport;
  /** The range of the working version (follows the owner's edits). */
  customerPrice: CustomerPrice;
  /** The range the customer saw when they sent it. */
  submittedPrice: CustomerPrice | null;
  /** True while the owner has edits the customer has not been sent yet. */
  hasDraft?: boolean;
  /** What the customer's page shows right now (unchanged by drafts until sendFinal). */
  livePrice?: CustomerPrice | null;
  /** The customer's design while hasDraft (else null). repriceQuote with it drops the draft. */
  liveSpec?: ProjectSpec | null;
  final: FinalPrice | null;
  files: FileLinks;
  photos: OwnerPhoto[];
  flags: QuoteFlag[];
  /** The customer's own page link (token in the #k= fragment). */
  customerUrl: string | null;
  /** When this review link stops working (90 days after the owner email). */
  adminLinkExpiresAt?: string | null;
  /** Files the customer sent that were not kept (over 120 MB for one design). */
  skippedFiles?: string[];
  emails: Record<string, EmailLog>;
}

export interface SendFinalInput {
  price: number;
  schedule: "homeowner" | "contractor";
  note?: string;
}

export interface SendFinalResult extends QuoteReview {
  emailed: boolean;
  belowFloor?: boolean;
  /** A repeat click within a few seconds: nothing was sent again. */
  duplicate?: boolean;
}

export interface RenderInput {
  id: string;
  viewToken?: string;
  adminToken?: string;
  areaId: string;
  view: PhotoView;
  /** Supplier photo URL of the finish (or our /swatch?u= link). */
  finishImage?: string;
  /** Supplier photo URL of the countertop (or our /swatch?u= link). */
  counterImage?: string;
  hardware?: HardwareStyle;
  /** Owner only. */
  model?: ImageModel;
}

export interface RenderResult {
  ok: true;
  /** Owner only: made from unsent edits, shown to the customer after the final price goes out. */
  draft?: boolean;
  key: string;
  areaId: string;
  view: PhotoView;
  url: string;
  createdAt: string;
  model?: string;
}

/**
 * Machine codes some errors carry (the message is always safe to show as is):
 * - "too-many-tries": a per-connection limit (6 designs an hour or 10 a day, 12 photos a day).
 * - "busy-today": a daily cap for everyone together (60 photos). Designs are never refused
 *   for the daily cap: past it the design is saved and only the receipt waits (receiptReason "daily-cap").
 * - "render-room-limit": 3 photo tries for this room and view are used up (failures count).
 * - "render-design-limit": 12 photo tries for this design are used up.
 * - "test-mode": photos are off for test designs (@resend.dev).
 * - "upload-refused": an upload link was refused (expired, used, or too big). Start a new send.
 * - "no-plans": finalize of a design with no rooms found no plan file stored. Send the plans again.
 * - "expired": a link too old to use (customer pages 400 days, review pages 90 days). Status 410.
 */
export type PlanErrorCode = "too-many-tries" | "busy-today" | "render-room-limit" | "render-design-limit" | "test-mode" | "upload-refused" | "no-plans" | "expired";

/** An error whose message can be shown to the customer as is. */
export class PlanApiError extends Error {
  status: number;
  code?: PlanErrorCode | string;
  fields?: string[];
  missing?: string[];
  constructor(message: string, status = 0, extra: { code?: string; fields?: string[]; missing?: string[] } = {}) {
    super(message);
    this.name = "PlanApiError";
    this.status = status;
    this.code = extra.code;
    this.fields = extra.fields;
    this.missing = extra.missing;
  }
}

// ---------------------------------------------------------------- config

export interface PlanApiConfig {
  /** Supabase project URL. Default VITE_SUPABASE_URL. */
  url?: string;
  /** Publishable key. Default VITE_SUPABASE_PUBLISHABLE_KEY. */
  key?: string;
  fetch?: typeof fetch;
  /** Wait between retries in ms (tests set 0). */
  retryDelayMs?: number;
}

let config: PlanApiConfig = {};
let tableCache: Promise<SellTable> | null = null;

/** Override the URL, key or fetch (tests). Clears the cached sell table. */
export function configurePlanApi(next: PlanApiConfig): void {
  config = { ...next };
  tableCache = null;
}

function env(name: string): string | undefined {
  try {
    return (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.[name];
  } catch {
    return undefined;
  }
}

function doFetch(): typeof fetch {
  return config.fetch || ((...args: Parameters<typeof fetch>) => fetch(...args));
}

function fnUrl(name: string): string {
  const base = (config.url ?? env("VITE_SUPABASE_URL") ?? "").replace(/\/+$/, "");
  return `${base}/functions/v1/${name}`;
}

function headers(): Record<string, string> {
  const key = config.key ?? env("VITE_SUPABASE_PUBLISHABLE_KEY") ?? "";
  const h: Record<string, string> = { "Content-Type": "application/json" };
  if (key) {
    h.apikey = key;
    h.Authorization = `Bearer ${key}`;
  }
  return h;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function friendly(status: number): string {
  if (status === 429) return "That is a lot of tries in a short time. Please wait a little and try again.";
  if (status === 404) return "We could not find that design. Please check the link.";
  if (status === 413) return "That is too much in one go. Please send fewer pages.";
  return "We could not reach Green Cabinets right now. Please try again in a minute.";
}

async function call<T>(fn: "plan-quote" | "plan-render", body: Record<string, unknown>, timeoutMs = 30_000): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res: Response;
  try {
    res = await doFetch()(fnUrl(fn), { method: "POST", headers: headers(), body: JSON.stringify(body), signal: ctrl.signal });
  } catch {
    throw new PlanApiError("We could not reach Green Cabinets. Please check your connection and try again.", 0);
  } finally {
    clearTimeout(timer);
  }
  let data: Record<string, unknown> = {};
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    data = {};
  }
  if (!res.ok) {
    const msg = typeof data.error === "string" && data.error ? data.error : friendly(res.status);
    throw new PlanApiError(msg, res.status, {
      code: typeof data.code === "string" ? data.code : undefined,
      fields: Array.isArray(data.fields) ? (data.fields as string[]) : undefined,
      missing: Array.isArray(data.missing) ? (data.missing as string[]) : undefined,
    });
  }
  return data as T;
}

// ---------------------------------------------------------------- plan-quote

/** Unit sell prices for the browser's live price. Cached for the page's life. */
export function getSellTable(): Promise<SellTable> {
  if (!tableCache) {
    tableCache = call<SellTable>("plan-quote", { action: "table" }).catch((e) => {
      tableCache = null;
      throw e;
    });
  }
  return tableCache;
}

export function createQuote(input: CreateInput): Promise<CreateResult> {
  return call<CreateResult>("plan-quote", { action: "create", ...input });
}

/** After the uploads: marks the design sent and emails the customer and us (once). */
export function finalizeQuote(id: string, viewToken: string, opts: { skipMissing?: boolean } = {}): Promise<FinalizeResult | PaymentNeeded> {
  return call<FinalizeResult | PaymentNeeded>("plan-quote", { action: "finalize", id, viewToken, ...(opts.skipMissing ? { skipMissing: true } : {}) });
}

/** Stripe Checkout for a design that waits for payment: one design, or the monthly plan. */
export function checkoutQuote(id: string, viewToken: string, plan: "design" | "monthly"): Promise<{ url: string }> {
  return call<{ url: string }>("plan-quote", { action: "checkout", id, viewToken, plan });
}

/** Stripe's page to update the card or cancel the monthly plan. */
export function billingPortal(id: string, viewToken: string): Promise<{ url: string }> {
  return call<{ url: string }>("plan-quote", { action: "billing", id, viewToken });
}

export function getQuote(id: string, viewToken: string): Promise<QuoteView> {
  return call<QuoteView>("plan-quote", { action: "get", id, viewToken });
}

export function reviewQuote(id: string, adminToken: string, opts: { emailStatus?: boolean } = {}): Promise<QuoteReview> {
  return call<QuoteReview>("plan-quote", { action: "review", id, adminToken, ...(opts.emailStatus ? { emailStatus: true } : {}) });
}

/**
 * Owner: save edited areas, sizes, materials or extras as a draft and get fresh prices.
 * The customer's page does not change until sendFinal. Sending the customer's own design
 * back (all edits undone) drops the draft.
 */
export function repriceQuote(id: string, adminToken: string, spec: ProjectSpec): Promise<QuoteReview> {
  return call<QuoteReview>("plan-quote", { action: "reprice", id, adminToken, spec });
}

/** Owner: send the final price to the customer. Makes the owner's draft (if any) the customer's design. */
export function sendFinal(id: string, adminToken: string, input: SendFinalInput): Promise<SendFinalResult> {
  return call<SendFinalResult>("plan-quote", { action: "send-final", id, adminToken, ...input });
}

export function setQuoteStatus(id: string, adminToken: string, status: "won" | "lost" | "new"): Promise<{ ok: true; id: string; status: QuoteStatus }> {
  return call("plan-quote", { action: "status", id, adminToken, status });
}

// ---------------------------------------------------------------- plan-render

/** The file name a 3D capture must have so plan-render finds it. Upload it with kind "render3d". */
export function render3dName(areaId: string, view: PhotoView): string {
  return `${areaId}-${view}.png`;
}

/** Make the AI photo of one area (after finalize). Can take up to a couple of minutes. */
export function renderPhoto(input: RenderInput): Promise<RenderResult> {
  return call<RenderResult>("plan-render", { ...input }, 170_000);
}

// ---------------------------------------------------------------- uploads

export interface UploadOptions {
  /** Tries in all (default 3). */
  attempts?: number;
  signal?: AbortSignal;
}

/**
 * PUT a file to a signed upload URL, retrying network errors, 408, 429 and 5xx.
 * Links take one upload each (no overwrite), so "already there" counts as done.
 * The database refuses a file that was not planned, is bigger than planned, goes
 * over 120 MB for the design, or comes after finalize or 60 minutes after create:
 * that is final (code "upload-refused"), never retried. Start a new send then.
 */
export async function uploadFile(signedUrl: string, blob: Blob, contentType?: string, opts: UploadOptions = {}): Promise<void> {
  const attempts = Math.max(1, opts.attempts ?? 3);
  const delay = config.retryDelayMs ?? 800;
  let lastStatus = 0;
  for (let i = 0; i < attempts; i++) {
    if (opts.signal?.aborted) throw new PlanApiError("The upload was stopped.", 0);
    try {
      const res = await doFetch()(signedUrl, {
        method: "PUT",
        headers: { "Content-Type": contentType || blob.type || "application/octet-stream" },
        body: blob,
        signal: opts.signal,
      });
      if (res.ok || res.status === 409) return;
      lastStatus = res.status;
      const text = res.status === 400 || res.status >= 500 ? await res.text().catch(() => "") : "";
      // Storage says the file is already there (a retry after a lost answer): done.
      if (res.status === 400 && /duplicate|already exists/i.test(text)) return;
      if (/P0001/.test(text)) {
        throw new PlanApiError("This file could not be added to your design. Please send your design again.", res.status, { code: "upload-refused" });
      }
      const retryable = res.status === 408 || res.status === 429 || res.status >= 500;
      if (!retryable) {
        throw new PlanApiError(
          res.status === 413 ? "This file is too big. Each file can be up to 25 MB." : "We could not upload this file. Please check it is a PDF or a picture.",
          res.status,
        );
      }
    } catch (e) {
      if (e instanceof PlanApiError) throw e;
      if (opts.signal?.aborted) throw new PlanApiError("The upload was stopped.", 0);
      lastStatus = 0;
    }
    if (i < attempts - 1) await sleep(delay * (i + 1));
  }
  throw new PlanApiError("We could not upload your files. Please check your connection and try again.", lastStatus);
}

/**
 * Upload every target whose file you have, a few at a time.
 * Returns the names that failed (finalize reports them as missing too).
 */
export async function uploadAll(
  targets: UploadTarget[],
  fileFor: (t: UploadTarget) => { blob: Blob; type?: string } | undefined,
  opts: UploadOptions & { concurrency?: number; onProgress?: (done: number, total: number) => void } = {},
): Promise<string[]> {
  const failed: string[] = [];
  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next < targets.length) {
      const t = targets[next++];
      const f = fileFor(t);
      try {
        if (!f) throw new Error("missing");
        await uploadFile(t.signedUrl, f.blob, f.type, opts);
      } catch {
        failed.push(t.name);
      }
      done++;
      opts.onProgress?.(done, targets.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(opts.concurrency ?? 3, targets.length) }, worker));
  return failed;
}
