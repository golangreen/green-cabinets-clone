// The vanity designer's "Send my design" form.
// With the `customer` field: one email to the office with everything, and a short friendly copy to
// the customer. Without it: the single email from before. Public (the page has no key), and it can
// write to any address, so: our own site only, a honeypot, size limits, real pictures only, and
// limits for each connection and each address, counted in the database (plan_hit) for all servers.
import { limit, type Limit } from "../_shared/plans-server/db.ts";
import { HttpError, ipOf, json, redact, serve } from "../_shared/plans-server/http.ts";
import { sha256Hex } from "../_shared/plans-server/tokens.ts";
import { checkRateLimit } from "../_shared/rateLimit.ts";
import { sendResendEmail } from "../_shared/resendGateway.ts";
import {
  type Attachment,
  base64,
  cidOf,
  customerMail,
  FILES,
  FROM,
  isEmpty,
  looksLikeRobot,
  MAX_BODY,
  MAX_IMAGE,
  ORDERS,
  readForm,
  shopInbox,
  shopMail,
  singleMail,
  takeFile,
  whyNoCopy,
} from "./mail.ts";

const HOUR = 3600;
const DAY = 24 * HOUR;
const SEND_LIMITS: Limit[] = [
  { scope: "ip", max: 6, seconds: HOUR, name: "ip-hour" },
  { scope: "ip", max: 12, seconds: DAY, name: "ip-day" },
  { scope: "global", max: 300, seconds: DAY },
];
/** Emails to an address somebody typed: a few a day for one address, and a ceiling for everyone. */
const COPY_LIMITS: Limit[] = [
  { scope: "detail", max: 3, seconds: DAY },
  { scope: "global", max: 150, seconds: DAY },
];

const TOO_MANY = "We got several designs from this internet connection already. Please try again a little later, or write to us at orders@greencabinetsny.com.";
const TOO_BIG = "Your pictures are too big to send. Please try again.";
const NOT_SENT = "We could not send your design. Please try again in a minute, or write to us at orders@greencabinetsny.com.";

Deno.serve(serve("send-quote-form", async (req) => {
  if (req.method !== "POST") throw new HttpError(405, "Not allowed.");
  if (!Deno.env.get("RESEND_API_KEY")) {
    console.error("send-quote-form: RESEND_API_KEY is missing");
    throw new HttpError(500, NOT_SENT);
  }
  if (Number(req.headers.get("content-length") || "0") > MAX_BODY) throw new HttpError(413, TOO_BIG);

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw new HttpError(400, "We could not read your form. Please try again.");
  }
  const f = readForm((k) => {
    const v = form.get(k);
    return typeof v === "string" ? v : "";
  });
  if (looksLikeRobot(f)) throw new HttpError(400, "Please take a moment to check your details, then send again.");

  const files: Attachment[] = [];
  const pictures: string[] = [];
  const left: string[] = [];
  let bytes = 0;
  for (const rule of FILES) {
    const v = form.get(rule.field);
    if (!v || typeof v === "string" || v.size === 0) continue;
    bytes += v.size;
    if (bytes > MAX_BODY) throw new HttpError(413, TOO_BIG);
    const got = takeFile(rule, new Uint8Array(await v.slice(0, MAX_IMAGE + 1).arrayBuffer()));
    if ("left" in got) {
      left.push(got.left);
      continue;
    }
    files.push(got.file);
    if (rule.kind === "picture") pictures.push(rule.field);
  }
  if (isEmpty(f, files.length)) throw new HttpError(400, "Please add your name, email and design, then send again.");

  const counted = await admit(ipOf(req));
  const office = { from: FROM, to: [shopInbox(f.email)], ...(f.email ? { reply_to: f.email } : {}) };

  // the single email from before, with the sender in copy
  if (!f.wantsCopy) {
    const cc = counted && f.email && (await mayWriteTo(f.email)) ? { cc: [f.email] } : {};
    if (!(await send({ ...office, ...cc, ...singleMail(f, pictures, left), ...attach(files) }))) throw new HttpError(502, NOT_SENT);
    return json({ ok: true });
  }

  let why: string = whyNoCopy(f);
  if (!why && !(counted && (await mayWriteTo(f.email)))) why = "limit";
  const design = f.design ? [{ filename: "design.json", content: base64(new TextEncoder().encode(f.design)) }] : [];
  if (!(await send({ ...office, ...shopMail(f, pictures, left, !why), ...attach([...files, ...design]) }))) throw new HttpError(502, NOT_SENT);

  // the office has it: whatever happens to the copy, the design is not lost
  let customerCopy = false;
  if (!why) {
    try {
      const picture = files.filter((a) => a.content_id === cidOf("design_image"));
      customerCopy = await send({ from: FROM, to: [f.email], reply_to: ORDERS, ...customerMail(f, pictures), ...attach(picture) });
    } catch (e) {
      console.error("send-quote-form copy", redact(String((e as Error)?.message || e)).slice(0, 200));
    }
    if (!customerCopy) why = "send failed";
  }
  if (why) console.warn("send-quote-form: no customer copy,", why);
  return json({ ok: true, customerCopy });
}));

const attach = (attachments: Attachment[]) => (attachments.length ? { attachments } : {});

/** Count this send. Throws when there were too many. false: the database is away, so only this server counted it. */
async function admit(ip: string): Promise<boolean> {
  let over: string | null;
  try {
    over = await limit("quote-form", ip, SEND_LIMITS);
  } catch (e) {
    console.error("send-quote-form limit", redact(String((e as Error)?.message || e)).slice(0, 200));
    try {
      checkRateLimit(`quote-form:${ip}`, { maxRequests: 5, windowMs: HOUR * 1000 });
    } catch {
      throw new HttpError(429, TOO_MANY, { code: "too-many-tries" });
    }
    return false;
  }
  if (over === "global") throw new HttpError(429, "We are getting a very large number of designs today. Please write to us at orders@greencabinetsny.com.", { code: "too-many-tries" });
  if (over) throw new HttpError(429, TOO_MANY, { code: "too-many-tries" });
  return true;
}

/** May one more email go to this address today? When we cannot count, no. */
async function mayWriteTo(email: string): Promise<boolean> {
  try {
    return (await limit("quote-form-copy", "server", COPY_LIMITS, null, await sha256Hex(`quote-form:${email.toLowerCase()}`))) === null;
  } catch {
    return false;
  }
}

/** One email. Tries again only when Resend says it is busy, so nobody gets it twice. */
async function send(payload: Record<string, unknown>): Promise<boolean> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await sendResendEmail(payload);
      if (res.ok) {
        await res.body?.cancel();
        return true;
      }
      console.error("send-quote-form resend", res.status, redact(await res.text()).slice(0, 300));
      if (res.status < 500 && res.status !== 429) return false;
    } catch (e) {
      console.error("send-quote-form resend", redact(String((e as Error)?.message || e)).slice(0, 200));
      return false;
    }
    await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
  }
  return false;
}
