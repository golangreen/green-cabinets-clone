import { describe, it, expect } from "vitest";
import type { Area, ProjectSpec } from "@plans/types.ts";
import { customerRoomPrices, hoursSplit, lineName, lineQty, pictureFor, roomImages, stoneName } from "@/components/plans/ProposalFormat";
import { isExpiredLink, tokenFromUrl } from "@/components/plans/ProposalToken";
import { cropRect, markedPageFor, pageHeight, planCropFor } from "@/components/plans/ReviewPlanCrop";
import { PRINT_DRAWING_WIDTH, PRINT_IN_PER_UNIT, PRINT_MAX_HEIGHT_IN, fitPrintWidth } from "@/components/plans/ProposalDrawings";
import { elevationSvg, planSvg, svgSize } from "@/lib/plans/drawings";
import { layoutArea } from "@plans/layout.ts";
import { resolveMaterials } from "@plans/catalog.ts";
import { sendWords } from "@/components/plans/ReviewPriceBox";
import { SPEC } from "./fixtures";
import { photoErrorWords } from "../Review";

const f = (name: string) => ({ name, url: `https://files.test/${name}` });

describe("roomImages", () => {
  const spec = { version: 1, areas: [{ id: "kitchen", kind: "kitchen", name: "Kitchen" }, { id: "kitchen-2", kind: "kitchen", name: "Kitchen 2" }] } as unknown as ProjectSpec;

  it("reads the capture shapes captures.ts uploads", () => {
    const files = {
      render3d: ["kitchen-angle.png", "kitchen-front.png", "kitchen-banner.jpg", "kitchen-angle-4x3.jpg", "kitchen-front-4x3.jpg", "kitchen-top-4x3.jpg", "kitchen-2-angle.png"].map(f),
    };
    const r = roomImages(spec, files, []).kitchen;
    expect(r.hero?.url).toContain("kitchen-angle.png");
    expect(r.hero?.kind).toBe("3d");
    expect(pictureFor(r.hero!, "hero")).toEqual({ src: expect.stringContaining("kitchen-angle.png"), exact: true });
    expect(pictureFor(r.hero!, "banner").src).toContain("kitchen-banner.jpg");
    expect(pictureFor(r.hero!, "tile").src).toContain("kitchen-angle-4x3.jpg");
    expect(r.more.map((m) => m.title)).toEqual(["3D, straight on", "3D, from above"]);
    expect(pictureFor(r.more[0], "tile")).toEqual({ src: expect.stringContaining("kitchen-front-4x3.jpg"), exact: true });
    expect(r.more[1].url).toContain("kitchen-top-4x3.jpg");
    // An id that starts like another room's id keeps its own pictures
    expect(roomImages(spec, files, [])["kitchen-2"].hero?.url).toContain("kitchen-2-angle.png");
  });

  it("falls back to a crop aimed at the cabinets when a shape is missing", () => {
    const r = roomImages(spec, { render3d: [f("kitchen-angle.png"), f("kitchen-front.png")] }, []).kitchen;
    expect(pictureFor(r.more[0], "tile")).toEqual({ src: expect.stringContaining("kitchen-front.png"), exact: false });
  });

  it("puts the AI photo first when there is one", () => {
    const r = roomImages(spec, { render3d: [f("kitchen-angle.png")] }, [{ areaId: "kitchen", view: "angle", url: "https://files.test/photo.png" }]).kitchen;
    expect(r.hero).toEqual({ url: "https://files.test/photo.png", kind: "photo" });
    expect(r.more[0].title).toBe("3D view");
  });
});

