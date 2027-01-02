// With or without stone, and how the customer gets it: installed, delivered, or picked up.
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { DEFAULT_MATERIALS } from "@plans/catalog.ts";
import { handover } from "@plans/area.ts";
import { sellTable } from "@plans/engine.ts";
import { RATES } from "@plans/rates.example.ts";
import type { ProjectSpec } from "@plans/types.ts";
import { makeArea } from "@/lib/plans/areas";
import { EMPTY_CONTACT, usePlanFiles, usePlanFlow } from "@/lib/plans/store";
import { groupLines, includedFor, PICKUP_WORDS } from "../describe";
import { materialRows } from "../ProposalFormat";
import { resetFlowHistory } from "../flowHistory";
import { HandoverPicker } from "../MaterialPickers";
import { MaterialsStep } from "../MaterialsStep";
import { sameAllWays } from "../price";
import { useReading } from "../reading";
import { SendStep } from "../SendStep";
import { SentScreen } from "../SentScreen";
import { leadNotes } from "../submit";

const sendDesign = vi.hoisted(() => vi.fn());
vi.mock("../submit", async (real) => ({ ...(await real<typeof import("../submit")>()), sendDesign, prepareDesign: async () => undefined }));
vi.mock("../Preview3D", () => ({ Preview3D: () => <div data-testid="room3d" /> }));

const S = () => usePlanFlow.getState();
beforeAll(() => {
  window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  Element.prototype.getClientRects = (() => [{}]) as unknown as typeof Element.prototype.getClientRects;
  Element.prototype.scrollIntoView = () => {};
});
beforeEach(() => {
  S().reset();
  S().setProjectType("home");
  usePlanFlow.setState({ contact: { ...EMPTY_CONTACT } });
  usePlanFiles.getState().clear();
  useReading.setState({ status: "idle", error: null, editAreaId: null, readerOn: false, readerKnown: true });
  resetFlowHistory();
  localStorage.clear();
  sendDesign.mockReset().mockResolvedValue({ id: "1", viewUrl: "/p/1", viewToken: "t", skippedFiles: [], receiptLimited: false });
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 503 })));
});
const page = (el: JSX.Element) => render(<MemoryRouter>{el}</MemoryRouter>);

