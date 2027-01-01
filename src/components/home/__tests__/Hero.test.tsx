import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import Hero from "../Hero";

describe("homepage hero on the website", () => {
  it("leads with Request a quote, then Price my plans, and does not sell a phone scan", () => {
    const { container } = render(<MemoryRouter><Hero /></MemoryRouter>);
    const actions = Array.from(container.querySelectorAll(".lux-btn, .lux-btn-ghost")).map((b) => b.textContent?.trim());
    expect(actions).toEqual(["Request a quote", "Price my plans"]);
    expect(screen.getByRole("button", { name: "Request a quote" })).toHaveClass("lux-btn");
    expect(screen.getByRole("link", { name: "Price my plans" })).toHaveAttribute("href", "/price-my-plans");
    expect(container).not.toHaveTextContent(/scan|your phone/i);
  });
});
