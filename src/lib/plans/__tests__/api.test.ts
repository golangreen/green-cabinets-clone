import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  configurePlanApi,
  createQuote,
  finalizeQuote,
  getQuote,
  getSellTable,
  PlanApiError,
  render3dName,
  renderPhoto,
  repriceQuote,
  reviewQuote,
  sendFinal,
  setQuoteStatus,
  uploadAll,
  uploadFile,
} from "../api";
import type { ProjectSpec } from "@plans/types.ts";

const URL_BASE = "https://example.supabase.co";
const KEY = "pk_test";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

const spec: ProjectSpec = {
  version: 1,
  materials: { door: "slab", finish: "tafisa-sheer-beauty", counter: "none", hardware: "push" },
  areas: [{ id: "v1", kind: "vanity", name: "Vanity", vanity: { width: 36, depth: 21, sinks: 1, mount: "floating" } }],
};

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn();
  configurePlanApi({ url: URL_BASE + "/", key: KEY, fetch: fetchMock as unknown as typeof fetch, retryDelayMs: 0 });
});

afterEach(() => vi.restoreAllMocks());

function lastBody(i = fetchMock.mock.calls.length - 1) {
  return JSON.parse(String((fetchMock.mock.calls[i][1] as RequestInit).body));
}

describe("plan api: plan-quote", () => {
  it("posts to the function with the publishable key", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ id: "q1", viewToken: "t", customerPrice: { areas: [], total: { low: 1, high: 2, mid: 1.5 } }, uploads: [] }));
    const r = await createQuote({
      spec,
      customer: { name: "A", email: "a@example.com" },
      role: "homeowner",
      guard: { hp: "", elapsedMs: 5000 },
      files: [],
    });
    expect(r.id).toBe("q1");
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${URL_BASE}/functions/v1/plan-quote`);
    expect(init.method).toBe("POST");
    const h = init.headers as Record<string, string>;
    expect(h.apikey).toBe(KEY);
    expect(h.Authorization).toBe(`Bearer ${KEY}`);
    expect(lastBody()).toMatchObject({ action: "create", role: "homeowner", guard: { hp: "", elapsedMs: 5000 } });
  });

  it("caches the sell table and retries after a failure", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: "down" }, 500));
    await expect(getSellTable()).rejects.toBeInstanceOf(PlanApiError);
    const table = { version: "v1", units: { "base-lf|tfl|slab": 225 }, rangeLow: 0.93, rangeHigh: 1.12, minimum: 2500 };
    fetchMock.mockResolvedValueOnce(jsonResponse(table));
    expect(await getSellTable()).toEqual(table);
    expect(await getSellTable()).toEqual(table);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(lastBody()).toEqual({ action: "table" });
  });

  it("sends every action with the right fields", async () => {
    fetchMock.mockImplementation(async () => jsonResponse({ ok: true }));
    await finalizeQuote("q1", "view");
    expect(lastBody()).toEqual({ action: "finalize", id: "q1", viewToken: "view" });
    await finalizeQuote("q1", "view", { skipMissing: true });
    expect(lastBody()).toEqual({ action: "finalize", id: "q1", viewToken: "view", skipMissing: true });
    await getQuote("q1", "view");
    expect(lastBody()).toEqual({ action: "get", id: "q1", viewToken: "view" });
    await reviewQuote("q1", "admin", { emailStatus: true });
    expect(lastBody()).toEqual({ action: "review", id: "q1", adminToken: "admin", emailStatus: true });
    await repriceQuote("q1", "admin", spec);
    expect(lastBody()).toEqual({ action: "reprice", id: "q1", adminToken: "admin", spec });
    await sendFinal("q1", "admin", { price: 12000, schedule: "contractor", note: "Hi" });
    expect(lastBody()).toEqual({ action: "send-final", id: "q1", adminToken: "admin", price: 12000, schedule: "contractor", note: "Hi" });
    await setQuoteStatus("q1", "admin", "won");
    expect(lastBody()).toEqual({ action: "status", id: "q1", adminToken: "admin", status: "won" });
  });

  it("turns server errors into friendly PlanApiErrors with fields and missing files", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: "Some files did not finish uploading. Please try again.", missing: ["a.pdf"] }, 409));
    const e = await finalizeQuote("q1", "v").catch((x) => x);
    expect(e).toBeInstanceOf(PlanApiError);
    expect(e.status).toBe(409);
    expect(e.message).toMatch(/did not finish uploading/);
    expect(e.missing).toEqual(["a.pdf"]);

    fetchMock.mockResolvedValueOnce(new Response("bad gateway", { status: 502 }));
    const e2 = await getQuote("q1", "v").catch((x) => x);
    expect(e2.status).toBe(502);
    expect(e2.message).toMatch(/try again/);

    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const e3 = await getQuote("q1", "v").catch((x) => x);
    expect(e3.status).toBe(0);
    expect(e3.message).toMatch(/connection/);
  });

  it("passes the error code through so screens can tell a daily cap from a per-person limit", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: "We are getting a lot of designs today.", code: "busy-today" }, 429));
    const e = await createQuote({ spec, customer: { name: "A", email: "a@example.com" }, role: "homeowner", guard: { hp: "", elapsedMs: 5000 }, files: [] }).catch((x) => x);
    expect(e).toBeInstanceOf(PlanApiError);
    expect(e.status).toBe(429);
    expect(e.code).toBe("busy-today");
    expect(e.message).toMatch(/a lot of designs today/);

    fetchMock.mockResolvedValueOnce(jsonResponse({ error: "We already made 3 tries at this photo.", code: "render-room-limit" }, 429));
    const e2 = await renderPhoto({ id: "q1", viewToken: "v", areaId: "v1", view: "angle" }).catch((x) => x);
    expect(e2.code).toBe("render-room-limit");

    fetchMock.mockResolvedValueOnce(jsonResponse({ error: "Not found" }, 404));
    const e3 = await getQuote("q1", "v").catch((x) => x);
    expect(e3.code).toBeUndefined();
  });
});

describe("plan api: security pass 2 contracts", () => {
  it("passes expired links (410) and missing plans through with their codes", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: "This link has expired.", code: "expired" }, 410));
    const e = await getQuote("q1", "v").catch((x) => x);
    expect(e).toBeInstanceOf(PlanApiError);
    expect(e.status).toBe(410);
    expect(e.code).toBe("expired");

    fetchMock.mockResolvedValueOnce(jsonResponse({ error: "Your plans did not reach us.", code: "no-plans" }, 409));
    const e2 = await finalizeQuote("q1", "v", { skipMissing: true }).catch((x) => x);
    expect(e2.status).toBe(409);
    expect(e2.code).toBe("no-plans");
  });

  it("returns the receipt reason and the review draft fields as sent", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ ok: true, id: "q1", status: "new", emailed: { receipt: false, owner: true }, receiptLimited: true, receiptReason: "daily-cap" }));
    const f = await finalizeQuote("q1", "v");
    expect(f.ok).toBe(true);
    if (!f.ok) return;
    expect(f.receiptLimited).toBe(true);
    expect(f.receiptReason).toBe("daily-cap");

    const live = { areas: [], total: { low: 9000, high: 11000, mid: 10000 } };
    const draft = { areas: [], total: { low: 12000, high: 14000, mid: 13000 } };
    fetchMock.mockResolvedValueOnce(jsonResponse({ id: "q1", spec, customerPrice: draft, livePrice: live, hasDraft: true }));
    const r = await repriceQuote("q1", "admin", spec);
    expect(r.hasDraft).toBe(true);
    expect(r.customerPrice.total.mid).toBe(13000);
    expect(r.livePrice?.total.mid).toBe(10000);
  });
});

describe("plan api: plan-render", () => {
  it("names 3D captures the way plan-render looks for them", () => {
    expect(render3dName("k1", "angle")).toBe("k1-angle.png");
  });

  it("posts to plan-render", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ ok: true, key: "v1-angle", areaId: "v1", view: "angle", url: "https://x", createdAt: "now" }));
    const r = await renderPhoto({ id: "q1", viewToken: "v", areaId: "v1", view: "angle", finishImage: "https://tafisa.ca/a.jpg" });
    expect(r.url).toBe("https://x");
    expect((fetchMock.mock.calls[0] as [string])[0]).toBe(`${URL_BASE}/functions/v1/plan-render`);
    expect(lastBody()).toMatchObject({ id: "q1", viewToken: "v", areaId: "v1", view: "angle" });
  });
});

describe("plan api: uploads", () => {
  const blob = new Blob(["%PDF-1.4"], { type: "application/pdf" });

  it("PUTs the file with its type", async () => {
    fetchMock.mockResolvedValueOnce(new Response("{}", { status: 200 }));
    await uploadFile("https://s/upload?token=t", blob);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://s/upload?token=t");
    expect(init.method).toBe("PUT");
    expect((init.headers as Record<string, string>)["Content-Type"]).toBe("application/pdf");
    // Upload links take one upload each: we never ask to overwrite.
    expect((init.headers as Record<string, string>)["x-upsert"]).toBeUndefined();
    expect(init.body).toBe(blob);
  });

  it("treats 'already there' as done (a retry after a lost answer)", async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ statusCode: "409", error: "Duplicate", message: "The resource already exists" }), { status: 400 }));
    await uploadFile("https://s/u", blob);
    fetchMock.mockResolvedValueOnce(new Response("", { status: 409 }));
    await uploadFile("https://s/u", blob);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: "Bad request" }), { status: 400 }));
    await expect(uploadFile("https://s/u", blob)).rejects.toMatchObject({ status: 400 });
  });

  it("does not retry a file the database refused (expired, used or too big)", async () => {
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ statusCode: "500", error: "DatabaseError", message: "database error, code: P0001" }), { status: 500 }));
    await expect(uploadFile("https://s/u", blob)).rejects.toMatchObject({ status: 500, code: "upload-refused" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("retries network errors and 5xx, then succeeds", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("offline")).mockResolvedValueOnce(new Response("", { status: 503 })).mockResolvedValueOnce(new Response("{}", { status: 200 }));
    await uploadFile("https://s/u", blob, "application/pdf");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("does not retry a refused file and gives up after the last try", async () => {
    fetchMock.mockResolvedValueOnce(new Response("", { status: 400 }));
    await expect(uploadFile("https://s/u", blob)).rejects.toMatchObject({ status: 400 });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fetchMock.mockReset();
    fetchMock.mockResolvedValue(new Response("", { status: 500 }));
    await expect(uploadFile("https://s/u", blob, undefined, { attempts: 2 })).rejects.toBeInstanceOf(PlanApiError);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("uploadAll reports the files that failed", async () => {
    fetchMock.mockImplementation(async (url: string) => new Response("", { status: url.includes("bad") ? 400 : 200 }));
    const progress: number[] = [];
    const failed = await uploadAll(
      [
        { name: "a.pdf", kind: "plan", path: "q/plan/a.pdf", signedUrl: "https://s/good-a", token: "t" },
        { name: "b.pdf", kind: "plan", path: "q/plan/b.pdf", signedUrl: "https://s/bad-b", token: "t" },
        { name: "c.png", kind: "render3d", path: "q/render3d/c.png", signedUrl: "https://s/good-c", token: "t" },
      ],
      (t) => (t.name === "c.png" ? undefined : { blob }),
      { onProgress: (d) => progress.push(d) },
    );
    expect(failed.sort()).toEqual(["b.pdf", "c.png"]);
    expect(progress).toEqual([1, 2, 3]);
  });
});
