import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import QuoteForm from "../QuoteForm";

// Radix asks for pointer capture and ResizeObserver, which jsdom does not have
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
Object.assign(HTMLElement.prototype, { hasPointerCapture: () => false, setPointerCapture: () => {}, releasePointerCapture: () => {} });

const next = () => screen.getByRole("button", { name: "Next" });

async function pickFirst(label: number) {
  fireEvent.keyDown(screen.getAllByRole("combobox")[label], { key: "Enter" });
  fireEvent.keyDown((await screen.findAllByRole("option"))[0], { key: "Enter" });
}

async function toLastStep() {
  render(<QuoteForm isOpen onClose={vi.fn()} />);
  fireEvent.click(screen.getAllByRole("radio")[0]);
  fireEvent.click(next());
  for (const step of [2, 3]) {
    expect(screen.getByText(`Step ${step} of 4`)).toBeInTheDocument();
    for (let i = 0; i < screen.queryAllByRole("combobox").length; i++) await pickFirst(i);
    for (const g of screen.queryAllByRole("radiogroup")) fireEvent.click(within(g).getAllByRole("radio")[0]);
    if (step === 2) fireEvent.click(next());
  }
  const pressed = next();
  fireEvent.click(pressed);
  await screen.findByText("Step 4 of 4");
  return pressed;
}

describe("QuoteForm, last step", () => {
  // In a browser the click on Next finishes after the next step is drawn. If React reuses the
  // same button and turns it into the send button, that click sends the form: the customer sees
  // four errors before typing, and a filled-in form goes out without "Get My Quote".
  it("does not turn the Next button that was just pressed into the send button", async () => {
    const pressed = await toLastStep();
    const send = screen.getByRole("button", { name: "Get My Quote" });
    expect(send).not.toBe(pressed);
    expect(pressed).not.toBeInTheDocument();
  });

  it("says when we reply, before the customer sends", async () => {
    await toLastStep();
    expect(screen.getByText(/We reply within 1 business day/)).toBeInTheDocument();
  });
});
