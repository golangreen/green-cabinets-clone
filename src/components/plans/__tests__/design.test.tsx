// Your design: samples said out loud, no delivery promise outside the city, a materials
// list screen readers can follow, and drawings with words large enough to read.
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { Area } from "@plans/types.ts";
import { layoutArea } from "@plans/layout.ts";
import { planSvg, svgSize } from "@/lib/plans/drawings";
import { makeArea } from "@/lib/plans/areas";
import { usePlanFlow } from "@/lib/plans/store";
import { AWAY_DELIVERY, PLACE_WORDS, groupLines } from "../describe";
import { DesignStep } from "../DesignStep";
import { DrawingViewer, LEAST_WORDS, fitDrawing } from "../DrawingViewer";
import { resetFlowHistory } from "../flowHistory";
import { sellTable } from "@plans/engine.ts";

const table = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/lib/plans/api", async (orig) => ({ ...(await orig<typeof import("@/lib/plans/api")>()), getSellTable: table.get }));
vi.mock("../Preview3D", () => ({ Preview3D: () => <div data-testid="room3d" /> }));
vi.mock("../captures", async (orig) => ({
  ...(await orig<typeof import("../captures")>()),
  useRoomShots: () => ({ shots: null, failed: false }),
  roomShapes: async () => ({}),
}));

const S = () => usePlanFlow.getState();
beforeAll(() => {
  window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
});
beforeEach(() => {
  S().reset();
  S().setProjectType("home");
  resetFlowHistory();
  table.get.mockResolvedValue(sellTable());
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 503 })));
});
const step = () =>
  render(
    <MemoryRouter>
      <DesignStep focus={false} />
    </MemoryRouter>,
  );

describe("your design", () => {
  it("says which sizes are still our samples, in the room's own card, until they are changed", () => {
    const { id } = S().addArea("kitchen");
    const first = step();
    const card = screen.getByRole("region", { name: "Kitchen" });
    expect(within(card).getByText("Some sizes are still our samples.")).toBeInTheDocument();
    expect(within(card).getByText(/^Long wall 12 ft and side wall 9 ft\.$/)).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: "Change them" })).toBeInTheDocument();
    first.unmount();
    const a = S().spec.areas[0];
    S().updateArea(id, { ...a, kitchen: { ...a.kitchen!, walls: [130, 100] } });
    step();
    expect(screen.queryByText(/still our sample/)).toBeNull();
  });

  it("the materials are a real list, and two rooms alike say so", () => {
    const { id } = S().addArea("vanity");
    S().updateArea(id, { ...S().spec.areas[0], count: 2 } as Area);
    step();
    const card = screen.getByRole("region", { name: /Bathroom vanity\s×\s2/ });
    const list = within(card).getByRole("list", { name: "Materials" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(4);
    expect(list.querySelector("dl, dt, dd")).toBeNull();
  });

  it("in the city: says where we deliver and install; outside it: no delivery in the price, the check comes first", () => {
    S().addArea("kitchen");
    const first = step();
    expect(screen.getByText(PLACE_WORDS)).toBeInTheDocument();
    first.unmount();
    S().setPlace("away");
    S().setContact({ zip: "19103" });
    step();
    expect(screen.queryByText(PLACE_WORDS)).toBeNull();
    expect(screen.getByText(AWAY_DELIVERY)).toBeInTheDocument();
    expect(screen.getByText(/Kitchens outside New York City need a check with Green Cabinets first/)).toBeInTheDocument();
    expect(within(screen.getByText("Included").parentElement!).queryByText("Delivery")).toBeNull();
  });

  it("without a delivery in the price that line says what it is: the design", () => {
    const groups = [
      { id: "cabinets" as const, low: 100, high: 200 },
      { id: "counter" as const, low: 10, high: 20 },
      { id: "delivery" as const, low: 5, high: 8 },
    ];
    expect(groupLines(groups, []).map((g) => g.words)).toEqual(["Cabinets", "Countertop", "Design and delivery"]);
    const away = groupLines(groups, [], false);
    expect(away.map((g) => g.words)).toEqual(["Cabinets", "Countertop", "Design and drawings"]);
    expect(away.reduce((s, g) => s + g.high, 0)).toBe(228);
  });

  it("outside the city the delivery is not in the price either, before and after the ZIP is typed", async () => {
    S().addArea("kitchen");
    S().setHandover("deliver");
    const total = async () => {
      const v = step();
      const words = () => v.container.querySelector("#design-total")!.parentElement!.textContent!;
      await waitFor(() => expect(words()).toMatch(/\$[\d,]+ to/));
      const t = words();
      v.unmount();
      return Number(/\$([\d,]+) to/.exec(t)![1].replace(",", ""));
    };
    const city = await total();
    S().setPlace("away");
    const away = await total();
    expect(away).toBeLessThan(city);
    S().setContact({ zip: "19103" });
    expect(await total()).toBe(away);
    // one of our ZIPs after all: the delivery is ours, and in the price
    S().setContact({ zip: "11222" });
    expect(await total()).toBe(city);
  });

  it("two rooms with stone in only one: the list names the room", () => {
    S().addArea("kitchen");
    const { id } = S().addArea("vanity");
    S().setAreaMaterials(id, { counter: "none" });
    step();
    const list = screen.getByText("Included").parentElement!;
    expect(within(list).getByText("Countertop: kitchen")).toBeInTheDocument();
    expect(within(screen.getByText("Not included").parentElement!).getByText("Countertop: bathroom vanity")).toBeInTheDocument();
  });
});

