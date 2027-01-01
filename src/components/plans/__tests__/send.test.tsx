// The Send form: red lines that go as soon as a box is right, where the cabinets
// go (in the city, or delivery only elsewhere), and what the shop is told.
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ProjectSpec } from "@plans/types.ts";
import { makeArea, type OwnSizes } from "@/lib/plans/areas";
import { EMPTY_CONTACT, usePlanFiles, usePlanFlow, type ContactDraft } from "@/lib/plans/store";
import { awayWords } from "../contact";
import { includedFor } from "../describe";
import { resetFlowHistory } from "../flowHistory";
import { useReading } from "../reading";
import { SendStep, sendErrorWords, sendStages } from "../SendStep";
import { SentScreen } from "../SentScreen";
import { isAway, leadNotes, leadSpec, placeFields } from "../submit";

const sendDesign = vi.hoisted(() => vi.fn());
vi.mock("../submit", async (real) => ({ ...(await real<typeof import("../submit")>()), sendDesign, prepareDesign: async () => undefined }));

const S = () => usePlanFlow.getState();
const contact = (patch: Partial<ContactDraft> = {}): ContactDraft => ({ ...EMPTY_CONTACT, name: "Rosa", email: "rosa@gmail.com", address: "11221", ...patch });

beforeAll(() => {
  window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  Element.prototype.scrollIntoView = () => {};
});
beforeEach(() => {
  S().reset();
  usePlanFlow.setState({ contact: { ...EMPTY_CONTACT } });
  usePlanFiles.getState().clear();
  useReading.setState({ readerOn: false, readerKnown: true });
  resetFlowHistory();
  localStorage.clear();
  sendDesign.mockReset().mockResolvedValue({ id: "1", viewUrl: "/p/1", viewToken: "t", skippedFiles: [], receiptLimited: false });
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 503 })));
});

const open = (patch: Partial<ContactDraft> = {}, kind: "vanity" | "kitchen" = "vanity") => {
  S().addArea(kind);
  usePlanFlow.setState({ contact: { ...EMPTY_CONTACT, ...patch } });
  return render(
    <MemoryRouter>
      <SendStep focus={false} />
    </MemoryRouter>,
  );
};
const box = (name: string) => document.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
const type = (name: string, value: string) => fireEvent.change(box(name), { target: { value } });
const send = () => fireEvent.click(screen.getByRole("button", { name: "Send my design" }));

describe("red lines on Send", () => {
  it("go as soon as the box is right, without another Send", () => {
    open();
    send();
    expect(screen.getByText("Please add your name.")).toBeInTheDocument();
    expect(screen.getByText(/Please add your email/)).toBeInTheDocument();
    type("name", "Ruth");
    type("email", "ruth@gmail.com");
    type("address", "11221");
    expect(screen.queryByText("Please add your name.")).toBeNull();
    expect(screen.queryByText(/Please add your email/)).toBeNull();
    expect(screen.queryByText(/Please add the address/)).toBeNull();
    expect(box("email")).not.toHaveAttribute("aria-invalid");
  });

  it("'Did you mean gmail.com?' shows on leaving the box, also after an empty Send", async () => {
    open();
    send();
    type("email", "ruth@gmial.com");
    fireEvent.blur(box("email"));
    expect(await screen.findByText("ruth@gmail.com")).toBeInTheDocument();
  });

  it("two boxes left in a row are both looked at", async () => {
    open();
    type("email", "ruth@gmial.com");
    fireEvent.blur(box("email"));
    type("address", "11");
    fireEvent.blur(box("address"));
    expect(await screen.findByText("ruth@gmail.com")).toBeInTheDocument();
  });

  it("a broken email is said on leaving the box, and is calm while it is being fixed", async () => {
    open();
    type("email", "ruth@");
    expect(screen.queryByText(/looks off/)).toBeNull();
    fireEvent.blur(box("email"));
    expect(await screen.findByText(/looks off/)).toBeInTheDocument();
    type("email", "ruth@g");
    expect(screen.queryByText(/looks off/)).toBeNull();
  });
});

