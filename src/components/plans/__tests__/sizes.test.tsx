// Typing a size: it replaces what is in the box, words we can not read are never
// swapped for another size, and a sample size is never passed off as the customer's.
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { useState } from "react";
import type { Area } from "@plans/types.ts";
import { isSampleArea, keepGiven, mainSizes, makeArea, type OwnSizes } from "@/lib/plans/areas";
import { usePlanFlow } from "@/lib/plans/store";
import { AreaSheet } from "../AreaSheet";
import { resetFlowHistory } from "../flowHistory";
import { sampleLeads, sampleNote } from "../ownSizes";
import { LengthField } from "../ui";

const S = () => usePlanFlow.getState();

beforeAll(() => {
  window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  (window as unknown as { ResizeObserver: unknown }).ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView = () => {};
});
beforeEach(() => {
  S().reset();
  resetFlowHistory();
  localStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 503 })));
});

function Field({ first = 144, clear, ...rest }: { first?: number; clear?: boolean; min?: number; max?: number; hint?: string }) {
  const [v, setV] = useState<number | undefined>(first);
  return (
    <>
      <LengthField label="Long wall" value={v} min={12} max={600} onChange={setV} onClear={clear ? () => setV(undefined) : undefined} {...rest} />
      <output data-testid="v">{v ?? "none"}</output>
      <button type="button">Elsewhere</button>
    </>
  );
}
const box = () => screen.getByLabelText<HTMLInputElement>(/Long wall/, { selector: "input" });
const value = () => screen.getByTestId("v").textContent;
const line = () => document.getElementById(box().getAttribute("aria-describedby")!)!.textContent!;

describe("typing in a size box replaces what is in it", () => {
  it("a tap selects the whole size", async () => {
    render(<Field />);
    await userEvent.click(box());
    expect([box().selectionStart, box().selectionEnd]).toEqual([0, "12 ft".length]);
    await userEvent.keyboard("10");
    expect(box().value).toBe("10");
    expect(value()).toBe("120");
  });

  it("also when the phone puts the cursor in the middle after the tap", async () => {
    render(<Field />);
    await userEvent.click(box());
    await new Promise((r) => setTimeout(r, 90));
    act(() => box().setSelectionRange(2, 2));
    await userEvent.keyboard("10 feet");
    expect(box().value).toBe("10 feet");
    expect(value()).toBe("120");
  });

  it("a second tap is for fixing one number", async () => {
    render(<Field />);
    await userEvent.click(box());
    await userEvent.pointer([{ target: box(), offset: 2, keys: "[MouseLeft]" }]);
    await new Promise((r) => setTimeout(r, 90));
    expect(box().selectionStart).toBe(box().selectionEnd);
    await userEvent.keyboard(".5");
    expect(box().value).toBe("12.5 ft");
    expect(value()).toBe("150");
  });

  it("coming back to the box starts over", async () => {
    render(<Field />);
    await userEvent.click(box());
    await userEvent.keyboard("9");
    await userEvent.click(screen.getByText("Elsewhere"));
    expect(box().value).toBe("9 ft");
    await userEvent.click(box());
    await userEvent.keyboard("11");
    expect(value()).toBe("132");
  });
});

describe("a size we can not read", () => {
  it("stays in the box with a red line, and the size before is not put back", async () => {
    render(<Field />);
    await userEvent.click(box());
    await userEvent.keyboard("a big wall");
    await userEvent.click(screen.getByText("Elsewhere"));
    expect(box().value).toBe("a big wall");
    expect(box()).toHaveAttribute("aria-invalid", "true");
    expect(line()).toBe("We can not read that. A rough size is fine, like 10 ft.");
  });

  it("an empty box asks for the size", async () => {
    render(<Field />);
    await userEvent.clear(box());
    await userEvent.click(screen.getByText("Elsewhere"));
    expect(box().value).toBe("");
    expect(line()).toBe("Tell us this size. A rough one is fine.");
  });

  it("is calm while the words are still being typed, and says at once what is too big", async () => {
    render(<Field />);
    await userEvent.click(box());
    await userEvent.keyboard("abou");
    expect(box()).not.toHaveAttribute("aria-invalid");
    await userEvent.clear(box());
    await userEvent.keyboard("90 ft");
    expect(line()).toMatch(/too big/);
  });

  it("the red line goes as soon as the size is good", async () => {
    render(<Field />);
    await userEvent.clear(box());
    await userEvent.click(screen.getByText("Elsewhere"));
    await userEvent.click(box());
    await userEvent.keyboard("ten feet or so");
    expect(box()).not.toHaveAttribute("aria-invalid");
    expect(value()).toBe("120");
  });

  it("plus and minus still fix it", async () => {
    render(<Field />);
    await userEvent.clear(box());
    await userEvent.click(screen.getByRole("button", { name: /Longer/ }));
    expect(box().value).toBe("12 ft 6 in");
  });

  it("an optional size may stay empty", async () => {
    render(<Field clear />);
    await userEvent.clear(box());
    await userEvent.click(screen.getByText("Elsewhere"));
    expect(box()).not.toHaveAttribute("aria-invalid");
    expect(value()).toBe("none");
  });

  it("the line under the box is never empty (an empty one makes the sheet pull focus back to its top)", async () => {
    render(<Field />);
    expect(line()).not.toBe("");
    await userEvent.click(box());
    await userEvent.click(screen.getByText("Elsewhere"));
    expect(line()).not.toBe("");
  });
});

