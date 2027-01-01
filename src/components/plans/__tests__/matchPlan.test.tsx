// "Match my plan": a person moves the pieces of their kitchen, and the kitchen that is saved follows.
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { Area } from "@plans/types.ts";
import { makeArea } from "@/lib/plans/areas";
import { AreaEditor } from "../AreaEditor";

let saved: Area;
function Editor({ hasPlans }: { hasPlans?: boolean }) {
  const [area, setArea] = useState<Area>(() => makeArea("kitchen", []));
  saved = area;
  return <AreaEditor area={area} onChange={setArea} hasPlans={hasPlans} />;
}
const pieces = () => within(screen.getByRole("radiogroup", { name: /left to right/ })).getAllByRole("radio").map((e) => e.getAttribute("aria-label")!.split(",")[0]);
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));

describe("the match my plan screen", () => {
  it("names the plan only when there is one", () => {
    const { unmount } = render(<Editor hasPlans />);
    expect(screen.getByText("Make it match your plan")).toBeTruthy();
    unmount();
    render(<Editor />);
    expect(screen.getByText("Is your kitchen different?")).toBeTruthy();
  });

  it("moves, changes, takes out and puts back, and the saved kitchen follows", () => {
    render(<Editor />);
    press("Move things around");
    const start = pieces();
    expect(saved.kitchen!.drawn).toBeTruthy();
    // the same questions are not asked twice
    expect(screen.queryByText("Tall pantry units")).toBeNull();
    expect(screen.queryByText("Is there a window above the counter?")).toBeNull();

    fireEvent.click(screen.getByRole("radio", { name: /^Sink/ }));
    press(screen.getByRole("button", { name: "Move right" }).hasAttribute("disabled") ? "Move left" : "Move right");
    expect(pieces()).not.toEqual(start);
    expect(pieces().slice().sort()).toEqual(start.slice().sort());

    press("Take it out");
    expect(pieces()).not.toContain("Sink");
    expect(saved.kitchen!.appliances.sink).toBe(false);
    press(/Undo/);
    expect(pieces()).toContain("Sink");
    expect(saved.kitchen!.appliances.sink).toBe(true);

    press("Use your own layout again");
    expect(saved.kitchen!.drawn).toBeUndefined();
  });
});
