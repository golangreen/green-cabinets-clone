// Customer flow, round 2: sending plans as they are with reading off, the
// "please check" sentence, read errors after a reload, saved details on shared
// computers, home or business, how many of a room, limits known before sending.
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { HelmetProvider } from "react-helmet-async";
import type { Area, CustomerPrice } from "@plans/types.ts";
import PriceMyPlans from "@/pages/plans/PriceMyPlans";
import { EMPTY_CONTACT, KEEP_SAVED_MS, STORAGE_KEY, isExpired, isHandOnly, makeArea, usePlanFiles, usePlanFlow, type FlowSpec } from "@/lib/plans/store";
import { purgeOldFiles } from "@/lib/plans/fileStore";
import { AreaCard } from "../AreaCard";
import { AreaEditor } from "../AreaEditor";
import { PROJECT_QUESTION } from "../AddRoomSheet";
import { PLANS_CARD_WORDS, areaSummary, checkWords } from "../describe";
import { resetFlowHistory, useFlowHistory } from "../flowHistory";
import { BUSINESS_REASON, withHandPricing } from "../price";
import { forgetReaderCheck, useReading } from "../reading";
import { readFailWords } from "../CheckStep";
import { SentScreen } from "../SentScreen";
import { sendErrorWords } from "../SendStep";
import { SENDS_PER_HOUR, SendLimitError, knownLimit, noteRefused, noteSent, sendDesign } from "../submit";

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
  useReading.setState({ readerOn: true, readerKnown: false, error: null, busy: false, status: "idle" });
  vi.stubGlobal("fetch", statusFetch(true));
  S().reset();
  usePlanFlow.setState({ contact: { ...EMPTY_CONTACT } });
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

/** A saved flow, as the browser keeps it, then the page loaded on top of it. */
function saved(state: Record<string, unknown>) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ state: { spec: { version: 1, areas: [] }, savedAt: Date.now(), ...state }, version: 1 }));
}

describe("reading off: send my plans as they are", () => {
  it("is the bright button once plans are added, and goes to Send priced by hand", async () => {
    vi.stubGlobal("fetch", statusFetch(false));
    const { container } = render(page());
    await screen.findByText(PLANS_CARD_WORDS);
    const input = container.querySelector<HTMLInputElement>('input[type="file"][multiple]')!;
    Object.defineProperty(input, "files", { value: [new File(["x"], "plan.png", { type: "image/png" })], configurable: true });
    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const send = await screen.findByRole("button", { name: "Send my plans" });
    expect(send).toHaveClass("lux-btn");
    expect(screen.getByRole("heading", { name: "Got it. 1 file added." })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Get an instant range" })).toBeInTheDocument();
    act(() => send.click());
    expect(S().step).toBe("send");
    expect(isHandOnly(S())).toBe(true);
    // Never read, so going back never shows "We could not read these plans".
    expect(S().readStatus).toBe("none");
  });

  it("is offered on an empty Check step too, with a way to see the plan", async () => {
    vi.stubGlobal("fetch", statusFetch(false));
    usePlanFiles.getState().setFiles([new File(["x"], "plan.png", { type: "image/png" })]);
    S().setSource("typed");
    S().goTo("check");
    saved({ step: "check", source: "typed", planFiles: S().planFiles });
    render(page());
    expect(await screen.findByRole("heading", { name: "Add your rooms" })).toBeInTheDocument();
    await waitFor(() => expect(useReading.getState().readerOn).toBe(false));
    expect(await screen.findByRole("button", { name: /Send my plans as they are/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /See your plan/ })).toBeInTheDocument();
  });
});

describe("the 'please check' sentence", () => {
  it("uses the reader's words as they are when they already ask", () => {
    expect(checkWords({ check: "Please check the island length" })).toEqual({ lead: "Please check the island length.", rest: "" });
    expect(checkWords({ check: "please check: the sink wall." })).toEqual({ lead: "Please check: the sink wall.", rest: "" });
  });
  it("puts 'Please check this size.' first otherwise", () => {
    expect(checkWords({ check: "the island length was hard to read" })).toEqual({ lead: "Please check this size.", rest: "The island length was hard to read." });
    expect(checkWords({ confidence: 0.3 })).toEqual({ lead: "Please check this size.", rest: "The plan was hard to read here." });
    expect(checkWords({ confidence: 0.9 })).toBeNull();
  });
  it("reads as one clean sentence on the room card", () => {
    const a: Area = { ...makeArea("kitchen"), check: "Please check the island length" };
    render(<AreaCard area={a} tag="K1" pagesReady={false} onEdit={() => {}} onRemove={() => {}} onShowPage={() => {}} />);
    expect(screen.getByText("Please check the island length.")).toBeInTheDocument();
    expect(screen.queryByText(/Please check this size\. the/i)).not.toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Please check this size\.\s*Please check/i);
  });
  it("the room drawing shows only the wall lengths, big enough to read", () => {
    const a = makeArea("kitchen");
    const { container } = render(<AreaCard area={a} tag="K1" pagesReady={false} onEdit={() => {}} onRemove={() => {}} onShowPage={() => {}} />);
    const words = [...container.querySelectorAll('svg[role="img"] text')];
    expect(words.map((t) => t.textContent)).toEqual(["12 ft", "9 ft"]);
    for (const t of words) expect(Number(t.getAttribute("font-size"))).toBeGreaterThanOrEqual(14);
  });
});

