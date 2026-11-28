import { describe, expect, it } from "vitest";
import worker, { PRIVATE_APP } from "../../worker/index";

const env = {
  ASSETS: {
    fetch: async (req: Request) => {
      const path = new URL(req.url).pathname;
      if (path === "/private-shell") return new Response("<html>shell</html>", { status: 200, headers: { "content-type": "text/html" } });
      return new Response("not found", { status: 404 });
    },
  },
};

describe("private app pages", () => {
  it("matches only the proposal and review links", () => {
    expect(PRIVATE_APP.test("/price-my-plans/p/4b365f5a-1c2d-4e5f-8a9b-0c1d2e3f4a5b")).toBe(true);
    expect(PRIVATE_APP.test("/price-my-plans/review/4b365f5a-1c2d-4e5f-8a9b-0c1d2e3f4a5b")).toBe(true);
    expect(PRIVATE_APP.test("/price-my-plans")).toBe(false);
    expect(PRIVATE_APP.test("/price-my-plans/p/../../etc")).toBe(false);
  });

  it("serves the shell with a 200, noindex and no referrer", async () => {
    const res = await worker.fetch(new Request("https://greencabinetsny.com/price-my-plans/p/4b365f5a-1c2d-4e5f-8a9b-0c1d2e3f4a5b?k=abc"), env as never);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("shell");
    expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    expect(res.headers.get("cache-control")).toBe("no-store");
  });
});