describe("a drawing up close", () => {
  const layout = layoutArea(makeArea("kitchen"));
  const make = (width: number) => planSvg(layout, { theme: "dark", width, title: false });

  it.each([
    ["folded", 382, 388],
    ["folded sideways", 297, 368],
    ["open sideways", 475, 585],
    ["open upright", 669, 433],
    ["a computer", 1440, 708],
  ])("%s: its smallest words are 12 px or more", (_n, w, h) => {
    const f = fitDrawing(make, { w, h });
    expect(9 * f.start).toBeGreaterThanOrEqual(LEAST_WORDS - 0.01);
    expect(svgSize(f.svg)).toEqual({ w: f.w, h: f.h });
  });

  it("opens on the drawing tapped, and the others are one tap away", () => {
    const items = [
      { key: "plan", label: "From above", make },
      { key: "a", label: "Wall A", make },
    ];
    render(<DrawingViewer open onClose={() => undefined} room="Kitchen" items={items} start="a" />);
    const box = screen.getByRole("dialog", { name: "Kitchen" });
    expect(within(box).getByRole("button", { name: "Wall A" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(within(box).getByRole("button", { name: "From above" }));
    expect(within(box).getByRole("button", { name: "From above" })).toHaveAttribute("aria-pressed", "true");
    expect(within(box).getByRole("button", { name: "Done" })).toBeInTheDocument();
  });
});

describe("a tight kitchen", () => {
  it("gets one change that helps, made with one tap and taken back with one", () => {
    const { id } = S().addArea("kitchen");
    const a = S().spec.areas[0];
    S().updateArea(id, { ...a, kitchen: { ...a.kitchen!, shape: "one-wall", walls: [120], island: undefined, tallUnits: 0 } });
    step();
    const before = S().spec.areas[0].kitchen;
    fireEvent.click(screen.getByRole("button", { name: "Use a 30 in fridge" }));
    expect(S().spec.areas[0].kitchen!.appliances.fridgeWidth).toBe(30);
    expect(screen.getByText(/^Done\./)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(S().spec.areas[0].kitchen).toEqual(before);
    expect(screen.getByRole("button", { name: "Use a 30 in fridge" })).toBeInTheDocument();
  });

  it("the materials list says what stone goes on the wall", () => {
    S().addArea("kitchen");
    const first = step();
    expect(screen.getByText("Raphael Stone · 4 inch stone backsplash")).toBeInTheDocument();
    first.unmount();
    S().setMaterials({ splash: "full" });
    step();
    expect(screen.getByText("Raphael Stone · Stone up to the wall cabinets")).toBeInTheDocument();
  });
});
