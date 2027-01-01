// The customer flow's step logic, Back button, kept plans and hand-priced jobs.
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, renderHook, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { HelmetProvider } from "react-helmet-async";
import type { CustomerPrice } from "@plans/types.ts";
import PriceMyPlans from "@/pages/plans/PriceMyPlans";
import { STORAGE_KEY, canJump, canReach, isHandOnly, missingPlanFiles, readCoverage, usePlanFiles, usePlanFlow } from "@/lib/plans/store";
import { dwellStart } from "@/lib/spamGuard";
import { PriceLine, HAND_PRICED_TITLE, HAND_ONLY_TITLE } from "../PriceLine";
import { customerChecks, stoneWords } from "../describe";
import { resetFlowHistory, useFlowHistory } from "../flowHistory";
import { checkReader, forgetReaderCheck, isBusyError, isReaderOff, readErrorWords, useReading } from "../reading";
import { PLANS_CARD_WORDS, PLANS_CARD_WORDS_AI } from "../describe";
import { sendErrorWords } from "../SendStep";

const S = () => usePlanFlow.getState();

beforeAll(() => {
  if (!window.matchMedia) {
    window.matchMedia = ((q: string) => ({
      matches: false,
      media: q,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;
  }
  if (!("ResizeObserver" in window)) {
    (window as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
});

const statusFetch = (reading: boolean) => vi.fn(async () => new Response(JSON.stringify({ reading }), { status: 200, headers: { "Content-Type": "application/json" } }));

beforeEach(() => {
  forgetReaderCheck();
  useReading.setState({ readerOn: true, readerKnown: false });
  vi.stubGlobal("fetch", statusFetch(true));
  S().reset();
  usePlanFiles.getState().clear();
  usePlanFiles.setState({ restored: false });
  resetFlowHistory();
  try {
    localStorage.clear();
  } catch {
    /* ignore */
  }
});

const page = () => (
  <HelmetProvider>
    <MemoryRouter initialEntries={["/price-my-plans"]}>
      <PriceMyPlans />
    </MemoryRouter>
  </HelmetProvider>
);

const pdf = (name = "plans.pdf", size = 8) => new File(["x".repeat(size)], name, { type: "application/pdf" });

describe("steps", () => {
  it("remembers the furthest step, so the step bar can go forward again", () => {
    S().addArea("kitchen");
    S().goTo("check");
    S().goTo("materials");
    S().goTo("design");
    S().goTo("check");
    expect(S().reached).toBe(3);
    expect(canJump("design", S())).toBe(true);
    expect(canJump("materials", S())).toBe(true);
    expect(canJump("send", S())).toBe(false);
    expect(canJump("check", S())).toBe(false); // the current step
    // Without rooms the later steps are out of reach again.
    S().removeArea(S().spec.areas[0].id);
    expect(canJump("design", S())).toBe(false);
  });

  it("plans sent as they are reach Send with no rooms, priced by hand", () => {
    usePlanFiles.getState().setFiles([pdf()]);
    expect(canReach("send", S())).toBe(false);
    S().sendPlansAsTheyAre();
    expect(S().step).toBe("send");
    expect(S().spec.source?.read).toBe("failed");
    expect(isHandOnly(S())).toBe(true);
    // Without plans there is nothing to send.
    expect(canReach("send", { ...S(), planFiles: [] })).toBe(false);
  });

  it("a reload in the middle of reading says reading stopped, never 'nothing found'", async () => {
    usePlanFiles.getState().setFiles([pdf()]);
    S().setSource("upload");
    S().setReadStatus("reading");
    S().goTo("check");
    const saved = localStorage.getItem(STORAGE_KEY)!;
    usePlanFlow.setState({ readStatus: "none", step: "plans" });
    localStorage.setItem(STORAGE_KEY, saved);
    await usePlanFlow.persist.rehydrate();
    expect(S().readStatus).toBe("stopped");
    expect(S().step).toBe("check");
  });

  it("after sending, the private link, its key and the contact details are not kept on the device", () => {
    S().addArea("kitchen");
    S().setContact({ name: "Ana Diaz", email: "ana@example.com", phone: "555 0100", address: "11211", notes: "Call after 5" });
    S().setSent({ id: "q1", viewToken: "secret-token", viewUrl: "/price-my-plans/p/q1#k=secret-token", email: "ana@example.com", firstName: "Ana", at: Date.now(), areas: [] });
    const saved = localStorage.getItem(STORAGE_KEY) || "";
    expect(saved).not.toContain("secret-token");
    expect(saved).not.toContain("ana@example.com");
    expect(saved).not.toContain("555 0100");
    expect(saved).not.toContain("Call after 5");
    expect(S().contact.name).toBe("Ana Diaz");
    expect(S().contact.email).toBe("");
    // The screen still has the link in memory.
    expect(S().sent?.viewToken).toBe("secret-token");
  });

  it("a partial read says how many pages were read", () => {
    const cov = readCoverage({ pages: [], areas: [], notes: [], model: "", partial: true, skippedPages: [8, 9], failedPages: [10, 11] }, 12);
    expect(cov).toEqual({ total: 12, read: 8 });
    expect(readCoverage({ pages: [], areas: [], notes: [], model: "" }, 12)).toBeNull();
    S().loadRead({ pages: [], areas: [], notes: [], model: "", partial: true, skippedPages: [3] }, { totalPages: 4 });
    expect(S().readInfo).toEqual({ total: 4, read: 3 });
    expect(S().spec.source?.read).toBe("partial");
  });

  it("a read never replaces rooms the person typed: found rooms are added after them", () => {
    S().addArea("kitchen");
    S().loadRead({ pages: [], model: "", notes: [], areas: [{ id: "v", kind: "vanity", name: "Kitchen" } as never] }, { append: true });
    expect(S().spec.areas.map((a) => a.name)).toEqual(["Kitchen", "Kitchen (from your plans)"]);
  });
});

describe("the Back button", () => {
  it("each step is a history entry; Back goes to the step before", () => {
    const goTo = vi.fn((s) => S().goTo(s));
    S().addArea("kitchen");
    const { rerender } = renderHook(({ step }) => useFlowHistory(step, goTo, () => S().step, true), { initialProps: { step: S().step } });
    expect((history.state as { pmp?: { step: string } }).pmp?.step).toBe("plans");
    act(() => S().goTo("check"));
    rerender({ step: S().step });
    expect((history.state as { pmp?: { step: string; depth: number } }).pmp).toMatchObject({ step: "check", depth: 1 });
    act(() => S().goTo("materials"));
    rerender({ step: S().step });
    expect((history.state as { pmp?: { step: string; depth: number } }).pmp).toMatchObject({ step: "materials", depth: 2 });
    // The browser goes back one entry.
    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate", { state: { pmp: { step: "check", depth: 1 } } }));
    });
    expect(goTo).toHaveBeenCalledWith("check");
    expect(S().step).toBe("check");
  });
});

describe("plans kept on the device", () => {
  it("knows which plans are gone after a reload", () => {
    usePlanFiles.getState().setFiles([pdf("a.pdf", 3), pdf("b.pdf", 5)]);
    expect(S().planFiles).toEqual([
      { name: "a.pdf", size: 3 },
      { name: "b.pdf", size: 5 },
    ]);
    expect(missingPlanFiles(S().planFiles, usePlanFiles.getState().files)).toEqual([]);
    expect(missingPlanFiles(S().planFiles, [pdf("a.pdf", 3)])).toEqual([{ name: "b.pdf", size: 5 }]);
  });

  it("asks to add the plans again when they did not survive a reload", async () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        state: { step: "check", source: "upload", readStatus: "stopped", planFiles: [{ name: "kitchen.pdf", size: 1200 }], spec: { version: 1, areas: [] }, savedAt: Date.now() },
        version: 1,
      }),
    );
    render(page());
    expect(await screen.findByRole("heading", { name: "Reading stopped" })).toBeInTheDocument();
    expect(await screen.findByText("Please add your plans again")).toBeInTheDocument();
    expect(screen.getByText(/kitchen\.pdf/)).toBeInTheDocument();
    expect(screen.queryByText(/did not find cabinets/i)).not.toBeInTheDocument();
  });
});