describe("where the cabinets go", () => {
  const pick = (name: RegExp) => fireEvent.click(screen.getByRole("radio", { name }));

  it("somewhere else: asks a 5 number ZIP, drops installation and says the distance is checked first", async () => {
    open({ name: "Rosa", email: "rosa@gmail.com" }, "kitchen");
    pick(/Somewhere else in the USA, delivery only/);
    expect(S().spec.install).toBe(false);
    expect(
      screen.getByText("Kitchens outside New York City need a check with Green Cabinets first. We look at the distance and tell you the delivery price before you pay anything."),
    ).toBeInTheDocument();
    send();
    expect(screen.getByText("Please add the 5 number ZIP code.")).toBeInTheDocument();
    expect(sendDesign).not.toHaveBeenCalled();
    type("zip", "90 210x");
    expect(box("zip").value).toBe("90210");
    send();
    await waitFor(() => expect(sendDesign).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(S().sent?.away).toBe(true));
  });

  it("back in the city: installation as it was picked before", () => {
    open();
    pick(/Somewhere else/);
    pick(/In New York City/);
    expect(S().spec.install).toBe(true);
    S().setHandover("deliver");
    S().setPlace("away");
    S().setPlace("city");
    expect(S().spec.install).toBe(false);
  });

  it("'We install it' in Materials means the city", () => {
    S().setPlace("away");
    S().setHandover("install");
    expect(S().contact.place).toBe("city");
  });

  it("a ZIP outside our boroughs in the city: offers delivery only, and may be kept", () => {
    open({ address: "90210" });
    fireEvent.click(screen.getByRole("button", { name: "No, keep it as it is" }));
    expect(screen.queryByRole("button", { name: "Yes, delivery only" })).toBeNull();
    type("address", "10451");
    fireEvent.click(screen.getByRole("button", { name: "Yes, delivery only" }));
    expect(S().contact).toMatchObject({ place: "away", zip: "10451" });
    expect(S().spec.install).toBe(false);
  });

  it("one of our ZIPs elsewhere: offers to install", () => {
    open({ place: "away", zip: "11221" });
    fireEvent.click(screen.getByRole("button", { name: "Yes, install it for me" }));
    expect(S().contact).toMatchObject({ place: "city", address: "11221" });
  });

  it("the lists never promise a delivery price outside the city", () => {
    const l = includedFor(false, "picked", ["kitchen"], true);
    expect(l.included).toEqual(["Design and drawings", "Building your cabinets", "Countertop"]);
    expect(l.notIncluded.slice(0, 2)).toEqual(["Delivery outside New York City, we tell you its price first", "Installation"]);
    expect(includedFor(false, "picked", ["kitchen"]).included).toContain("Delivery");
  });

  it("says kitchens only when there is one", () => {
    expect(awayWords(["vanity"])).toMatch(/^Cabinets outside/);
    expect(awayWords(["kitchen", "vanity"])).toMatch(/^Kitchens outside/);
  });
});

