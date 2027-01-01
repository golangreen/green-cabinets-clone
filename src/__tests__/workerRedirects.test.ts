import { describe, expect, it } from "vitest";
import worker, { redirectFor } from "../../worker/index";

const r = (u: string) => redirectFor(new URL(u));

describe("worker redirectFor", () => {
  it("301s www to the apex and keeps path + query", () => {
    expect(r("https://www.greencabinetsny.com/blog/x?utm=1")).toBe("https://greencabinetsny.com/blog/x?utm=1");
    expect(r("https://www.greencabinetsny.com/")).toBe("https://greencabinetsny.com/");
  });
  it("redirects legacy paths", () => {
    expect(r("https://greencabinetsny.com/shop")).toBe("https://greencabinetsny.com/");
    expect(r("https://greencabinetsny.com/product/foo-bar")).toBe("https://greencabinetsny.com/");
    expect(r("https://greencabinetsny.com/vanity-designer")).toBe("https://greencabinetsny.com/designer");
    expect(r("https://greencabinetsny.com/neighborhoods/williamsburg")).toBe(
      "https://greencabinetsny.com/custom-kitchen-cabinets-williamsburg",
    );
  });
  it("301s merged near-duplicate posts to the kept post", () => {
    const pairs: [string, string][] = [
      ["custom-kitchen-cabinets-williamsburg-brooklyn", "custom-kitchen-cabinets-greenpoint-brooklyn"],
      ["custom-kitchen-cabinets-brooklyn-heights", "custom-kitchen-cabinets-clinton-hill-brooklyn"],
      ["custom-kitchen-cabinets-sunnyside-queens", "custom-kitchen-cabinets-jackson-heights-queens"],
      ["custom-kitchen-cabinets-boerum-hill-brooklyn", "custom-kitchen-cabinets-cobble-hill-carroll-gardens"],
    ];
    for (const [from, to] of pairs) {
      expect(r(`https://greencabinetsny.com/blog/${from}`)).toBe(`https://greencabinetsny.com/blog/${to}`);
    }
    // The Brooklyn Heights *location* page is a different URL and stays.
    expect(r("https://greencabinetsny.com/custom-kitchen-cabinets-brooklyn-heights")).toBeNull();
  });
  it("sends never-built pages to the closest existing one", () => {
    expect(r("https://greencabinetsny.com/bathroom-vanities")).toBe("https://greencabinetsny.com/blog/custom-bathroom-vanity-nyc");
    expect(r("https://greencabinetsny.com/custom-kitchen-cabinets-upper-west-side")).toBe("https://greencabinetsny.com/custom-kitchen-cabinets-manhattan");
    expect(r("https://greencabinetsny.com/custom-kitchen-cabinets-chelsea")).toBe("https://greencabinetsny.com/custom-kitchen-cabinets-manhattan");
  });
  it("sends /contact and /quote to the quote section, with the query before the #", () => {
    expect(r("https://greencabinetsny.com/contact")).toBe("https://greencabinetsny.com/#contact");
    expect(r("https://greencabinetsny.com/quote/")).toBe("https://greencabinetsny.com/#contact");
    expect(r("https://greencabinetsny.com/contact?utm_source=x")).toBe("https://greencabinetsny.com/?utm_source=x#contact");
  });
  it("sends two mistyped article addresses to the real articles", () => {
    expect(r("https://greencabinetsny.com/blog/shoe-entry-storage-brooklyn-townhouses")).toBe(
      "https://greencabinetsny.com/blog/custom-shoe-entry-storage-millwork-brooklyn-townhouses",
    );
    expect(r("https://greencabinetsny.com/blog/radiator-window-bench-queens-prewar")).toBe(
      "https://greencabinetsny.com/blog/radiator-cover-window-bench-built-ins-queens-prewar",
    );
  });
  it("leaves real pages alone", () => {
    expect(r("https://greencabinetsny.com/blog/page/2")).toBeNull();
    expect(r("https://greencabinetsny.com/about/golan-achdary")).toBeNull();
    expect(r("https://greencabinetsny.com/about")).toBeNull();
    expect(r("https://greencabinetsny.com/blog/home-office-built-ins-nyc")).toBeNull();
    expect(r("https://greencabinetsny.com/assets/index.js")).toBeNull();
  });
});

describe("the 3D vanity designer inside /designer", () => {
  // Like Cloudflare's assets with "drop-trailing-slash": a .html address answers 307 to the same address without .html
  const ASSETS = {
    fetch: async (req: Request) => {
      const { pathname, origin } = new URL(req.url);
      if (pathname === "/vanity-designer.html") return Response.redirect(`${origin}/vanity-designer`, 307);
      if (pathname === "/vanity-designer") return new Response("THE 3D TOOL", { status: 200, headers: { "content-type": "text/html" } });
      return new Response("not found", { status: 404 });
    },
  };
  const get = (path: string) => worker.fetch(new Request(`https://greencabinetsny.com${path}`), { ASSETS });

  it("serves the tool itself to the frame, not a redirect back to /designer", async () => {
    const res = await get("/vanity-designer.html");
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("THE 3D TOOL");
    expect(res.headers.get("x-robots-tag")).toBe("noindex");
  });
  it("still sends people who type /vanity-designer to the full page", async () => {
    const res = await get("/vanity-designer");
    expect(res.status).toBe(301);
    expect(res.headers.get("location")).toBe("https://greencabinetsny.com/designer");
  });
});
