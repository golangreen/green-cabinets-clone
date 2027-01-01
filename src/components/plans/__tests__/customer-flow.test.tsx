// The sizes sheet, price words on choices, the Rooms step's Next, and the Send form's gentle checks.
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { HelmetProvider } from "react-helmet-async";
import type { ProjectSpec } from "@plans/types.ts";
import { sellTable } from "@plans/engine.ts";
import { RATES as EXAMPLE } from "@plans/rates.example.ts";
import PriceMyPlans from "@/pages/plans/PriceMyPlans";
import { makeArea } from "@/lib/plans/areas";
import { EMPTY_CONTACT, STORAGE_KEY, usePlanFiles, usePlanFlow } from "@/lib/plans/store";
import { AreaSheet } from "../AreaSheet";
import { PROJECT_QUESTION } from "../AddRoomSheet";
import { OUTSIDE_WORDS } from "../contact";
import { resetFlowHistory } from "../flowHistory";
import { priceChange } from "../price";
import { SendStep } from "../SendStep";
import { forgetReaderCheck, useReading } from "../reading";
import { useDrawer } from "../ui";

const sendDesign = vi.hoisted(() => vi.fn());
vi.mock("../submit", async (real) => ({ ...(await real<typeof import("../submit")>()), sendDesign, prepareDesign: async () => undefined }));

const S = () => usePlanFlow.getState();

/** The window's shape, as a folding phone changes it. */
let width = 1280;
let height = 900;
const listeners = new Set<() => void>();
const matches = (q: string) =>
  q.split(",").some((one) => {
    const min = /min-width: ([\d.]+)px/.exec(one);
    const max = /max-width: ([\d.]+)px/.exec(one);
    const way = /orientation: (\w+)/.exec(one);
    return (!min || width >= +min[1]) && (!max || width <= +max[1]) && (!way || (way[1] === "landscape") === width > height) && /width|orientation/.test(one);
  });
const fold = (w: number, h: number) => act(() => ((width = w), (height = h), listeners.forEach((fn) => fn())));

