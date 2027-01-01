// Materials: the makers at first sight, full lists that stay open beside the 3D,
// the last picks side by side, and the note when other rooms changed too.
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { LEAD_FINISHES } from "@plans/catalog.ts";
import { addRecent, finishMakers, shortRow } from "@/lib/plans/finishMakers";
import { usePlanFlow } from "@/lib/plans/store";
import { CheckStep } from "../CheckStep";
import { resetFlowHistory } from "../flowHistory";
import { FinishPicker } from "../MaterialPickers";
import { MaterialsStep } from "../MaterialsStep";
import { useReading } from "../reading";

vi.mock("../Preview3D", () => ({ Preview3D: () => <div data-testid="room3d" /> }));

const S = () => usePlanFlow.getState();
beforeAll(() => {
  window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  Element.prototype.getClientRects = (() => [{}]) as unknown as typeof Element.prototype.getClientRects;
});
beforeEach(() => {
  S().reset();
  S().setProjectType("home");
  useReading.setState({ status: "idle", error: null, editAreaId: null });
  resetFlowHistory();
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 503 })));
});

function Picker({ start = LEAD_FINISHES[0] }: { start?: string }) {
  const [v, setV] = useState(start);
  return <FinishPicker value={v} onChange={setV} />;
}
const step = () =>
  render(
    <MemoryRouter>
      <MaterialsStep focus={false} />
    </MemoryRouter>,
  );

describe("the makers", () => {
  it("our three main ones first, then the rest, each with how many colors", () => {
    const m = finishMakers();
    expect(m.map((x) => x.name)).toEqual(["Shinnoki", "Egger", "Tafisa", "More makers", "Painted", "All colors"]);
    expect(m.at(-1)!.items).toHaveLength(m.slice(0, -1).reduce((n, x) => n + x.items.length, 0));
    render(<Picker />);
    const row = screen.getByRole("list", { name: "Finishes by maker" });
    for (const x of m) expect(within(row).getByRole("button", { name: new RegExp(`^${x.name}.*${x.items.length} colors$`) })).toBeInTheDocument();
  });

  it("a maker's button opens the list on that maker, and the looks narrow it", () => {
    render(<Picker />);
    fireEvent.click(screen.getByRole("button", { name: /^Shinnoki/ }));
    const list = screen.getByRole("dialog", { name: "All colors" });
    const shinnoki = finishMakers()[0];
    expect(within(list).getByRole("button", { name: "Shinnoki" })).toHaveAttribute("aria-pressed", "true");
    expect(within(list).getAllByRole("radio")).toHaveLength(shinnoki.items.length);
    fireEvent.click(within(list).getByRole("button", { name: "Dark wood" }));
    expect(within(list).getAllByRole("radio").length).toBeLessThan(shinnoki.items.length);
    // a maker with no dark wood: the look lets go by itself
    fireEvent.click(within(list).getByRole("button", { name: "Painted" }));
    expect(within(list).getAllByRole("radio")).toHaveLength(finishMakers()[4].items.length);
  });
});

