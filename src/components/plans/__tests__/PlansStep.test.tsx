import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { HelmetProvider } from "react-helmet-async";
import { renderToString } from "react-dom/server";
import PriceMyPlans from "@/pages/plans/PriceMyPlans";
import { usePlanFiles, usePlanFlow } from "@/lib/plans/store";
import { skippedWords } from "../PlansStep";

beforeAll(() => {
  // jsdom has no matchMedia or ResizeObserver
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

beforeEach(() => {
  // The reader's on/off question never leaves the test.
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ reading: true }), { status: 200 })));
  usePlanFlow.getState().reset();
  usePlanFiles.getState().clear();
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

describe("Price my plans, first step", () => {
  it("server-renders the crawlable intro, the first step and the FAQ", () => {
    const html = renderToString(page());
    expect(html).toContain("See your kitchen and its price");
    expect(html).toContain("I know my sizes.");
    expect(html).toContain("Type my sizes");
    expect(html).toContain("I have plans.");
    expect(html).toContain("Choose files");
    expect(html).toContain("How it works");
    expect(html).toContain("Is the price on screen final?");
    // The words people read or hear, not the class names.
    expect(html.replace(/ class="[^"]*"/g, "")).not.toMatch(/—|linear feet|TFL|decor/i);
  });

  it("shows two ways in, sizes first, and one bright button", () => {
    const { container } = render(page());
    expect(screen.getByRole("heading", { level: 1, name: "See your kitchen and its price" })).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { level: 3 }).slice(0, 2).map((h) => h.textContent)).toEqual(["I know my sizes.", "I have plans."]);
    expect(screen.getByRole("button", { name: "Type my sizes" })).toHaveClass("lux-btn");
    expect(container.querySelectorAll("main .lux-btn")).toHaveLength(1);
    expect(screen.getByLabelText("Choose files")).toHaveAttribute("type", "file");
    expect(screen.getByText("Free, no obligation")).toBeInTheDocument();
    expect(screen.getByText("Your plans are private")).toBeInTheDocument();
    const steps = screen.getByRole("navigation", { name: "Steps" });
    expect(within(steps).getAllByRole("listitem")).toHaveLength(5);
    expect(within(steps).getByText("Start").closest("li")).toHaveAttribute("aria-current", "step");
  });

  it("lists added files with a Read my plans button", async () => {
    const { container } = render(page());
    const input = container.querySelector<HTMLInputElement>('input[type="file"][multiple]')!;
    const file = new File(["%PDF-1.4"], "kitchen-plan.pdf", { type: "application/pdf" });
    fireEvent.change(input, { target: { files: [file] } });
    expect(await screen.findByText("kitchen-plan.pdf")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Read my plans" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove kitchen-plan.pdf" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remove kitchen-plan.pdf" }));
    await waitFor(() => expect(screen.queryByText("kitchen-plan.pdf")).not.toBeInTheDocument());
  });

  it("Type my sizes adds a room and opens its sizes", async () => {
    render(page());
    fireEvent.click(screen.getByRole("button", { name: "Type my sizes" }));
    fireEvent.click(await screen.findByRole("button", { name: /^Kitchen/ }));
    await waitFor(() => expect(usePlanFlow.getState().step).toBe("check"));
    expect(usePlanFlow.getState().spec.areas.map((a) => a.kind)).toEqual(["kitchen"]);
    expect(await screen.findByText("Shape of the cabinets")).toBeInTheDocument();
  });

  it("answers a tap on Type my sizes made before the page was awake", async () => {
    window.history.replaceState(null, "", "/price-my-plans#type-sizes");
    render(page());
    expect(await screen.findByRole("button", { name: /^Kitchen/ })).toBeInTheDocument();
    expect(window.location.hash).toBe("");
  });

  it("says what was wrong with a file, never that it is too big when it is the wrong kind", () => {
    const file = (name: string, type: string, size = 10) => Object.defineProperty(new File(["x"], name, { type }), "size", { value: size });
    const big = 2000 * 1024 * 1024;
    expect(skippedWords([file("a.pdf", "application/pdf")], 1)).toBeNull();
    expect(skippedWords([file("kitchen.dwg", "")], 0)).toBe("We could not add that file. Please send a PDF, JPG or PNG, or email it to orders@greencabinetsny.com.");
    expect(skippedWords([file("a.pdf", "application/pdf"), file("kitchen.dwg", "")], 1)).toContain("We could not add kitchen.dwg.");
    expect(skippedWords([file("a.pdf", "application/pdf", big)], 0)).toMatch(/It is over \d+ MB/);
  });
});