describe("read errors after a reload", () => {
  it("plans gone: asks for them again, no 'Try again' and no promise they come along", async () => {
    saved({
      step: "check",
      source: "upload",
      readStatus: "failed",
      readError: { busy: false, words: "We could not read these plans this time. That happens with some scans and very large sets." },
      planFiles: [{ name: "kitchen.pdf", size: 1200 }],
    });
    render(page());
    expect(await screen.findByRole("heading", { name: "We could not read these plans" })).toBeInTheDocument();
    expect(await screen.findByText("Please add your plans again")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
    expect(screen.queryByText(/still come with your request/)).not.toBeInTheDocument();
    // The heading is not said twice.
    expect(screen.getByText(/This happens with some scans/)).toBeInTheDocument();
  });

  it("busy before the reload: still busy after it, and 'busy' is said once", async () => {
    saved({
      step: "check",
      source: "upload",
      readStatus: "failed",
      readError: { busy: true, words: "Our plan reader is busy right now." },
      planFiles: [{ name: "kitchen.pdf", size: 1200 }],
    });
    render(page());
    expect(await screen.findByRole("heading", { name: "Our plan reader is busy" })).toBeInTheDocument();
    expect((document.querySelector("main")?.textContent?.match(/busy/gi) || []).length).toBe(1);
  });

  it("the reader's words never repeat the heading", () => {
    expect(readFailWords("We could not read these plans this time. That happens with some scans.")).toBe("This happens with some scans.");
    expect(readFailWords(null)).toMatch(/some scans/);
    expect(readFailWords("The connection dropped while we were reading. Your files are still here.")).toMatch(/^The connection dropped/);
  });
});

describe("shared computers", () => {
  it("forgets everything saved more than 7 days ago, contact details too", async () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        state: {
          step: "send",
          spec: { version: 1, areas: [makeArea("kitchen")] },
          contact: { ...EMPTY_CONTACT, name: "Ana", email: "ana@example.com", phone: "555", address: "11211" },
          savedAt: Date.now() - KEEP_SAVED_MS - 1000,
        },
        version: 1,
      }),
    );
    usePlanFlow.setState({ contact: { ...EMPTY_CONTACT } });
    await usePlanFlow.persist.rehydrate();
    expect(S().contact).toEqual(EMPTY_CONTACT);
    expect(S().spec.areas).toEqual([]);
    expect(S().step).toBe("plans");
    // Nothing personal is left on the device.
    expect(localStorage.getItem(STORAGE_KEY) || "").not.toMatch(/ana@example\.com|555|11211|Ana/);
  });

  it("keeps a fresh save, and an old one without a time is not trusted", () => {
    expect(isExpired({ step: "check", savedAt: Date.now() - 1000 })).toBe(false);
    expect(isExpired({ step: "check" })).toBe(true);
    expect(isExpired({ step: "check", savedAt: Date.now() - KEEP_SAVED_MS - 1 })).toBe(true);
    expect(isExpired(undefined)).toBe(false);
  });

  it("every save carries its time", () => {
    S().addArea("vanity");
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
    expect(typeof raw.state.savedAt).toBe("number");
  });

  it("starting over keeps only the name, never how to reach the person", () => {
    S().setContact({ name: "Ana Diaz", email: "ana@example.com", phone: "555 0100", address: "11211", notes: "x" });
    S().reset();
    expect(S().contact).toEqual({ ...EMPTY_CONTACT, name: "Ana Diaz" });
  });

  it("'Not you? Clear my details' on Send clears what was remembered", async () => {
    const k = makeArea("kitchen");
    saved({ step: "send", reached: 4, spec: { version: 1, areas: [k] }, contact: { ...EMPTY_CONTACT, name: "Ana", email: "ana@example.com", phone: "555", address: "11211" } });
    render(page());
    const link = await screen.findByRole("button", { name: "Not you? Clear my details" });
    act(() => link.click());
    expect(S().contact.email).toBe("");
    expect(S().contact.name).toBe("");
    expect(S().contact.address).toBe("");
    expect(screen.queryByRole("button", { name: "Not you? Clear my details" })).not.toBeInTheDocument();
  });

  it("clearing kept plans never throws without storage", async () => {
    await expect(purgeOldFiles({ keepNone: true })).resolves.toBe(0);
  });
});