describe("customer words", () => {
  it("does not say stone twice", () => {
    expect(stoneName("Smokey Engineered Stone")).toBe("Smokey");
    expect(stoneName("Calacatta Statuario")).toBe("Calacatta Statuario");
    expect(stoneName("Engineered Stone")).toBe("Engineered Stone");
  });

  it("room prices work without mid, and are empty when priced by hand", () => {
    const price = { areas: [{ areaId: "a", name: "A", low: 9000, high: 11000 }, { areaId: "b", name: "B", low: 900, high: 1100 }], total: { low: 9900, high: 12100 } };
    const out = customerRoomPrices(price as never, 0);
    expect(out.get("a")).toBe("$9,000 to $11,000");
    const withExtras = customerRoomPrices(price as never, 1100);
    expect(withExtras.get("a")).not.toMatch(/NaN/);
    expect(customerRoomPrices({ ...price, handPriced: { reason: "x" } } as never, 0).size).toBe(0);
    const fin = customerRoomPrices(price as never, 0, 20000);
    const sum = [...fin.values()].reduce((s, v) => s + Number(v.replace(/[^0-9]/g, "")), 0);
    expect(sum).toBe(20000);
  });

  it("prints drawing text at 7 pt or more across a letter page", () => {
    // smallest drawing text is 9 units; the printed width is 7.4 in = 532.8 pt
    expect((9 * 532.8) / PRINT_DRAWING_WIDTH).toBeGreaterThanOrEqual(7);
    // every drawing prints at that same scale, whatever width it is drawn at
    expect(9 * 72 * PRINT_IN_PER_UNIT).toBeGreaterThanOrEqual(7);
  });

  it("fits two drawings on a printed page, drawn narrower instead of shrunk", () => {
    for (const area of SPEC.areas) {
      const layout = layoutArea(area);
      const m = resolveMaterials(SPEC, area);
      const draws = [
        (w: number) => planSvg(layout, { theme: "light", width: w, area, title: false, labels: "plain" }),
        ...layout.runs.map((_, i) => (w: number) => elevationSvg(layout, i, { theme: "light", materials: m, width: w, area, title: false, labels: "plain" })),
      ];
      for (const draw of draws) {
        const fit = fitPrintWidth(draw);
        expect(fit.width).toBeLessThanOrEqual(PRINT_DRAWING_WIDTH);
        // two cards (drawing + caption + gap, about 0.45 in) fit the 9.95 in letter text area
        expect(svgSize(fit.svg).h * PRINT_IN_PER_UNIT).toBeLessThanOrEqual(Math.max(PRINT_MAX_HEIGHT_IN, 4.9));
      }
    }
    expect(2 * (PRINT_MAX_HEIGHT_IN + 0.45)).toBeLessThanOrEqual(9.95);
  });

  it("splits a final price the same from exact and rounded mids", () => {
    // The owner's page gets exact mids, the customer's page mids rounded to hundreds.
    const exact = { areas: [15013.38, 3125.95, 1188.57, 3790.38].map((mid, i) => ({ areaId: `a${i}`, name: "", low: 0, high: 0, mid })), total: { low: 0, high: 0, mid: 23118.28 } };
    const rounded = { areas: [15000, 3100, 1200, 3800].map((mid, i) => ({ areaId: `a${i}`, name: "", low: 0, high: 0, mid })), total: { low: 0, high: 0, mid: 23100 } };
    expect([...customerRoomPrices(exact as never, 0, 23000)]).toEqual([...customerRoomPrices(rounded as never, 0, 23000)]);
    const ranges = (mid: number) => ({ low: mid * 0.93, high: mid * 1.1, mid });
    const e2 = { areas: exact.areas.map((a) => ({ ...a, ...ranges(a.mid) })), total: ranges(23118.28) };
    const r2 = { areas: e2.areas.map((a) => ({ ...a, mid: Math.round(a.mid / 100) * 100 })), total: { ...e2.total, mid: 23100 } };
    expect([...customerRoomPrices(e2 as never, 1450)]).toEqual([...customerRoomPrices(r2 as never, 1450)]);
  });

  it("says each cost line once: one number, one unit", () => {
    expect(lineName("Wall cabinets, about 17 ft")).toBe("Wall cabinets");
    expect(lineName("Countertop, 55 sq ft")).toBe("Countertop");
    expect(lineName("Handles and pulls, 36")).toBe("Handles and pulls");
    expect(lineName("Design and drawings, 6 hours")).toBe("Design and drawings");
    expect(lineName("Wall-hung mounting")).toBe("Wall-hung mounting");
    expect(lineQty(15.95, "wall-lf")).toBe("16 ft");
    expect(lineQty(5.71, "closet-lf")).toBe("5.7 ft");
    expect(lineQty(54.69, "counter-sf")).toBe("55 sq ft");
    expect(lineQty(6, "design-hr")).toBe("6 hrs");
    expect(lineQty(36, "hardware-ea")).toBe("36");
  });

  it("adds the hours up the way they are shown", () => {
    expect(hoursSplit(81.32, 56.23)).toEqual({ shop: 81, install: 56, total: 137 });
  });

  it("words the Send button by what changed since the last send", () => {
    const sent = { price: 23000, note: "Hi", schedule: "homeowner" as const };
    expect(sendWords(23000, null, { schedule: "homeowner", note: "" }).label).toBe("Send final price");
    expect(sendWords(23000, sent, { schedule: "homeowner", note: "Hi " })).toEqual({ changed: false, label: "Send again", phone: "Send again" });
    expect(sendWords(24000, sent, { schedule: "homeowner", note: "Hi" })).toEqual({ changed: true, label: "Send the new price", phone: "Send $24,000" });
    expect(sendWords(23000, sent, { schedule: "contractor", note: "Hi" }).label).toBe("Send the changes");
    expect(sendWords(23000, sent, { schedule: "homeowner", note: "Hi", hasDraft: true }).label).toBe("Send the changes");
  });
});

