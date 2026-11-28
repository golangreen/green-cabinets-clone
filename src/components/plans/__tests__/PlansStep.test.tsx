import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { HelmetProvider } from "react-helmet-async";
import { renderToString } from "react-dom/server";
import PriceMyPlans from "@/pages/plans/PriceMyPlans";
import { usePlanFiles, usePlanFlow } from "@/lib/plans/store";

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
    expect(html).toContain("Get a price from your plans");
    expect(html).toContain("Add your plans");
    expect(html).toContain("Choose files");
    expect(html).toContain("Type your sizes");
    expect(html).toContain("How it works");
    expect(html).toContain("Is the price on screen final?");
    expect(html).not.toMatch(/—|linear feet|TFL|decor/i);
  });

  it("shows one clear way in, plus typing sizes", () => {
    render(page());
    expect(screen.getByRole("heading", { level: 1, name: "Get a price from your plans" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Add your plans" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Choose files" })).toBeInTheDocument();
    expect(screen.getByText("Free, no obligation")).toBeInTheDocument();
    expect(screen.getByText("Your plans are private")).toBeInTheDocument();
    const steps = screen.getByRole("navigation", { name: "Steps" });
    expect(within(steps).getAllByRole("listitem")).toHaveLength(5);
    expect(within(steps).getByText("Plans").closest("li")).toHaveAttribute("aria-current", "step");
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

  it("Type your sizes adds a room and opens its sizes", async () => {
    render(page());
    fireEvent.click(screen.getByRole("button", { name: "Type your sizes" }));
    fireEvent.click(await screen.findByRole("button", { name: /^Kitchen/ }));
    await waitFor(() => expect(usePlanFlow.getState().step).toBe("check"));
    expect(usePlanFlow.getState().spec.areas.map((a) => a.kind)).toEqual(["kitchen"]);
    expect(await screen.findByText("Shape of the cabinets")).toBeInTheDocument();
  });
});