describe("what the shop is told", () => {
  const spec = (patch: Partial<ProjectSpec> = {}): ProjectSpec => ({ version: 1, areas: [], materials: S().spec.materials, ...patch });
  const typed = (a = makeArea("kitchen")) => ({ ...a, given: ["wall-0", "wall-1"] }) as typeof a & OwnSizes;

  it("outside the city comes first, with the ZIP", () => {
    const s = spec({ areas: [typed()], install: false });
    const c = contact({ place: "away", zip: "90210", role: "homeowner", notes: "Call after 5" });
    expect(leadNotes(s, c)).toBe(
      "OUTSIDE NEW YORK CITY, ZIP 90210: delivery only. Check the distance and tell them the delivery price before they pay anything.\n\nTheir note: Call after 5",
    );
    expect(isAway(s, c)).toBe(true);
    expect(placeFields(c)).toEqual({ zip: "90210" });
  });

  it("an address outside our boroughs that still asks for installation is flagged", () => {
    expect(leadNotes(spec({ areas: [typed()] }), contact({ address: "5 Main St, Hoboken, NJ", role: "homeowner" }))).toMatch(/^OUTSIDE OUR 4 BOROUGHS.*asked us to install/);
  });

  it("sample sizes are never passed off as theirs", () => {
    const k = makeArea("kitchen");
    const s = spec({ areas: [k] });
    expect(leadNotes(s, contact({ role: "homeowner" }))).toBe("Kitchen: customer did not change the sizes (our sample: long wall 12 ft and side wall 9 ft).");
    const sent = leadSpec(s).areas[0];
    expect(sent.check).toBe("Our sample sizes, not changed yet: long wall 12 ft and side wall 9 ft.");
    expect(leadSpec(spec({ areas: [typed()] })).areas[0]).not.toHaveProperty("check");
    expect(leadSpec(spec({ areas: [typed()] })).areas[0]).not.toHaveProperty("given");
  });

  it("plans alone: no materials chosen, and who they are is not filled in for them", () => {
    const s = spec({ source: { read: "failed", files: 2 } });
    expect(leadNotes(s, contact())).toBe(
      "They only sent plans. Rooms and sizes: not given. Materials: not chosen.\nThey did not say if they are a homeowner, a designer or a contractor.",
    );
    expect(EMPTY_CONTACT.role).toBe("");
  });

  it("a long note is cut at its end, never the lines the shop needs", () => {
    const n = leadNotes(spec({ areas: [makeArea("kitchen")] }), contact({ notes: "x".repeat(3000) }));
    expect(n).toHaveLength(2000);
    expect(n.startsWith("Kitchen: customer did not change")).toBe(true);
  });

  it("nothing to say: the note as they wrote it", () => {
    expect(leadNotes(spec({ areas: [typed()] }), contact({ role: "designer", notes: " Hello " }))).toBe("Hello");
  });
});

describe("sample sizes on Send", () => {
  it("are said, with the sizes one tap away", async () => {
    open({}, "kitchen");
    expect(screen.getByText(/long wall 12 ft and side wall 9 ft/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Change them" }));
    expect(await screen.findByRole("dialog", { name: /Edit kitchen/ })).toBeInTheDocument();
  });
});

describe("the sending box", () => {
  it("lists only what really happens", () => {
    const ids = (s: ReturnType<typeof sendStages>) => s.map((x) => x.id);
    expect(ids(sendStages({ areas: [] }, true))).toEqual(["upload", "finish"]);
    expect(ids(sendStages({ areas: [makeArea("kitchen")] }, false))).toEqual(["views", "drawings", "upload", "finish"]);
  });

  it("offline: nothing is lost, and our phone number", async () => {
    sendDesign.mockRejectedValue(new Error("We could not reach Green Cabinets. Please check your connection and try again."));
    open({ name: "Rosa", email: "rosa@gmail.com", address: "11221" });
    send();
    const box = await screen.findByRole("dialog");
    await waitFor(() => expect(within(box).getByText(/Nothing is lost\./)).toBeInTheDocument());
    expect(within(box).getByRole("link", { name: /Call \(718\)/ })).toBeInTheDocument();
    expect(sendErrorWords(null)).toMatch(/Nothing is lost/);
  });
});

describe("thank you, after sending only plans", () => {
  it("speaks of plans, names the files and never of a design they did not make", () => {
    usePlanFlow.setState({ sent: { id: "1", firstName: "Sam", at: Date.now(), areas: [], handOnly: true, email: "sam@gmail.com", files: ["tower.pdf", "lobby.jpg"], viewUrl: "/p/1" } });
    const { container } = render(
      <MemoryRouter>
        <SentScreen focus={false} />
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { name: "Thank you, Sam. We have your plans." })).toBeInTheDocument();
    expect(container).toHaveTextContent("We price them by hand within 1 business day.");
    expect(container).toHaveTextContent("tower.pdf");
    expect(container).toHaveTextContent("lobby.jpg");
    expect(container.textContent).not.toMatch(/design/i);
  });
});