describe("plan crop on the review page", () => {
  const area = (page: number): Area => ({ id: "k", kind: "kitchen", name: "Kitchen", sources: [{ page, box: [100, 100, 300, 400] }] }) as Area;

  it("finds the marked page by file and page number", () => {
    const plans = [f("Photo of wall.jpg"), f("Example St plans.pdf")];
    const marked = [f("page-1-Photo-of-wall.jpg"), f("page-3-Example-St-plans.jpg")];
    expect(markedPageFor(0, plans, marked)?.name).toBe("page-1-Photo-of-wall.jpg");
    expect(markedPageFor(3, plans, marked)?.name).toBe("page-3-Example-St-plans.jpg");
    expect(markedPageFor(2, plans, marked)).toBeUndefined();
    // a PDF in the middle: only a single marked page is a safe answer
    expect(markedPageFor(5, [f("a.pdf"), f("b.pdf")], [f("page-2-b.jpg")])?.name).toBe("page-2-b.jpg");
    expect(planCropFor(area(0), { plans: [], marked: [f("page-1.png")] })?.box).toEqual([100, 100, 300, 400]);
    expect(planCropFor(area(0), { plans: [], marked: [] }, "https://files.test/k.jpg")).toEqual({ url: "https://files.test/k.jpg" });
  });

  it("leaves the legend strip out and keeps the crop on the page", () => {
    // 2400 x 1600 page + legend strip round(41 * 2.6) = 107
    expect(pageHeight(2400, 1707)).toBe(1600);
    // 1600 x 2400 page + round(41 * 2.6) = 107
    expect(pageHeight(1600, 2507)).toBe(2400);
    const r = cropRect([0, 0, 50, 50], 2400, 1600);
    expect(r.x).toBe(0);
    expect(r.y).toBe(0);
    expect(r.w).toBeGreaterThan(200);
    const end = cropRect([900, 900, 1000, 1000], 2400, 1600);
    expect(end.x + end.w).toBeLessThanOrEqual(2400.001);
    expect(end.y + end.h).toBeLessThanOrEqual(1600.001);
  });
});

describe("links and errors", () => {
  it("reads the token from the fragment, or the query of old links", () => {
    expect(tokenFromUrl("", "#k=abc")).toBe("abc");
    expect(tokenFromUrl("?k=old", "")).toBe("old");
    expect(tokenFromUrl("?k=old", "#k=new")).toBe("new");
    expect(tokenFromUrl("", "#room-kitchen")).toBe("");
  });

  it("knows an expired link", () => {
    expect(isExpiredLink({ status: 410 })).toBe(true);
    expect(isExpiredLink({ status: 404, code: "expired" })).toBe(true);
    expect(isExpiredLink({ status: 404, message: "We could not find that design." })).toBe(false);
  });

  it("says when photos need billing", () => {
    expect(photoErrorWords({ message: "We could not make the photo right now. Please try again in a minute.", detail: "429 RESOURCE_EXHAUSTED limit: 0, model gemini-3-pro-image" })).toBe(
      "Photo rendering needs billing turned on for the AI key.",
    );
    expect(photoErrorWords({ message: "Photo renderings are off for test designs." })).toBe("Photo renderings are off for test designs.");
    expect(photoErrorWords({ message: "gemini 500 {oops}" })).toBe("We could not make the photo right now. Please try again in a minute.");
  });
});