describe("the full list", () => {
  it("stays open while picking, closes with Done, and gives the focus back", () => {
    render(<Picker />);
    const opener = screen.getByRole("button", { name: /^Shinnoki/ });
    opener.focus();
    fireEvent.click(opener);
    const list = screen.getByRole("dialog", { name: "All colors" });
    const [, second, third] = within(list).getAllByRole("radio");
    fireEvent.click(second);
    fireEvent.click(third);
    expect(third).toHaveAttribute("aria-checked", "true");
    expect(list).toBeInTheDocument();
    fireEvent.click(within(list).getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(opener);
    // both are in the short row now, to go back and forth
    const row = screen.getByRole("radiogroup", { name: "Finish" });
    expect(within(row).getAllByRole("radio")).toHaveLength(LEAD_FINISHES.length);
    const names = within(row).getAllByRole("radio").map((r) => r.textContent);
    const [, b, c] = finishMakers()[0].items;
    expect(names.some((n) => n!.startsWith(b.name))).toBe(true);
    expect(names.some((n) => n!.startsWith(c.name))).toBe(true);
  });

  it("Esc closes it, and Tab goes round inside it", () => {
    render(<Picker />);
    fireEvent.click(screen.getByRole("button", { name: /^Egger/ }));
    const list = screen.getByRole("dialog");
    expect(document.activeElement).toHaveTextContent("All colors");
    const done = within(list).getByRole("button", { name: "Done" });
    done.focus();
    fireEvent.keyDown(done, { key: "Tab" });
    expect(list.contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("the short row keeps its size and never loses the one in use", () => {
    const leads = ["a", "b", "c", "d"];
    expect(shortRow(leads, [], "a")).toEqual(leads);
    expect(shortRow(leads, ["x", "y"], "y")).toEqual(["x", "y", "a", "b"]);
    expect(shortRow(leads, ["x", "y"], "d")).toEqual(["x", "y", "a", "d"]);
    expect(shortRow(leads, [], "z")).toEqual(["z", "a", "b", "c"]);
    expect(addRecent(["x", "y"], "y", leads)).toEqual(["x", "y"]);
    expect(addRecent(["x", "y", "z"], "w", leads)).toEqual(["w", "x", "y"]);
    expect(addRecent(["x"], "a", leads)).toEqual(["x"]);
  });
});

describe("a change for every room", () => {
  const two = () => {
    S().addArea("kitchen");
    const v = S().addArea("vanity");
    S().updateArea(v.id, { ...v, count: 2 } as typeof v);
    S().setActiveArea(S().spec.areas[0].id);
  };
  const pickWhite = () => fireEvent.click(within(screen.getByRole("radiogroup", { name: "Finish" })).getAllByRole("radio")[1]);

  it("is said above the buttons with plain ways back, until the next thing is done", () => {
    two();
    const before = S().spec.materials.finish;
    step();
    pickWhite();
    const note = screen.getByText("The bathroom vanity × 2 changed too.");
    expect(note.closest(".plan-bar")).not.toBeNull();
    for (const name of ["Undo", "Just this room"]) expect(screen.getByRole("button", { name })).not.toHaveClass("lux-btn");
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(S().spec.materials.finish).toBe(before);
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
    pickWhite();
    fireEvent.click(screen.getByRole("radio", { name: /Shaker/ }));
    expect(screen.getByRole("button", { name: "Undo" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: /Bathroom vanity\s×\s2/ }));
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });

  it("Just this room keeps the other rooms as they were", () => {
    two();
    const before = S().spec.materials.finish;
    step();
    pickWhite();
    const picked = S().spec.materials.finish;
    expect(picked).not.toBe(before);
    fireEvent.click(screen.getByRole("button", { name: "Just this room" }));
    expect(S().spec.materials.finish).toBe(before);
    expect(S().spec.areas[0].materials?.finish).toBe(picked);
    expect(S().spec.areas[1].materials).toBeUndefined();
  });

  it("with a full list open the note and the price come along in the list", () => {
    two();
    step();
    fireEvent.click(screen.getByRole("button", { name: /^Shinnoki/ }));
    const list = screen.getByRole("dialog");
    fireEvent.click(within(list).getAllByRole("radio")[2]);
    expect(within(list).getByText("Other rooms changed too.")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Undo" })).toHaveLength(1);
  });
});

describe("a room removed", () => {
  it("can be taken back from the bar until the rooms change", () => {
    S().addArea("kitchen");
    S().addArea("vanity");
    render(
      <MemoryRouter>
        <CheckStep focus={false} />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: /Remove.*vanity/i }));
    expect(S().spec.areas).toHaveLength(1);
    expect(screen.getByText("Bathroom vanity removed.").closest(".plan-bar")).not.toBeNull();
    act(() => screen.getByRole("button", { name: "Undo" }).click());
    expect(S().spec.areas).toHaveLength(2);
    expect(screen.queryByText("Bathroom vanity removed.")).toBeNull();
  });
});

describe("the backsplash", () => {
  it("is a choice in a kitchen with a stone top: a low strip, or stone up to the wall cabinets", () => {
    S().addArea("kitchen");
    step();
    const group = screen.getByRole("radiogroup", { name: "Backsplash" });
    expect(within(group).getByRole("radio", { name: /^Low strip/ })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(within(group).getByRole("radio", { name: /^Full stone/ }));
    expect(S().spec.materials.splash).toBe("full");
    expect(within(group).getByRole("radio", { name: /^Full stone/ })).toHaveAttribute("aria-checked", "true");
  });

  it("is not asked without our stone, or in a job with no kitchen", () => {
    const { id } = S().addArea("kitchen");
    const first = step();
    act(() => S().setMaterials({ counter: "own" }));
    expect(screen.queryByRole("radiogroup", { name: "Backsplash" })).toBeNull();
    first.unmount();
    S().setMaterials({ counter: "raphael-montreux" });
    S().removeArea(id);
    S().addArea("vanity");
    step();
    expect(screen.queryByRole("radiogroup", { name: "Backsplash" })).toBeNull();
  });
});