describe("home or business", () => {
  it("is the first question when typing sizes, and sets the project", async () => {
    render(page());
    fireEvent.click(screen.getByRole("button", { name: "Type my sizes" }));
    expect(await screen.findByText(PROJECT_QUESTION)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: /Business/ }));
    expect((S().spec as FlowSpec).projectType).toBe("business");
    fireEvent.click(screen.getByRole("button", { name: /^Kitchen/ }));
    await waitFor(() => expect(S().step).toBe("check"));
  });

  it("is asked on Check too", async () => {
    S().addArea("kitchen");
    saved({ step: "check", source: "typed", spec: S().spec });
    render(page());
    expect(await screen.findByText(PROJECT_QUESTION)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: /^Home/ }));
    expect((S().spec as FlowSpec).projectType).toBe("home");
  });

  it("business jobs show the hand-priced words, not a range", () => {
    const price: CustomerPrice = { areas: [], total: { low: 9000, high: 11000, mid: 10000 } };
    const spec = { ...S().spec, projectType: "business" } as FlowSpec;
    expect(withHandPricing(spec, price)?.handPriced?.reason).toBe(BUSINESS_REASON);
    expect(withHandPricing({ ...spec, projectType: "home" } as FlowSpec, price)?.handPriced).toBeUndefined();
    // A reason from pricing (a big job) stays.
    expect(withHandPricing(spec, { ...price, handPriced: { reason: "Big." } })?.handPriced?.reason).toBe("Big.");
  });

  it("starts answered when the plans say it, and the person's own answer wins", () => {
    S().loadRead({ pages: [], areas: [], notes: [], model: "", projectType: "business" } as never);
    expect((S().spec as FlowSpec).projectType).toBe("business");
    S().reset();
    S().setProjectType("home");
    S().loadRead({ pages: [], areas: [], notes: [], model: "", projectType: "business" } as never);
    expect((S().spec as FlowSpec).projectType).toBe("home");
  });
});

describe("how many of these", () => {
  it("asks only for kitchens, vanities and closets, with the number only after 'More than one'", () => {
    let area: Area = makeArea("vanity");
    const { rerender } = render(<AreaEditor area={area} onChange={(a) => (area = a)} drawing={false} />);
    expect(screen.getByText("How many of these?")).toBeInTheDocument();
    expect(screen.queryByText("How many?")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: /More than one/ }));
    expect((area as Area & { count?: number }).count).toBe(2);
    rerender(<AreaEditor area={area} onChange={(a) => (area = a)} drawing={false} />);
    expect(screen.getByText("How many?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "More: How many?" }));
    expect((area as Area & { count?: number }).count).toBe(3);
    expect(areaSummary(area)).toMatch(/3 of these\.$/);
    fireEvent.click(screen.getByRole("radio", { name: /Just one/ }));
    expect((area as Area & { count?: number }).count).toBeUndefined();
  });

  it("is not asked for paneling", () => {
    render(<AreaEditor area={makeArea("paneling")} onChange={() => {}} drawing={false} />);
    expect(screen.queryByText("How many of these?")).not.toBeInTheDocument();
  });
});

