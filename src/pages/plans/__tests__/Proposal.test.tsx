import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HelmetProvider } from "react-helmet-async";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { SPEC, customerView } from "./fixtures";

vi.mock("@/lib/plans/api", async (orig) => ({ ...(await orig<typeof import("@/lib/plans/api")>()), getQuote: vi.fn() }));
import * as api from "@/lib/plans/api";
import Proposal from "../Proposal";

const get = vi.mocked(api.getQuote);
const ID = "8b7f3a52-4c1d-4e9a-9b7e-2f1c0d9a6e11";
const PATH = `/price-my-plans/p/${ID}`;

function open(url = `${PATH}#k=view-token`) {
  return render(
    <HelmetProvider>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="/price-my-plans/p/:id" element={<Proposal />} />
        </Routes>
      </MemoryRouter>
    </HelmetProvider>,
  );
}

describe("Proposal page", () => {
  beforeEach(() => {
    get.mockReset();
    sessionStorage.clear();
    window.history.replaceState(null, "", "/");
  });
  afterEach(() => {
    window.history.replaceState(null, "", "/");
  });

  it("shows a loading state, then the estimate with every room", async () => {
    let resolve!: (v: unknown) => void;
    get.mockReturnValue(new Promise((r) => (resolve = r)) as never);
    open();
    expect(screen.getByText("Opening your design")).toBeInTheDocument();
    expect(get).toHaveBeenCalledWith(ID, "view-token");

    const view = customerView();
    resolve(view);
    expect(await screen.findByRole("heading", { level: 1, name: "Your design" })).toBeInTheDocument();
    expect(screen.getByText("Prepared for Sarah")).toBeInTheDocument();
    const range = screen.getByTestId("estimate-range");
    expect(range.textContent).toContain(`$${view.customerPrice.total.low.toLocaleString("en-US")}`);
    expect(range.textContent).toContain(`$${view.customerPrice.total.high.toLocaleString("en-US")}`);
    expect(screen.getByText("Final price within 1 business day")).toBeInTheDocument();
    for (const a of view.spec.areas) expect(screen.getByRole("heading", { level: 2, name: a.name })).toBeInTheDocument();
    // Materials in plain words with the supplier
    expect(screen.getAllByText("Sheer Beauty").length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Tafisa/).length).toBeGreaterThan(0);
    // Added items show their price, never a cost
    expect(screen.getAllByText("Panel-ready fridge front").length).toBeGreaterThan(0);
    expect(screen.queryByText(/\$600\b/)).not.toBeInTheDocument();
    // The one next step is booking the measure, by text, with no personal names
    const book = screen.getAllByRole("link", { name: /Book your measure/ });
    expect(book.length).toBeGreaterThan(0);
    for (const b of book) expect(b).toHaveAttribute("href", expect.stringMatching(/^sms:\+1\d{10}\?&body=/));
    expect(screen.queryByTestId("final-price")).not.toBeInTheDocument();
  });

  it("speaks plainly: no guideline scores, no decimal feet, the flow's not-included list", async () => {
    get.mockResolvedValue(customerView() as never);
    const { container } = open();
    await screen.findByTestId("estimate-range");
    const text = container.textContent || "";
    expect(text).not.toMatch(/NKBA/);
    expect(text).not.toMatch(/\d+\.\d+\s*(ft|,)/);
    expect(text).not.toMatch(/—/);
    const notIncluded = screen.getByRole("heading", { name: "Not included" }).parentElement!;
    for (const t of ["Appliances", "Sinks and faucets", "Plumbing and gas hookups", "Electrical", "Permits", "Removing old cabinets"]) expect(within(notIncluded).getByText(t)).toBeInTheDocument();
    // Positive layout notes only
    expect(screen.getByRole("heading", { name: "Planned with care" })).toBeInTheDocument();
  });

  it("draws in plain words for the customer, never shop codes", async () => {
    get.mockResolvedValue(customerView() as never);
    open();
    await screen.findByTestId("estimate-range");
    const drawings = screen.getAllByRole("img", { name: /drawing$/ }) as HTMLImageElement[];
    expect(drawings.length).toBeGreaterThan(0);
    const all = drawings.map((d) => decodeURIComponent(d.src)).join(" ");
    expect(all).not.toMatch(/\b(SB|DB|LS|TP|WBC|W)\d{2,}/);
    expect(all).not.toMatch(/Numbers in a code are inches/);
    expect(all).toMatch(/Sink/);
  });

  it("says home or business, and how many of a room", async () => {
    const spec = { ...SPEC, projectType: "business" as const, areas: SPEC.areas.map((a) => (a.id === "powder" ? { ...a, name: "Guest room vanity", count: 8 } : a)) };
    get.mockResolvedValue(customerView({ spec }) as never);
    open();
    await screen.findByTestId("estimate-range");
    expect(screen.getByTestId("project-type")).toHaveTextContent("Business project");
    expect(screen.getAllByText("\u00d7 8").length).toBeGreaterThan(0);
    expect(screen.getByText("8 of these, all the same")).toBeInTheDocument();
    expect(screen.getByText(/A kitchen, 9 vanities and a closet/)).toBeInTheDocument();
  });

  it("takes the token out of the address bar and keeps it for a reload", async () => {
    get.mockResolvedValue(customerView() as never);
    window.history.replaceState(null, "", `${PATH}#k=view-token`);
    const first = open();
    await screen.findByTestId("estimate-range");
    expect(window.location.hash).toBe("");
    expect(window.location.href).not.toContain("view-token");
    expect(window.location.pathname).toBe(PATH);
    first.unmount();

    // Reload: the URL has no token any more, the tab remembers it
    open(PATH);
    await screen.findByTestId("estimate-range");
    expect(get).toHaveBeenLastCalledWith(ID, "view-token");
  });

  it("still opens old links with ?k=", async () => {
    get.mockResolvedValue(customerView() as never);
    window.history.replaceState(null, "", `${PATH}?k=old-token`);
    open(`${PATH}?k=old-token`);
    await screen.findByTestId("estimate-range");
    expect(get).toHaveBeenCalledWith(ID, "old-token");
    expect(window.location.search).toBe("");
  });

  it("is never indexed and keeps the token out of Referer headers", async () => {
    get.mockResolvedValue(customerView() as never);
    open();
    await screen.findByTestId("estimate-range");
    await waitFor(() => expect(document.querySelector('meta[name="robots"]')).toHaveAttribute("content", "noindex,nofollow"));
    expect(document.querySelector('meta[name="referrer"]')).toHaveAttribute("content", "no-referrer");
  });

  it("shows the final price, the payment schedule and the note once sent", async () => {
    get.mockResolvedValue(customerView({ final: true }) as never);
    open();
    expect(await screen.findByTestId("final-price")).toHaveTextContent("$48,500");
    expect(screen.getByText(/We can measure the week of December 7/)).toBeInTheDocument();
    const payment = screen.getByRole("heading", { name: "How payment works" }).parentElement!;
    expect(within(payment).getByText("$24,250")).toBeInTheDocument();
    expect(within(payment).getByText("50%")).toBeInTheDocument();
    expect(screen.queryByTestId("estimate-range")).not.toBeInTheDocument();
    expect(screen.getByText("This price holds for 30 days.")).toBeInTheDocument();
    // Save as PDF once (the top bar), the brass button books the measure
    expect(screen.getAllByRole("button", { name: /Save as PDF/ })).toHaveLength(1);
    expect(screen.getAllByRole("link", { name: /Book your measure/ })[0]).toHaveClass("lux-btn");
  });

  it("takes a paid design fee off the final price, and lets a monthly member manage the plan", async () => {
    const v = customerView({ final: true }) as unknown as { final: { price: number; credit?: number }; payment?: unknown };
    v.final.credit = 29;
    v.payment = { waiting: false, paid: "design", credit: 29, monthly: false };
    get.mockResolvedValue(v as never);
    const { unmount } = open();
    expect(await screen.findByTestId("design-credit")).toHaveTextContent("Your $29 design fee comes off: you pay $48,471.");
    expect(screen.queryByRole("button", { name: /monthly plan/i })).not.toBeInTheDocument();
    unmount();

    get.mockResolvedValue({ ...(customerView({ final: true }) as object), payment: { waiting: false, paid: "monthly", credit: 0, monthly: true } } as never);
    open();
    await screen.findByTestId("final-price");
    expect(screen.queryByTestId("design-credit")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Your monthly plan" })).toBeInTheDocument();
  });

  it("Save as PDF prints the page", async () => {
    get.mockResolvedValue(customerView({ final: true }) as never);
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    open();
    await screen.findByTestId("final-price");
    await userEvent.click(screen.getByRole("button", { name: /Save as PDF/ }));
    await waitFor(() => expect(print).toHaveBeenCalled(), { timeout: 4000 });
  });

  it("says we price it by hand instead of showing a range", async () => {
    get.mockResolvedValue(customerView({ hand: true }) as never);
    const { container } = open();
    expect(await screen.findByTestId("hand-priced")).toHaveTextContent("Priced by hand");
    expect(screen.getAllByText("We price projects this size by hand. You will hear from us within 1 business day.").length).toBeGreaterThan(0);
    expect(screen.queryByTestId("estimate-range")).not.toBeInTheDocument();
    // No room ranges; only the added item keeps its own price
    expect((container.textContent || "").match(/\$[\d,]+ to \$[\d,]+/)).toBeNull();
  });

  it("shows room ranges when the server leaves out mid", async () => {
    get.mockResolvedValue(customerView({ noMid: true }) as never);
    const { container } = open();
    await screen.findByTestId("estimate-range");
    const text = container.textContent || "";
    expect(text).not.toMatch(/NaN/);
    expect(text.match(/\$[\d,]+ to \$[\d,]+/g)!.length).toBeGreaterThan(4);
  });

  it("says the link is not valid for a wrong token, and shows nothing else", async () => {
    get.mockRejectedValue(new api.PlanApiError("We could not find that design. Please check the link.", 404));
    open();
    expect(await screen.findByRole("heading", { name: "This link is not valid" })).toBeInTheDocument();
    expect(screen.queryByText(/\$\d/)).not.toBeInTheDocument();
    expect(sessionStorage.length).toBe(0);
  });

  it("says the link has expired in plain words", async () => {
    get.mockRejectedValue(Object.assign(new api.PlanApiError("This link has expired.", 410), { code: "expired" }));
    open();
    expect(await screen.findByRole("heading", { name: "This link has expired" })).toBeInTheDocument();
    expect(screen.getByText(/we will send you a fresh link/)).toBeInTheDocument();
  });

  it("does not call the server without a token", async () => {
    open(PATH);
    expect(await screen.findByRole("heading", { name: "This link is not valid" })).toBeInTheDocument();
    expect(get).not.toHaveBeenCalled();
  });

  it("offers a retry when the network fails", async () => {
    get.mockRejectedValueOnce(new api.PlanApiError("We could not reach Green Cabinets.", 0)).mockResolvedValueOnce(customerView() as never);
    open();
    expect(await screen.findByRole("heading", { name: "We could not open this page" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByTestId("estimate-range")).toBeInTheDocument();
  });
});