beforeAll(() => {
  window.matchMedia = ((q: string) => ({
    get matches() {
      return matches(q);
    },
    media: q,
    onchange: null,
    addEventListener: (_: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
  if (!("ResizeObserver" in window)) {
    (window as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.setPointerCapture = () => {};
  Element.prototype.releasePointerCapture = () => {};
});

beforeEach(() => {
  width = 1280;
  height = 900;
  forgetReaderCheck();
  useReading.setState({ readerOn: false, readerKnown: true, error: null, busy: false, status: "idle" });
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ reading: false }), { status: 200, headers: { "Content-Type": "application/json" } })),
  );
  S().reset();
  usePlanFlow.setState({ contact: { ...EMPTY_CONTACT } });
  usePlanFiles.getState().clear();
  resetFlowHistory();
  localStorage.clear();
});

const page = () => (
  <HelmetProvider>
    <MemoryRouter initialEntries={["/price-my-plans"]}>
      <PriceMyPlans />
    </MemoryRouter>
  </HelmetProvider>
);

const sheet = (id: string, isNew = false, onClose = () => {}) => (
  <MemoryRouter>
    <AreaSheet area={S().spec.areas.find((a) => a.id === id) ?? null} open onClose={onClose} isNew={isNew} />
  </MemoryRouter>
);

/** Types a wall the way a person does: into the first size box. */
const typeWall = (text: string) => {
  const box = document.querySelector<HTMLInputElement>('[role="dialog"] input[inputmode]')!;
  fireEvent.focus(box);
  fireEvent.change(box, { target: { value: text } });
  fireEvent.blur(box);
};
const wall = () => S().spec.areas[0].kitchen!.walls[0];

describe("typed sizes are kept", () => {
  it("as they are typed, before any button, so a reload still has them", async () => {
    const id = S().addArea("kitchen").id;
    render(sheet(id));
    typeWall("17 ft 2 in");
    await waitFor(() => expect(wall()).toBe(206));
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).state.spec.areas[0].kitchen.walls[0]).toBe(206);
  });

  it("Cancel puts back the sizes from before", async () => {
    const id = S().addArea("kitchen").id;
    const was = wall();
    const onClose = vi.fn();
    render(sheet(id, false, onClose));
    typeWall("17 ft 2 in");
    await waitFor(() => expect(wall()).toBe(206));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(wall()).toBe(was);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("Cancel on a new room takes the room away", () => {
    const id = S().addArea("kitchen").id;
    render(sheet(id, true));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(S().spec.areas).toHaveLength(0);
  });
});

describe("folding the phone", () => {
  it("never swaps the open sheet for another one, and keeps what was typed", async () => {
    fold(385, 571);
    const id = S().addArea("kitchen").id;
    render(sheet(id));
    typeWall("17 ft 2 in");
    await waitFor(() => expect(wall()).toBe(206));
    const dialog = screen.getByRole("dialog");
    const box = dialog.querySelector("input[inputmode]");
    for (const [w, h] of [
      [669, 867],
      [951, 585],
      [594, 368],
      [382, 580],
    ])
      fold(w, h);
    expect(screen.getByRole("dialog")).toBe(dialog);
    expect(dialog.querySelector("input[inputmode]")).toBe(box);
    expect(wall()).toBe(206);
  });

  it("a sheet keeps its kind while open, and takes the new one the next time", () => {
    fold(382, 580);
    const { result, rerender } = renderHook(({ open }) => useDrawer(open), { initialProps: { open: true } });
    expect(result.current).toBe(true);
    fold(1280, 900);
    expect(result.current).toBe(true);
    rerender({ open: false });
    expect(result.current).toBe(false);
  });
});

describe("what a choice does to the price", () => {
  it("adds, saves, or nothing worth saying", () => {
    const table = sellTable(EXAMPLE);
    const with_ = (counter: string) => ({ version: 1, areas: [makeArea("kitchen")], materials: { ...S().spec.materials, counter } }) as unknown as ProjectSpec;
    const bare = with_("none");
    const stone = with_("raphael-calacatta-statuario");
    const up = priceChange(bare, stone, table);
    expect(up).toMatch(/^Adds about \$[\d,]+$/);
    expect(priceChange(stone, bare, table)).toBe(up!.replace("Adds", "Saves"));
    expect(priceChange(bare, bare, table)).toBeUndefined();
    expect(priceChange(bare, stone, null)).toBeUndefined();
  });
});

describe("Next is never a dead button", () => {
  it("asks home or business when that is all that is missing", async () => {
    S().addArea("vanity");
    S().goTo("check");
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ state: { spec: S().spec, step: "check", source: "typed", savedAt: Date.now() }, version: 1 }));
    render(page());
    expect(await screen.findByText(PROJECT_QUESTION)).toBeInTheDocument();
    const next = screen.getByRole("button", { name: /^Next/ });
    expect(next).toBeEnabled();
    fireEvent.click(next);
    expect(S().step).toBe("check");
    expect(await screen.findByRole("alert")).toHaveTextContent("Please pick one, then we can go on.");
    fireEvent.click(screen.getByRole("radio", { name: /^Home/ }));
    fireEvent.click(screen.getByRole("button", { name: /^Next/ }));
    expect(S().step).toBe("materials");
  });
});

describe("the Send form helps and never blocks", () => {
  const fill = (email: string, address: string) => {
    S().addArea("vanity");
    usePlanFlow.setState({ contact: { ...EMPTY_CONTACT, name: "Rosa", email, address, role: "homeowner" } as never });
    sendDesign.mockReset().mockResolvedValue({ id: "1", viewUrl: "/p/1", viewToken: "t" });
    render(
      <MemoryRouter>
        <SendStep focus={false} />
      </MemoryRouter>,
    );
  };
  const send = () => fireEvent.click(screen.getByRole("button", { name: "Send my design" }));

  it("asks once about an email that looks mistyped, then sends it as typed", async () => {
    fill("rosa@gmial.com", "11221");
    send();
    expect(await screen.findByText("rosa@gmail.com")).toBeInTheDocument();
    expect(sendDesign).not.toHaveBeenCalled();
    send();
    await waitFor(() => expect(sendDesign).toHaveBeenCalledTimes(1));
    expect(sendDesign.mock.calls[0][1]).toMatchObject({ email: "rosa@gmial.com" });
  });

  it("uses the better email with one tap", async () => {
    fill("rosa@gmial.com", "11221");
    send();
    fireEvent.click(await screen.findByRole("button", { name: "Yes, use this" }));
    expect(S().contact.email).toBe("rosa@gmail.com");
  });

  it("an address outside our area gets a note, and can still be sent", async () => {
    fill("rosa@gmail.com", "90210");
    expect(screen.getByText(OUTSIDE_WORDS)).toBeInTheDocument();
    send();
    await waitFor(() => expect(sendDesign).toHaveBeenCalledTimes(1));
  });
});