describe("limits known before sending", () => {
  it("six designs in the hour: the next is refused at once, with our email", async () => {
    const now = Date.now();
    for (let i = 0; i < SENDS_PER_HOUR; i++) noteSent(now - i * 1000);
    expect(knownLimit(now)?.code).toBe("too-many-tries");
    const progress = vi.fn();
    const t0 = Date.now();
    const err = await sendDesign(S().spec, { ...EMPTY_CONTACT }, { hp: "", elapsedMs: 9999 }, progress).catch((e) => e);
    expect(err).toBeInstanceOf(SendLimitError);
    expect(Date.now() - t0).toBeLessThan(200);
    expect(progress).not.toHaveBeenCalled();
    expect(sendErrorWords(err)).toMatch(/this internet connection in the last hour.*orders@greencabinetsny\.com/);
    // An hour later it is the server's call again.
    expect(knownLimit(now + 61 * 60 * 1000)).toBeNull();
  });

  it("ten designs in a day from this connection: refused at once with the day's words", () => {
    const now = Date.now();
    for (let i = 0; i < 10; i++) noteSent(now - (i + 1) * 2 * 60 * 60 * 1000);
    expect(knownLimit(now)).toMatchObject({ code: "too-many-tries" });
    expect(knownLimit(now)?.words).toMatch(/today.*orders@greencabinetsny\.com/);
  });

  it("the server's own words for a connection limit are kept, with nothing lost", () => {
    const msg = "We have received several designs from this internet connection in the last hour. Please try again a little later, or write to us at orders@greencabinetsny.com.";
    expect(sendErrorWords({ code: "too-many-tries", status: 429, message: msg })).toBe(`${msg} Nothing is lost.`);
    noteRefused("too-many-tries", Date.now(), msg);
    expect(knownLimit()?.words).toBe(`${msg} Nothing is lost.`);
    expect(sendErrorWords({ code: "no-plans", status: 409, message: "x" })).toMatch(/did not reach us/);
  });

  it("a 'not now' from the server is remembered for a little while", () => {
    const now = Date.now();
    noteRefused("busy-today", now);
    expect(knownLimit(now + 60_000)?.code).toBe("busy-today");
    expect(knownLimit(now + 31 * 60_000)).toBeNull();
    noteRefused("something-else", now);
    expect(sendErrorWords({ code: "busy-today", status: 429 })).toMatch(/tomorrow, or email your plans to orders@greencabinetsny\.com/);
    expect(sendErrorWords({ status: 429, message: "Slow down" })).toMatch(/orders@greencabinetsny\.com/);
  });
});

describe("after sending on a very busy day", () => {
  it("says we have the design and will email, never 'check your email'", () => {
    usePlanFlow.setState({ sent: { id: "q1", firstName: "Ana", at: Date.now(), areas: [], email: "ana@example.com", receiptLimited: true, receiptReason: "daily-cap" } });
    render(<SentScreen focus={false} />);
    expect(screen.getByText("We have your design.")).toBeInTheDocument();
    expect(screen.getByText(/We will email you within 1 business day\./)).toBeInTheDocument();
    expect(screen.queryByText(/Check your email/)).not.toBeInTheDocument();
  });
});

describe("Back after opening the flow fresh in the middle", () => {
  it("puts the steps before behind it, so Back goes to the step before", () => {
    window.history.replaceState(null, "");
    S().addArea("kitchen");
    S().goTo("check");
    S().goTo("materials");
    const goTo = vi.fn((s) => S().goTo(s));
    renderHook(() => useFlowHistory("materials", goTo, () => S().step, true, () => ["plans", "check"]));
    expect((history.state as { pmp?: { step: string; depth: number } }).pmp).toMatchObject({ step: "materials", depth: 2 });
    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate", { state: { pmp: { step: "check", depth: 1 } } }));
    });
    expect(S().step).toBe("check");
  });

  it("a reload keeps the entries it had", () => {
    window.history.replaceState({ pmp: { step: "design", depth: 3 } }, "");
    S().addArea("kitchen");
    S().goTo("design");
    const stepsBefore = vi.fn(() => ["plans", "check", "materials"] as const);
    renderHook(() => useFlowHistory("design", vi.fn(), () => S().step, true, () => [...stepsBefore()]));
    expect((history.state as { pmp?: { step: string; depth: number } }).pmp).toMatchObject({ step: "design", depth: 3 });
    expect(stepsBefore).not.toHaveBeenCalled();
  });
});