describe("hand-priced jobs", () => {
  const price: CustomerPrice = {
    areas: [{ areaId: "a", name: "Bar", low: 90000, high: 110000, mid: 100000 }],
    total: { low: 90000, high: 110000, mid: 100000 },
    handPriced: { reason: "A bar this long is a custom piece, so we price it by hand." },
  };
  it("the price bar says so instead of numbers", () => {
    render(<PriceLine price={price} failed={false} />);
    expect(screen.getByText(HAND_PRICED_TITLE)).toBeInTheDocument();
    expect(screen.queryByText(/\$90,000/)).not.toBeInTheDocument();
  });
  it("plans sent as they are show the hand words", () => {
    render(<PriceLine price={null} failed={false} handOnly />);
    expect(screen.getByText(HAND_ONLY_TITLE)).toBeInTheDocument();
  });
});

describe("customer words", () => {
  it("kitchen checks have no score, no guideline name, no decimals", () => {
    const { good, fixes } = customerChecks([
      { id: "sink-landing", ok: true, text: "Counter space on both sides of the sink" },
      { id: "fridge-landing", ok: false, text: "A spot to set things down next to the fridge" },
      { id: "triangle", ok: false, text: "Sink, range and fridge are a comfortable walk apart" },
    ]);
    expect(good).toEqual(["Counter space on both sides of the sink"]);
    expect(fixes[0]).toBe("The fridge has little counter beside it. We will suggest a fix.");
    expect([...good, ...fixes].join(" ")).not.toMatch(/NKBA|\d\.\d|of \d/);
  });
  it("countertop kinds never repeat the name", () => {
    expect(stoneWords("Engineered Stone", "Smokey Engineered Stone")).toBe("Countertop");
    expect(stoneWords("Engineered Stone", "Calacatta Statuario")).toBe("Quartz");
    expect(stoneWords("Natural Stone", "Black Sea")).toBe("Natural stone");
  });
  it("the reader's quick busy answer is recognized and said kindly", () => {
    const busy = Object.assign(new Error("Our plan reader is busy right now."), { name: "PlanReadError", code: "busy", status: 429 });
    expect(isBusyError(busy)).toBe(true);
    expect(readErrorWords(busy)).toMatch(/busy/);
    expect(isBusyError(Object.assign(new Error("x"), { code: "limit", status: 429 }))).toBe(false);
  });
  it("send errors use plain words for the server's limits", () => {
    expect(sendErrorWords({ code: "busy-today", status: 429, message: "x" })).toMatch(/a lot of designs today/);
    expect(sendErrorWords({ code: "too-many-tries", status: 429 })).toMatch(/last hour/);
    expect(sendErrorWords(new TypeError("Cannot read properties of undefined"))).toMatch(/check your connection/);
  });
});

