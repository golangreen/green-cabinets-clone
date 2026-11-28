import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HelmetProvider } from "react-helmet-async";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { roundPrice } from "@plans/sell.ts";
import { customerRoomPrices } from "@/components/plans/ProposalFormat";
import { SPEC, customerView, reviewView } from "./fixtures";

vi.mock("@/lib/plans/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/plans/api")>()),
  reviewQuote: vi.fn(),
  repriceQuote: vi.fn(),
  sendFinal: vi.fn(),
  setQuoteStatus: vi.fn(),
  renderPhoto: vi.fn(),
}));
import * as api from "@/lib/plans/api";
import Review from "../Review";

const review = vi.mocked(api.reviewQuote);
const reprice = vi.mocked(api.repriceQuote);
const sendFinal = vi.mocked(api.sendFinal);
const setStatus = vi.mocked(api.setQuoteStatus);
const renderPhoto = vi.mocked(api.renderPhoto);

const ID = "8b7f3a52-4c1d-4e9a-9b7e-2f1c0d9a6e11";
const PATH = `/price-my-plans/review/${ID}`;
function open(url = `${PATH}#k=admin-token`) {
  return render(
    <HelmetProvider>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="/price-my-plans/review/:id" element={<Review />} />
        </Routes>
      </MemoryRouter>
    </HelmetProvider>,
  );
}
const finalInput = () => screen.getByRole("textbox", { name: /Final price in dollars/ });
const usd = (v: number) => `$${Math.round(v).toLocaleString("en-US")}`;