describe("with or without stone", () => {
  const top = () => within(screen.getByRole("radiogroup", { name: "Countertop" }));

  it("is one clear choice, and the stones are there only with stone", () => {
    S().addArea("kitchen");
    S().setMaterials({ counter: "raphael-montreux" });
    page(<MaterialsStep focus={false} />);
    expect(top().getByRole("radio", { name: /^With stone/ })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("button", { name: /^See all \d+ countertops/ })).toBeInTheDocument();
    fireEvent.click(top().getByRole("radio", { name: /^Without stone/ }));
    expect(S().spec.materials.counter).toBe("none");
    expect(screen.queryByRole("button", { name: /^See all \d+ countertops/ })).toBeNull();
    expect(screen.queryByRole("radiogroup", { name: "Backsplash" })).toBeNull();
    expect(screen.getByText("The plain top in the picture is not in the price.")).toBeInTheDocument();
    // back again: the stone they had
    fireEvent.click(top().getByRole("radio", { name: /^With stone/ }));
    expect(S().spec.materials.counter).toBe("raphael-montreux");
  });

  it("a design that starts without stone gets our first stone", () => {
    S().addArea("kitchen");
    S().setMaterials({ counter: "none" });
    page(<MaterialsStep focus={false} />);
    fireEvent.click(top().getByRole("radio", { name: /^With stone/ }));
    expect(S().spec.materials.counter).toBe(DEFAULT_MATERIALS.counter);
  });

  it("without stone, they can say they have their own top", () => {
    S().addArea("kitchen");
    S().setMaterials({ counter: "none" });
    page(<MaterialsStep focus={false} />);
    fireEvent.click(screen.getByRole("checkbox", { name: /own countertop/ }));
    expect(S().spec.materials.counter).toBe("own");
    expect(top().getByRole("radio", { name: /^Without stone/ })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(screen.getByRole("checkbox", { name: /own countertop/ }));
    expect(S().spec.materials.counter).toBe("none");
  });
});

describe("installed, delivered or picked up", () => {
  it("three choices side by side, each with what it does to the price", () => {
    const picked: string[] = [];
    render(<HandoverPicker value="deliver" onChange={(v) => picked.push(v)} change={(v) => (v === "install" ? "Adds about $2,500" : "Saves about $400")} />);
    const all = screen.getAllByRole("radio");
    expect(all).toHaveLength(3);
    expect(all[0]).toHaveTextContent("We install it");
    expect(all[0]).toHaveTextContent("Adds about $2,500");
    expect(all[1]).toHaveAttribute("aria-checked", "true");
    expect(all[1]).not.toHaveTextContent("about $");
    expect(all[2]).toHaveTextContent("Pick it up");
    expect(all[2]).toHaveTextContent("Saves about $400");
    fireEvent.click(all[2]);
    expect(picked).toEqual(["pickup"]);
  });

  it("the smallest job costs the same all three ways, and says so", () => {
    const table = sellTable(RATES);
    const job = (id: string, width: number) => ({ version: 1, areas: [{ id, kind: "vanity", name: "Vanity", vanity: { width, depth: 21, sinks: 1, mount: "floating" } }], materials: { ...DEFAULT_MATERIALS, counter: "none" } }) as ProjectSpec;
    expect(sameAllWays(job("a", 24), false, table)).toBe(true);
    expect(sameAllWays(job("b", 84), false, table)).toBe(false);
    expect(sameAllWays(job("a", 24), false, null)).toBe(false);
    expect(sameAllWays({ ...job("a", 24), areas: [] }, false, table)).toBe(false);
  });

  it("for one room's own choices, says that this one is for the whole job", () => {
    S().addArea("kitchen");
    const { id } = S().addArea("closet");
    S().setActiveArea(id);
    const words = "For the whole job, not one room.";
    page(<MaterialsStep focus={false} />).unmount();
    expect(screen.queryByText(words)).toBeNull();
    S().setAreaMaterials(id, {});
    page(<MaterialsStep focus={false} />);
    expect(screen.getByText(words)).toBeInTheDocument();
  });

  it("is kept in the design, and a pick up needs no place to deliver to", () => {
    S().addArea("kitchen");
    S().setPlace("away");
    S().setContact({ zip: "33101" });
    S().setHandover("pickup");
    expect(handover(S().spec)).toBe("pickup");
    expect(S().contact).toMatchObject({ place: "city", address: "33101" });
    S().setHandover("install");
    expect(handover(S().spec)).toBe("install");
  });

  it("the lists and the price lines never promise a delivery", () => {
    const l = includedFor("pickup", "picked", ["kitchen"]);
    expect(l.included).toEqual(["Design and drawings", "Building your cabinets", "Countertop"]);
    expect(l.notIncluded.slice(0, 2)).toEqual(["Delivery", "Installation"]);
    expect(groupLines([{ id: "delivery", low: 1, high: 2 }], [], false).map((g) => g.words)).toEqual(["Design and drawings"]);
  });

  it("Send says where to pick up instead of asking where it goes, and the shop is told first", async () => {
    S().addArea("kitchen");
    S().setHandover("pickup");
    usePlanFlow.setState({ contact: { ...EMPTY_CONTACT, name: "Rosa", email: "rosa@gmail.com", address: "90210" } });
    page(<SendStep focus={false} />);
    expect(screen.queryByText("Where do the cabinets go?")).toBeNull();
    expect(screen.getByText(PICKUP_WORDS)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Yes, delivery only" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Send my design" }));
    await waitFor(() => expect(S().sent?.pickup).toBe(true));
    expect(leadNotes(S().spec, S().contact)).toMatch(/^PICK UP/);
    expect(leadNotes(S().spec, S().contact)).not.toMatch(/OUTSIDE/);
  });

  it("the city card keeps what they chose before \"somewhere else\"", () => {
    S().addArea("kitchen");
    S().setHandover("deliver");
    const city = () => screen.getByRole("radio", { name: /^In New York City/ }).textContent;
    page(<SendStep focus={false} />);
    expect(city()).toMatch(/^In New York City, delivery only/);
    fireEvent.click(screen.getByRole("radio", { name: /^Somewhere else/ }));
    expect(city()).toMatch(/^In New York City, delivery only/);
    fireEvent.click(screen.getByRole("radio", { name: /^In New York City/ }));
    expect(handover(S().spec)).toBe("deliver");
  });

  it("the thank you screen repeats it", () => {
    act(() => S().setSent({ id: "1", viewUrl: "/p/1", email: "r@gmail.com", firstName: "Rosa", at: 1, areas: [], viewToken: "t", handOnly: false, files: [], pickup: true }));
    page(<SentScreen focus={false} />);
    expect(screen.getByText("You pick it up.")).toBeInTheDocument();
  });
});

describe("the proposal without stone", () => {
  const row = (kind: "kitchen" | "closet") => materialRows({ version: 1, areas: [], materials: { ...DEFAULT_MATERIALS, counter: "none" } }, makeArea(kind)).find((r) => r.role === "counter");
  it("says so, only in rooms that have a top", () => {
    expect(row("kitchen")).toMatchObject({ name: "Without stone", detail: "The plain top in the picture is not in the price." });
    expect(row("closet")).toBeUndefined();
  });
});