describe("spam guard wait", () => {
  it("counts from when the person started the flow, so remembered details can be sent at once", () => {
    const now = 1_000_000;
    expect(now - dwellStart(now - 500, {}, now)).toBe(500);
    expect(now - dwellStart(now - 500, { since: now - 60_000 }, now)).toBe(60_000);
    // A start in the future or nonsense is ignored.
    expect(now - dwellStart(now - 500, { since: now + 5 }, now)).toBe(500);
    expect(now - dwellStart(now - 500, { since: Number.NaN }, now)).toBe(500);
  });
});

describe("AI reading switched off", () => {
  it("asks the reader once and fails open", async () => {
    expect(await checkReader(statusFetch(false))).toBe(false);
    expect(useReading.getState()).toMatchObject({ readerOn: false, readerKnown: true });
    expect(await checkReader(vi.fn(async () => { throw new Error("offline"); }) as unknown as typeof fetch)).toBe(true);
    expect(await checkReader(vi.fn(async () => new Response(JSON.stringify({ error: "unknown action" }), { status: 400 })) as unknown as typeof fetch)).toBe(true);
    expect(isReaderOff({ code: "off" })).toBe(true);
    expect(isReaderOff({ code: "busy" })).toBe(false);
  });

  it("off: add plans, then rooms; no reading screen and no promise of reading", async () => {
    vi.stubGlobal("fetch", statusFetch(false));
    const { container } = render(page());
    expect(await screen.findByText(PLANS_CARD_WORDS)).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/we find every cabinet/i);
    const input = container.querySelector<HTMLInputElement>('input[type="file"][multiple]')!;
    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    Object.defineProperty(input, "files", { value: [new File(["x"], "plan.png", { type: "image/png" })], configurable: true });
    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(await screen.findByRole("button", { name: "Get an instant range" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Read my plans" })).not.toBeInTheDocument();
    act(() => screen.getByRole("button", { name: "Get an instant range" }).click());
    act(() => screen.getByRole("button", { name: /^Kitchen/ }).click());
    expect(S().step).toBe("check");
    expect(S().spec.source).toMatchObject({ read: "typed", pages: 1, files: 1 });
  });

  it("on: the plans are read, and the page says so", async () => {
    vi.stubGlobal("fetch", statusFetch(true));
    const { container } = render(page());
    await act(async () => {
      await checkReader();
    });
    expect(screen.getByText(PLANS_CARD_WORDS_AI)).toBeInTheDocument();
    expect(screen.queryByText(PLANS_CARD_WORDS)).not.toBeInTheDocument();
    const input = container.querySelector<HTMLInputElement>('input[type="file"][multiple]')!;
    Object.defineProperty(input, "files", { value: [new File(["x"], "plan.png", { type: "image/png" })], configurable: true });
    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(await screen.findByRole("button", { name: "Read my plans" })).toBeInTheDocument();
  });
});

describe("installation choice", () => {
  it("is part of the customer's spec, yes until they pick delivery only", async () => {
    const { InstallPicker } = await import("../MaterialPickers");
    const { fireEvent } = await import("@testing-library/react");
    const changes: boolean[] = [];
    render(<InstallPicker value={true} onChange={(v) => changes.push(v)} adds={1234} />);
    const yes = screen.getByRole("radio", { name: /We install it/ });
    expect(yes).toHaveAttribute("aria-checked", "true");
    expect(yes).toHaveTextContent("Adds about $1,200");
    fireEvent.click(screen.getByRole("radio", { name: /Delivery only/ }));
    expect(changes).toEqual([false]);
    // A small job at the smallest price: installing changes nothing, so no "$0".
    render(<InstallPicker value={true} onChange={() => {}} adds={12} />);
    expect(document.body).not.toHaveTextContent("$0");

    expect(S().spec.install).toBeUndefined();
    act(() => S().setInstall(false));
    expect(S().spec.install).toBe(false);
  });
});