describe("Review page", () => {
  beforeEach(() => {
    for (const f of [review, reprice, sendFinal, setStatus, renderPhoto]) f.mockReset();
    sessionStorage.clear();
    window.history.replaceState(null, "", "/");
  });
  afterEach(() => {
    window.history.replaceState(null, "", "/");
  });

  it("loads the lead: contact, flags, the price box and the cost table", async () => {
    const data = reviewView();
    review.mockResolvedValue(data as never);
    open();
    expect(screen.getByText("Opening the review")).toBeInTheDocument();
    expect(await screen.findByRole("heading", { level: 1, name: "Sarah Chen" })).toBeInTheDocument();
    expect(review).toHaveBeenCalledWith(ID, "admin-token");

    expect(screen.getByRole("link", { name: "(347) 555-0142" })).toHaveAttribute("href", "tel:3475550142");
    expect(screen.getByRole("link", { name: /delivered@resend.dev/ })).toHaveAttribute("href", "mailto:delivered@resend.dev");
    expect(screen.getByText("Homeowner")).toBeInTheDocument();
    expect(screen.getByText("In the next 3 months")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Look at these first" })).toBeInTheDocument();

    // Status is plain text (not buttons), the current one marked
    const chips = screen.getByRole("list", { name: "Status" });
    expect(within(chips).getByText("New")).toHaveAttribute("aria-current", "true");
    expect(within(chips).queryAllByRole("button")).toHaveLength(0);

    // Final price prefilled with the computed sell, rounded
    expect(finalInput()).toHaveValue(roundPrice(data.pricing.totals.sell).toLocaleString("en-US"));
    // Cost table: grouped by room with a totals row
    const table = screen.getByRole("heading", { name: "Cost report" }).closest("section")!;
    for (const a of data.spec.areas) expect(within(table).getAllByText(a.name).length).toBeGreaterThan(0);
    expect(within(table).getByText("Total")).toBeInTheDocument();
    expect(within(table).getByText(/Floor, zero profit/)).toBeInTheDocument();
    await waitFor(() => expect(document.querySelector('meta[name="robots"]')).toHaveAttribute("content", "noindex,nofollow"));
  });

  it("takes the token out of the address bar", async () => {
    review.mockResolvedValue(reviewView() as never);
    window.history.replaceState(null, "", `${PATH}#k=admin-token`);
    open();
    await screen.findByRole("heading", { level: 1, name: "Sarah Chen" });
    expect(window.location.href).not.toContain("admin-token");
    expect(window.location.pathname).toBe(PATH);
  });

  it("room prices add up to the computed sell, with the delivery and design line", async () => {
    const data = reviewView();
    review.mockResolvedValue(data as never);
    open();
    await screen.findByRole("heading", { level: 1, name: "Sarah Chen" });
    const box = screen.getByRole("heading", { name: "How the price adds up" }).closest("section")!;
    expect(within(box).getByText("Delivery and design")).toBeInTheDocument();
    expect(within(box).getByText("Added items")).toBeInTheDocument();
    const rows = within(box).getAllByRole("row");
    const amounts = rows.slice(0, -1).map((r) => Number(r.lastElementChild!.textContent!.replace(/[^0-9.-]/g, "")));
    const total = Number(rows[rows.length - 1].lastElementChild!.textContent!.replace(/[^0-9.-]/g, ""));
    expect(total).toBe(Math.round(data.pricing.totals.sell));
    expect(Math.abs(amounts.reduce((s, v) => s + v, 0) - total)).toBeLessThanOrEqual(rows.length);
    // Each room shows what the customer sees for it
    expect(screen.getAllByText("Customer sees").length).toBe(data.spec.areas.length);
  });

  it("warns when the final price is below the floor", async () => {
    review.mockResolvedValue(reviewView() as never);
    open();
    await screen.findByRole("heading", { level: 1, name: "Sarah Chen" });
    await userEvent.clear(finalInput());
    await userEvent.type(finalInput(), "1000");
    expect(screen.getByRole("alert")).toHaveTextContent(/below your floor/);
  });

  it("sends the final price after the confirm dialog", async () => {
    const data = reviewView();
    review.mockResolvedValue(data as never);
    sendFinal.mockResolvedValue({ ...reviewView({ final: true }), emailed: true } as never);
    open();
    await screen.findByRole("heading", { level: 1, name: "Sarah Chen" });
    await userEvent.clear(finalInput());
    await userEvent.type(finalInput(), "48,500");
    await userEvent.type(screen.getByRole("textbox", { name: /Note to the customer/ }), "See you soon.");
    await userEvent.click(screen.getByRole("button", { name: "Send final price" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText("Send $48,500 to Sarah?")).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Send it" }));
    await waitFor(() => expect(sendFinal).toHaveBeenCalledWith(ID, "admin-token", { price: 48500, schedule: "homeowner", note: "See you soon." }));
    expect(await screen.findByText(/Sending again replaces it/)).toBeInTheDocument();
  });

  it("the phone bar's Send opens the same confirmation", async () => {
    const data = reviewView();
    review.mockResolvedValue(data as never);
    open();
    await screen.findByRole("heading", { level: 1, name: "Sarah Chen" });
    const price = usd(roundPrice(data.pricing.totals.sell));
    await userEvent.click(screen.getByRole("button", { name: `Send ${price}` }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText(`Send ${price} to Sarah?`)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Not yet" }));
    expect(sendFinal).not.toHaveBeenCalled();
  });

  it("prices edits on its own a moment after the last change", async () => {
    const data = reviewView();
    review.mockResolvedValue(data as never);
    reprice.mockResolvedValue(data as never);
    open();
    await screen.findByRole("heading", { level: 1, name: "Sarah Chen" });
    expect(screen.queryByRole("button", { name: "Recalculate" })).not.toBeInTheDocument();
    const name = screen.getAllByRole("textbox", { name: "Room name" })[0];
    await userEvent.type(name, " and pantry");
    expect(screen.getByRole("button", { name: "Send final price" })).toBeDisabled();
    expect(screen.getAllByText(/Updating the prices/).length).toBeGreaterThan(0);
    await waitFor(() => expect(reprice).toHaveBeenCalledTimes(1), { timeout: 3000 });
    const spec = reprice.mock.calls[0][2];
    expect(spec.areas[0].name).toBe("Kitchen and pantry");
    await waitFor(() => expect(screen.getByRole("button", { name: "Send final price" })).toBeEnabled());
    // The owner's text stays as typed
    expect(screen.getAllByRole("textbox", { name: "Room name" })[0]).toHaveValue("Kitchen and pantry");
  });

  it("shows why prices could not update, and tries again", async () => {
    const data = reviewView();
    review.mockResolvedValue(data as never);
    reprice.mockRejectedValueOnce(new api.PlanApiError("Please check the sizes and try again.", 400)).mockResolvedValueOnce(data as never);
    open();
    await screen.findByRole("heading", { level: 1, name: "Sarah Chen" });
    await userEvent.type(screen.getAllByRole("textbox", { name: "Room name" })[0], "!");
    expect(await screen.findByText("Please check the sizes and try again.", {}, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send final price" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Send final price" })).toBeEnabled());
  });

  it("shows the plan next to Edit sizes", async () => {
    review.mockResolvedValue(reviewView() as never);
    open();
    await screen.findByRole("heading", { level: 1, name: "Sarah Chen" });
    await userEvent.click(screen.getAllByRole("button", { name: /Edit sizes/ })[0]);
    expect(screen.getByText(/On the customer.s plan/)).toBeInTheDocument();
  });

  it("shows a sent quote with its final price, and marks it won", async () => {
    review.mockResolvedValue(reviewView({ final: true }) as never);
    setStatus.mockResolvedValue({ ok: true, status: "won" } as never);
    open();
    await screen.findByRole("heading", { level: 1, name: "Sarah Chen" });
    expect(finalInput()).toHaveValue("48,500");
    expect(screen.getByText(/Sent \$48,500/)).toBeInTheDocument();
    expect(within(screen.getByRole("list", { name: "Status" })).getByText("Sent")).toHaveAttribute("aria-current", "true");
    await userEvent.click(screen.getByRole("button", { name: /Won/ }));
    await waitFor(() => expect(setStatus).toHaveBeenCalledWith(ID, "admin-token", "won"));
    await waitFor(() => expect(within(screen.getByRole("list", { name: "Status" })).getByText("Won")).toHaveAttribute("aria-current", "true"));
    // A sent price is never taken off the customer's page by going back to New
    expect(screen.queryByRole("button", { name: /^New$/ })).not.toBeInTheDocument();
  });

  it("'Customer sees' matches the customer's page to the dollar", async () => {
    // The customer's page splits the final price over mids rounded to hundreds; the owner gets exact mids.
    const owner = reviewView({ final: true });
    review.mockResolvedValue(owner as never);
    open();
    await screen.findByRole("heading", { level: 1, name: "Sarah Chen" });
    const customer = customerView({ final: true });
    const extras = customer.spec.extras.reduce((s, x) => s + x.price, 0);
    const page = customerRoomPrices(customer.customerPrice, extras, customer.final!.price);
    const sees = screen.getAllByText("Customer sees").map((dt) => dt.nextElementSibling!.textContent);
    expect(sees).toEqual(SPEC.areas.map((a) => page.get(a.id)));
  });

  it("after a price went out: a quiet 'Send again' until something changes", async () => {
    review.mockResolvedValue(reviewView({ final: true }) as never);
    open();
    await screen.findByRole("heading", { level: 1, name: "Sarah Chen" });
    const again = screen.getAllByRole("button", { name: "Send again" });
    expect(again).toHaveLength(2); // the price box and the phone bar
    for (const b of again) expect(b).toHaveClass("lux-btn-ghost");
    expect(screen.getByText(/Sending again replaces it/)).toBeInTheDocument();

    await userEvent.clear(finalInput());
    await userEvent.type(finalInput(), "49,000");
    expect(screen.getByRole("button", { name: "Send the new price" })).toHaveClass("lux-btn");
    expect(screen.getByRole("button", { name: "Send $49,000" })).toHaveClass("lux-btn");
    expect(screen.getByText("Not sent yet")).toBeInTheDocument();
    expect(screen.getByText(/Your changes are not sent yet/)).toBeInTheDocument();
  });

  it("says when changes are not sent yet, and what the customer still sees", async () => {
    const data = reviewView({ final: true, draft: true });
    review.mockResolvedValue(data as never);
    reprice.mockResolvedValue(reviewView({ final: true }) as never);
    open();
    await screen.findByRole("heading", { level: 1, name: "Sarah Chen" });
    expect(screen.getByRole("heading", { name: "Changes not sent yet" })).toBeInTheDocument();
    expect(screen.getAllByText(/Sarah's page still shows the \$48,500 price sent November 28, 2026/).length).toBeGreaterThan(0);
    // The new room is not on their page; the rooms say what they become once sent
    expect(screen.getByText("Not on their page yet")).toBeInTheDocument();
    expect(screen.getAllByText("After you send").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Send the changes" })).toHaveClass("lux-btn");

    // Undo all changes goes back to the customer's design (the server drops the draft)
    await userEvent.click(screen.getByRole("button", { name: /Undo all changes/ }));
    await userEvent.click(screen.getAllByRole("button", { name: /Undo all changes/ }).at(-1)!);
    await waitFor(() => expect(reprice).toHaveBeenCalledTimes(1), { timeout: 3000 });
    expect(reprice.mock.calls[0][2].areas.map((a) => a.id)).toEqual(SPEC.areas.map((a) => a.id));
    await waitFor(() => expect(screen.queryByRole("heading", { name: "Changes not sent yet" })).not.toBeInTheDocument());
  });

  it("says when the customer paid a design fee, and builds the schedule on what is left", async () => {
    const data = { ...reviewView(), payment: { waiting: false, paid: "design", credit: 29, monthly: false } };
    review.mockResolvedValue(data as never);
    open();
    const note = await screen.findByTestId("paid-with");
    expect(note).toHaveTextContent(/Design fee paid: \$29\. It comes off what they pay, so the schedule below is on \$[\d,]+\./);
  });

  it("shows installation in feet, no shop hours, and one quantity per line", async () => {
    const data = reviewView();
    review.mockResolvedValue(data as never);
    open();
    await screen.findByRole("heading", { level: 1, name: "Sarah Chen" });
    const t = data.pricing.totals;
    const ft = `${Math.round(t.installFt)} ft`;
    expect(t.installFt).toBeGreaterThan(0);
    expect(screen.getByText(ft, { selector: "span" }).parentElement).toHaveTextContent(`${ft} of cabinets to install, base and wall counted once.`);
    expect(screen.queryByText(/shop hrs|building and/i)).not.toBeInTheDocument();
    const table = screen.getByRole("heading", { name: "Cost report" }).closest("section")!;
    expect(within(table).queryByText(/\blf\b/)).not.toBeInTheDocument();
    expect(within(table).queryByText(/, about \d/)).not.toBeInTheDocument();
    expect(within(table).getAllByText(/^\d+(\.\d)? ft$/).length).toBeGreaterThan(0);
  });

  it("shows shop codes on the owner's drawings", async () => {
    review.mockResolvedValue(reviewView() as never);
    open();
    await screen.findByRole("heading", { level: 1, name: "Sarah Chen" });
    await userEvent.click(screen.getAllByRole("button", { name: /Drawings/ })[0]);
    const img = screen.getAllByRole("img", { name: /drawing$/ })[0] as HTMLImageElement;
    expect(decodeURIComponent(img.src)).toMatch(/\bSB\d{2}\b/);
  });

  it("says when the customer saw 'priced by hand'", async () => {
    review.mockResolvedValue(reviewView({ hand: true }) as never);
    open();
    await screen.findByRole("heading", { level: 1, name: "Sarah Chen" });
    expect(screen.getByText("Priced by hand, no range")).toBeInTheDocument();
    expect(screen.getAllByText("Priced by hand").length).toBeGreaterThan(0);
  });

  it("explains a photo that could not be made, in plain words", async () => {
    review.mockResolvedValue(reviewView() as never);
    renderPhoto.mockRejectedValue(
      Object.assign(new api.PlanApiError("We could not make the photo right now. Please try again in a minute.", 502), { detail: "gemini 400 FAILED_PRECONDITION: billing not enabled" }),
    );
    open();
    await screen.findByRole("heading", { level: 1, name: "Sarah Chen" });
    await userEvent.click(screen.getAllByRole("button", { name: "Make photo" })[0]);
    expect(await screen.findByText("Photo rendering needs billing turned on for the AI key.")).toBeInTheDocument();
  });

  it("shows only a polite message for a wrong token", async () => {
    review.mockRejectedValue(new api.PlanApiError("We could not find that design. Please check the link.", 404));
    open();
    expect(await screen.findByRole("heading", { name: "This link is not valid" })).toBeInTheDocument();
    expect(screen.queryByText(/\$\d/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Sarah/)).not.toBeInTheDocument();
  });

  it("says when the review link has expired", async () => {
    review.mockRejectedValue(Object.assign(new api.PlanApiError("This review link has expired.", 403), { code: "expired" }));
    open();
    expect(await screen.findByRole("heading", { name: "This link has expired" })).toBeInTheDocument();
    expect(screen.getByText(/stop working after 90 days/)).toBeInTheDocument();
    expect(screen.queryByText(/\$\d/)).not.toBeInTheDocument();
  });

  it("does not call the server without a token", async () => {
    open(PATH);
    expect(await screen.findByRole("heading", { name: "This link is not valid" })).toBeInTheDocument();
    expect(review).not.toHaveBeenCalled();
  });
});
