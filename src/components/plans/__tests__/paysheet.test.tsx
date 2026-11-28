// Paying for a second design: the choice, the hand-off to Stripe, and the way back.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const api = vi.hoisted(() => ({ checkoutQuote: vi.fn(), finalizeQuote: vi.fn() }));
vi.mock("@/lib/plans/api", async (orig) => ({ ...(await orig<object>()), checkoutQuote: api.checkoutQuote, finalizeQuote: api.finalizeQuote }));

import { PaySheet, clearPending, loadPending, savePending, usePayFlow, waitForRelease, type PendingPay } from "../PaySheet";
import { usePlanFlow } from "@/lib/plans/store";

const pending: PendingPay = {
  id: "q2",
  viewToken: "tok",
  design: 29,
  monthly: 4.99,
  email: "pro@studio.nyc",
  firstName: "Dana",
  areas: [{ id: "k", name: "Kitchen" }],
  handOnly: false,
  skippedFiles: [],
  at: Date.now(),
};

const sheet = (url = "/price-my-plans") => (
  <MemoryRouter initialEntries={[url]}>
    <PaySheet />
  </MemoryRouter>
);

beforeEach(() => {
  api.checkoutQuote.mockReset();
  api.finalizeQuote.mockReset();
  usePayFlow.getState().close();
  clearPending();
  usePlanFlow.getState().reset();
});

describe("pay for a second design", () => {
  it("offers this design for $29 or the $4.99 monthly plan, and opens Stripe", async () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign });
    api.checkoutQuote.mockResolvedValue({ url: "https://checkout.stripe.com/c/pay_1" });
    render(sheet());
    act(() => usePayFlow.getState().open(pending));
    expect(await screen.findByRole("heading", { name: "Your first design was free" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /This design, \$29/ })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: /Monthly plan, \$4\.99 a month/ })).toBeInTheDocument();
    expect(screen.getByText(/Comes off your cabinet order/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("radio", { name: /Monthly plan/ }));
    fireEvent.click(screen.getByRole("button", { name: /Start the \$4\.99 plan and send/ }));
    await waitFor(() => expect(api.checkoutQuote).toHaveBeenCalledWith("q2", "tok", "monthly"));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://checkout.stripe.com/c/pay_1"));
    // kept for this tab, so the way back from Stripe can finish it
    expect(loadPending()?.id).toBe("q2");
    vi.unstubAllGlobals();
  });

  it("says what went wrong and stays open when Stripe cannot be reached", async () => {
    api.checkoutQuote.mockRejectedValue(Object.assign(new Error("Card payments are not open yet. Please write to us at orders@greencabinetsny.com."), { status: 503 }));
    render(sheet());
    act(() => usePayFlow.getState().open(pending));
    fireEvent.click(await screen.findByRole("button", { name: /Pay \$29 and send my design/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Card payments are not open yet");
    expect(screen.getByRole("heading", { name: "Your first design was free" })).toBeInTheDocument();
  });

  it("back from Stripe paid: waits for the server, then shows the sent screen", async () => {
    savePending(pending);
    api.finalizeQuote
      .mockResolvedValueOnce({ ok: false, id: "q2", status: "draft", payment: { needed: true, design: 29, monthly: 4.99 } })
      .mockResolvedValueOnce({ ok: true, id: "q2", status: "new", emailed: { receipt: true, owner: true } });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(sheet("/price-my-plans?paid=1"));
    expect(await screen.findByRole("heading", { name: "Thank you" })).toBeInTheDocument();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3500);
    });
    await waitFor(() => expect(usePlanFlow.getState().step).toBe("sent"));
    expect(usePlanFlow.getState().sent?.id).toBe("q2");
    expect(loadPending()).toBeNull();
    vi.useRealTimers();
  });

  it("back from Stripe without paying: the choice again", async () => {
    savePending(pending);
    render(sheet("/price-my-plans?paid=0"));
    expect(await screen.findByRole("heading", { name: "Your first design was free" })).toBeInTheDocument();
    expect(api.finalizeQuote).not.toHaveBeenCalled();
  });

  it("gives up waiting politely: the email still comes", async () => {
    api.finalizeQuote.mockResolvedValue({ ok: false, id: "q2", status: "draft", payment: { needed: true, design: 29, monthly: 4.99 } });
    const r = await waitForRelease(pending, 3, 1, async () => undefined);
    expect(r).toBeNull();
    expect(api.finalizeQuote).toHaveBeenCalledTimes(3);
  });
});
