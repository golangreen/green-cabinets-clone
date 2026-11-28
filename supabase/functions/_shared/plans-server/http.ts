import { limitKeyFor } from "./ipkey.ts";
// Price my plans (server only): HTTP helpers shared by plan-quote, plan-render and plan-read.
// Friendly JSON errors, never a stack trace, never a token, email or key in a log.

/** Browsers may call us only from our own site. */
export const ALLOWED_ORIGINS: readonly string[] = [
  "https://greencabinetsny.com",
  "https://www.greencabinetsny.com",
  "https://greencabinetsny.greencabinetsny.workers.dev",
];
const ALLOWED = new Set(ALLOWED_ORIGINS);
const LOCALHOST = /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/;

/** A local dev server (http://localhost:*) is let in only while the PLAN_DEV_ORIGINS secret is "1". */
export function devOriginsOn(): boolean {
  try {
    return Deno.env.get("PLAN_DEV_ORIGINS") === "1";
  } catch {
    return false;
  }
}

export function originAllowed(origin: string | null | undefined): boolean {
  if (!origin) return false;
  return ALLOWED.has(origin) || (LOCALHOST.test(origin) && devOriginsOn());
}

const BASE_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
};

/** Request headers browsers may send us (supabase-js adds the x-supabase-client-* ones; x-plan-eval is our eval runs). */
export const ALLOWED_REQUEST_HEADERS = [
  "authorization",
  "x-client-info",
  "apikey",
  "content-type",
  "x-plan-eval",
  "x-supabase-client-platform",
  "x-supabase-client-platform-version",
  "x-supabase-client-runtime",
  "x-supabase-client-runtime-version",
].join(", ");

/**
 * CORS headers for this request: the caller's origin is echoed only when it is one of ours,
 * so a page on any other site cannot read our answers. Requests without an Origin (curl,
 * cron, our eval script) get no Allow-Origin and do not need one.
 */
export function corsHeadersFor(req: Request, methods = "GET, POST, OPTIONS"): Record<string, string> {
  const origin = req.headers.get("origin");
  const h: Record<string, string> = {
    "Access-Control-Allow-Headers": ALLOWED_REQUEST_HEADERS,
    "Access-Control-Allow-Methods": methods,
    "Access-Control-Max-Age": "600",
    Vary: "Origin",
  };
  if (originAllowed(origin)) h["Access-Control-Allow-Origin"] = origin!;
  return h;
}

/**
 * For handlers that build their own responses (plan-read streams): a 403 for a browser on
 * another site (a request carrying a foreign Origin), a 204 for a preflight, else null to go on.
 * Add corsHeadersFor(req) to every response, including these.
 */
export function corsGate(req: Request, methods = "GET, POST, OPTIONS"): Response | null {
  const origin = req.headers.get("origin");
  const cors = corsHeadersFor(req, methods);
  if (origin && !originAllowed(origin)) {
    return new Response(JSON.stringify({ error: "Not allowed.", status: 403, code: "invalid" }), {
      status: 403,
      headers: { ...BASE_HEADERS, ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  }
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...BASE_HEADERS, ...cors } });
  return null;
}

/**
 * Wrap a handler: answers preflights, refuses browsers on other sites (a request
 * that carries a foreign Origin header), and adds CORS headers to every answer.
 * Requests without an Origin (curl, cron) pass through.
 */
export function serve(where: string, handler: (req: Request) => Promise<Response>): (req: Request) => Promise<Response> {
  return async (req: Request) => {
    const origin = req.headers.get("origin");
    let res: Response;
    if (origin && !originAllowed(origin)) {
      res = json({ error: "Not allowed." }, 403);
    } else if (req.method === "OPTIONS") {
      res = new Response(null, { status: 204, headers: { ...BASE_HEADERS } });
    } else {
      try {
        res = await handler(req);
      } catch (e) {
        res = errorResponse(e, where);
      }
    }
    for (const [k, v] of Object.entries(corsHeadersFor(req))) res.headers.set(k, v);
    return res;
  };
}

/** An error whose message is safe to show the customer. `extra` may carry a `code` the screens can switch on. */
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public extra?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...BASE_HEADERS, "Content-Type": "application/json", "Cache-Control": "no-store", ...headers },
  });
}

export function errorResponse(e: unknown, where: string): Response {
  if (e instanceof HttpError) return json({ error: e.message, ...(e.extra || {}) }, e.status);
  // Log only the error class and message (never request bodies).
  const msg = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
  console.error(where, redact(msg).slice(0, 500));
  return json({ error: "Something went wrong on our side. Please try again in a minute." }, 500);
}

/** Strip anything that looks like a token, key or email before logging. */
export function redact(s: string): string {
  return s
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[email]")
    .replace(/[A-Za-z0-9_-]{32,}/g, "[secret]")
    .replace(/(token|key|apikey|authorization)=([^&\s]+)/gi, "$1=[secret]");
}

/**
 * The caller's IP for rate limits. Cloudflare sets cf-connecting-ip and refuses
 * requests that try to send their own (error 1000), so it cannot be forged.
 * Without it we take the LAST x-forwarded-for hop (added by the proxy nearest to
 * us), never the first (which the caller can write). On Supabase that last hop is
 * a shared proxy, so a request without cf-connecting-ip lands in one shared
 * bucket: it fails closed.
 */
export function ipOf(req: Request): string {
  const cf = req.headers.get("cf-connecting-ip")?.trim();
  if (cf) return limitKeyFor(cf);
  const hops = (req.headers.get("x-forwarded-for") || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return limitKeyFor(hops[hops.length - 1] || "unknown");
}


/** Read a JSON body with a hard size cap. */
export async function readJson(req: Request, maxBytes: number): Promise<Record<string, unknown>> {
  const len = Number(req.headers.get("content-length") || "0");
  if (len > maxBytes) throw new HttpError(413, "That is too much data in one go. Please try again with fewer pages.");
  const text = await req.text();
  if (text.length > maxBytes) throw new HttpError(413, "That is too much data in one go. Please try again with fewer pages.");
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new HttpError(400, "We could not read that request. Please try again.");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new HttpError(400, "We could not read that request. Please try again.");
  }
  return body as Record<string, unknown>;
}