const sheet = (id: string, onClose = () => {}) => (
  <MemoryRouter>
    <AreaSheet area={S().spec.areas.find((a) => a.id === id) ?? null} open onClose={onClose} isNew />
  </MemoryRouter>
);
const long = () => screen.getByLabelText<HTMLInputElement>(/long wall of cabinets/, { selector: "input" });
const side = () => screen.getByLabelText<HTMLInputElement>(/side wall of cabinets/, { selector: "input" });
const show = () => fireEvent.click(screen.getByRole("button", { name: /Show my price|Save sizes/ }));
const type = (el: HTMLInputElement, text: string) => {
  fireEvent.focus(el);
  fireEvent.change(el, { target: { value: text } });
  fireEvent.blur(el);
};

describe("Show my price", () => {
  it("stops and goes to the box it can not read", () => {
    const id = S().addArea("kitchen").id;
    const onClose = vi.fn();
    render(sheet(id, onClose));
    type(side(), "8 ft");
    type(long(), "");
    show();
    expect(onClose).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(long());
    expect(within(screen.getByRole("dialog")).getByText("Tell us this size. A rough one is fine.")).toBeInTheDocument();
    type(long(), "about 10 feet");
    show();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(S().spec.areas[0].kitchen!.walls).toEqual([120, 96]);
  });

  it("closing with such a box leaves a note on the room", () => {
    const id = S().addArea("kitchen").id;
    render(sheet(id));
    type(long(), "a big wall");
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(S().spec.areas[0].check).toBe('Please check this size. We could not read "a big wall": How long is the long wall of cabinets?');
  });
});

describe("the sizes sheet", () => {
  it("asks which wall the window is on, in words everybody sees", () => {
    const id = S().addArea("kitchen").id;
    render(sheet(id));
    const window_ = screen.getByRole("radiogroup", { name: "Is there a window above the counter?" });
    fireEvent.click(within(window_).getByRole("radio", { name: "Yes" }));
    expect(screen.getByText("Which wall is the window on?")).toBeVisible();
  });

  it("the sample line goes with the first size the person gives", async () => {
    const id = S().addArea("kitchen").id;
    render(sheet(id));
    expect(screen.getAllByText(/These are sample sizes/).length).toBeGreaterThan(0);
    expect(document.body.textContent).not.toMatch(/Close is fine/);
    type(long(), "10 ft");
    await waitFor(() => expect(screen.queryByText(/These are sample sizes/)).toBeNull());
    expect(screen.getAllByText("A rough size is fine. We check every size.").length).toBeGreaterThan(0);
  });
});

describe("whose sizes are they", () => {
  const kitchen = () => makeArea("kitchen");
  const ours = (a: Area) => mainSizes(a).filter((s) => s.ours).map((s) => s.words);

  it("a size they typed is theirs, even when it is the same as our sample", () => {
    const k = kitchen();
    const typed = keepGiven(k, k, "wall-0");
    expect(ours(k)).toEqual(["long wall", "side wall"]);
    expect(ours(typed)).toEqual(["side wall"]);
    expect(isSampleArea(typed)).toBe(false);
  });

  it("taking the sink out does not make our sizes theirs", () => {
    const k = kitchen();
    const next = keepGiven(k, { ...k, kitchen: { ...k.kitchen!, appliances: { ...k.kitchen!.appliances, sink: false } } });
    expect(isSampleArea(next)).toBe(true);
  });

  it("another shape keeps what was typed and knows what we filled in", () => {
    const k = kitchen();
    const typed = keepGiven(k, { ...k, kitchen: { ...k.kitchen!, walls: [130, 108] } }, "wall-0");
    const u = keepGiven(typed, { ...typed, kitchen: { ...typed.kitchen!, shape: "U", walls: [108, 130, 108] } });
    expect(ours(u)).toEqual(["left wall", "right wall"]);
  });

  it("an island we sized is ours until they say", () => {
    const k = keepGiven(keepGiven(kitchen(), kitchen(), "wall-0"), kitchen(), "wall-1");
    const island = keepGiven(k, { ...k, kitchen: { ...k.kitchen!, island: { length: 96, depth: 40, seats: true } } });
    expect(ours(island)).toEqual(["island"]);
  });

  it("rooms read from plans and rooms saved before we kept track are judged fairly", () => {
    expect(ours({ ...kitchen(), sources: [{ page: 0, box: [0, 0, 1, 1] }] })).toEqual([]);
    const old = { ...kitchen(), kitchen: { ...kitchen().kitchen!, walls: [130, 108] } };
    expect(ours(old)).toEqual(["side wall"]);
  });

  it("the room and the shop are told in plain words", () => {
    const k = { ...kitchen(), name: "Kitchen" };
    expect(sampleNote(k)).toBe("These are still our sample sizes: long wall 12 ft and side wall 9 ft. Change them to yours.");
    expect(sampleLeads([k])).toEqual(["Kitchen: customer did not change the sizes (our sample: long wall 12 ft and side wall 9 ft)."]);
    const half = { ...k, given: ["wall-0"] } as Area & OwnSizes;
    expect(sampleNote(half)).toBe("Still our sample size: side wall 9 ft. Change it to yours.");
    expect(sampleLeads([half])).toEqual(["Kitchen: customer did not change these sizes (our sample: side wall 9 ft)."]);
    expect(sampleNote({ ...k, given: ["wall-0", "wall-1"] } as Area & OwnSizes)).toBe("");
  });
});
