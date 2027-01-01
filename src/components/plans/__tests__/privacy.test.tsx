// Who sees the plans, told truthfully: Google's free plan, its paid plan, and reading off.
// And no plan page goes to the reader before the person taps "Read my plans".
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { HelmetProvider } from "react-helmet-async";
import { MemoryRouter } from "react-router-dom";
import { EMPTY_CONTACT, STORAGE_KEY, usePlanFiles, usePlanFlow } from "@/lib/plans/store";
import { PRIVACY_CONTACT_FREE, PRIVACY_TIP_FREE, PRIVACY_WORDS, PRIVACY_WORDS_FREE, PRIVACY_WORDS_NO_AI } from "../describe";
import { addPlansAgain, checkReader, forgetReaderCheck, startReading, useReading } from "../reading";
import { PlanFlow } from "../PlanFlow";
import { SendStep } from "../SendStep";
import { FAQS, default as PriceMyPlans } from "@/pages/plans/PriceMyPlans";

const readPlans = vi.hoisted(() => vi.fn());
vi.mock("@/lib/plans/readPlans", () => ({ readPlans }));
const loadPlanFiles = vi.hoisted(() => vi.fn());
vi.mock("@/lib/plans/pdf", () => ({ loadPlanFiles }));
const stored = vi.hoisted(() => ({ files: [] as File[] }));
vi.mock("@/lib/plans/fileStore", () => ({
  loadFiles: async () => stored.files,
  saveFiles: async () => undefined,
  clearFiles: async () => undefined,
  purgeOldFiles: async () => undefined,
}));

const S = () => usePlanFlow.getState();
const calls: string[] = [];
const serve = (status: Record<string, unknown> | null) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: unknown, init?: RequestInit) => {
      const body = String(init?.body || "");
      calls.push(`${String(url).split("/").pop()} ${body}`);
      if (!status) throw new Error("offline");
      return new Response(JSON.stringify(/plan-read/.test(String(url)) ? status : {}), { status: 200 });
    }),
  );
const toReader = () => calls.filter((c) => c.startsWith("plan-read") && !c.includes('"status"'));
const plan = (name = "plan.pdf") => new File(["%PDF"], name, { type: "application/pdf" });
const flow = () =>
  render(
    <MemoryRouter>
      <PlanFlow />
    </MemoryRouter>,
  );
const settle = () =>
  act(async () => {
    await checkReader();
    await new Promise((r) => setTimeout(r, 30));
  });
const addFile = async (c: HTMLElement, f = plan()) => {
  const input = c.querySelector<HTMLInputElement>('input[type="file"][multiple]')!;
  Object.defineProperty(input, "files", { value: [f], configurable: true });
  await act(async () => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
};

beforeAll(() => {
  window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  window.scrollTo = (() => {}) as typeof window.scrollTo;
});
beforeEach(() => {
  calls.length = 0;
  stored.files = [];
  localStorage.clear();
  S().reset();
  usePlanFlow.setState({ contact: { ...EMPTY_CONTACT } });
  usePlanFiles.getState().clear();
  useReading.setState({ readerOn: true, readerKnown: false, free: true, status: "idle", error: null, background: false });
  forgetReaderCheck();
  readPlans.mockReset().mockImplementation(() => new Promise(() => {}));
  loadPlanFiles.mockReset().mockImplementation(async (files: File[]) => files.map((f, i) => ({ index: i, pageNo: 1, fileName: f.name, getImage: async () => ({ blob: new Blob() }) })));
});

describe("the words by the button", () => {
  it("Google's free plan: said before the tap, and nothing calls the plans private", async () => {
    serve({ reading: true, free: true });
    const { container } = flow();
    await settle();
    expect(container).toHaveTextContent(`${PRIVACY_WORDS_FREE} ${PRIVACY_TIP_FREE}`);
    await addFile(container);
    const read = await screen.findByRole("button", { name: "Read my plans" });
    const note = container.querySelector("[data-reader-note]")!;
    expect(note).toHaveTextContent(`${PRIVACY_WORDS_FREE} ${PRIVACY_TIP_FREE}`);
    expect(note.compareDocumentPosition(read) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(container.textContent).not.toMatch(/private/i);
    // said once, not twice
    expect(container.textContent!.split("Google may keep them")).toHaveLength(2);
  });

  it("the reader hears that the note was shown, and never when it was not", async () => {
    for (const free of [true, false]) {
      serve({ reading: true, ...(free ? { free: true } : {}) });
      forgetReaderCheck();
      calls.length = 0;
      readPlans.mockClear();
      const { container, unmount } = flow();
      await settle();
      expect(calls.find((c) => c.includes('"status"'))).toContain('"told":true');
      await addFile(container);
      fireEvent.click(await screen.findByRole("button", { name: "Read my plans" }));
      await waitFor(() => expect(readPlans).toHaveBeenCalledTimes(1));
      expect(readPlans.mock.calls[0][2]).toMatchObject({ extra: { told: free } });
      unmount();
      S().reset();
      usePlanFiles.getState().clear();
    }
  });

  it("paid: the plans are private", async () => {
    serve({ reading: true });
    const { container } = flow();
    await settle();
    await addFile(container);
    expect(await screen.findByRole("button", { name: "Read my plans" })).toBeInTheDocument();
    expect(container).toHaveTextContent(PRIVACY_WORDS);
    expect(container.textContent).not.toContain("Google may keep");
  });

  it("off: only we see them, and Google is not named", async () => {
    serve({ reading: false });
    const { container } = flow();
    await settle();
    await addFile(container);
    expect(container).toHaveTextContent(PRIVACY_WORDS_NO_AI);
    expect(container.textContent).not.toMatch(/Google/);
  });

  it("no answer, or one we do not understand: never promises privacy", async () => {
    serve(null);
    await checkReader();
    expect(useReading.getState()).toMatchObject({ readerOn: true, free: true });
    forgetReaderCheck();
    serve({ error: "unknown action" });
    await checkReader();
    expect(useReading.getState().free).toBe(true);
  });

  it("again at 'Try again' and at 'Read again'", async () => {
    serve({ reading: true, free: true });
    usePlanFiles.getState().setFiles([plan()]);
    usePlanFiles.getState().setRestored(true);
    usePlanFlow.setState({ step: "check", readStatus: "failed", readError: { busy: false, words: "x" } });
    const first = render(<MemoryRouter><PlanFlow /></MemoryRouter>);
    await settle();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(first.container.querySelector("[data-reader-note]")).not.toBeNull();
    act(() => usePlanFlow.setState({ readStatus: "stopped", readError: null }));
    expect(screen.getByRole("button", { name: "Read again" })).toBeInTheDocument();
    expect(first.container.querySelector("[data-reader-note]")).not.toBeNull();
  });
});

describe("nothing goes to the reader before the tap", () => {
  it("adding plans, adding more, typing sizes instead: only the status question is asked", async () => {
    serve({ reading: true, free: true });
    const { container } = flow();
    await settle();
    await addFile(container);
    await addFile(container, plan("second.pdf"));
    fireEvent.click(await screen.findByRole("button", { name: "Type my sizes instead" }));
    fireEvent.click(await screen.findByRole("button", { name: /^Kitchen/ }));
    await settle();
    act(() => void addPlansAgain([plan("third.pdf")]));
    await settle();
    expect(S().step).toBe("check");
    expect(readPlans).not.toHaveBeenCalled();
    expect(toReader()).toEqual([]);
    expect(S().readerSaw).toBe("");
  });

  it("plans brought back after a reload are only opened here", async () => {
    serve({ reading: true, free: true });
    stored.files = [plan()];
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ version: 1, state: { step: "plans", savedAt: Date.now(), planFiles: [{ name: "plan.pdf", size: 4 }], spec: { version: 1, areas: [] }, contact: {} } }),
    );
    flow();
    await settle();
    await waitFor(() => expect(usePlanFiles.getState().files).toHaveLength(1));
    await settle();
    expect(await screen.findByRole("button", { name: "Read my plans" })).toBeInTheDocument();
    expect(readPlans).not.toHaveBeenCalled();
    expect(toReader()).toEqual([]);
  });

  it("the tap sends them, and it is remembered which Google plan got them", async () => {
    serve({ reading: true, free: true });
    const { container } = flow();
    await settle();
    await addFile(container);
    fireEvent.click(await screen.findByRole("button", { name: "Read my plans" }));
    await waitFor(() => expect(readPlans).toHaveBeenCalledTimes(1));
    expect(S().readerSaw).toBe("free");
    // later on the paid plan: Google may still have the first pages
    useReading.setState({ free: false });
    void startReading();
    await waitFor(() => expect(readPlans).toHaveBeenCalledTimes(2));
    expect(S().readerSaw).toBe("free");
  });
});

describe("the words on Send", () => {
  const send = () =>
    render(
      <MemoryRouter>
        <SendStep focus={false} />
      </MemoryRouter>,
    ).container;

  it("typed sizes: only we have the plans, whatever the reader is", () => {
    S().addArea("kitchen");
    S().setPlanSource("typed");
    expect(send()).toHaveTextContent(PRIVACY_WORDS_NO_AI);
  });
  it("sent as they are, never read: the same", () => {
    usePlanFlow.setState({ planFiles: [{ name: "plan.pdf", size: 4 }], spec: { ...S().spec, source: { read: "failed" } } } as never);
    expect(send()).toHaveTextContent(PRIVACY_WORDS_NO_AI);
  });
  it("read on the free plan: Google may have them, the contact details come only to us", () => {
    S().addArea("kitchen");
    S().setReaderSaw("free");
    const c = send();
    expect(c).toHaveTextContent(`${PRIVACY_WORDS_FREE} ${PRIVACY_CONTACT_FREE}`);
    expect(c.textContent).not.toContain("Your plans are private");
  });
  it("read on the paid plan", () => {
    S().addArea("kitchen");
    S().setReaderSaw("paid");
    expect(send()).toHaveTextContent(PRIVACY_WORDS);
  });
});

describe("the page", () => {
  const whole = () =>
    render(
      <HelmetProvider>
        <MemoryRouter>
          <PriceMyPlans />
        </MemoryRouter>
      </HelmetProvider>,
    ).container;

  it("names no fee while payments are not switched on", () => {
    serve({ reading: false });
    const c = whole();
    expect(c.textContent).not.toMatch(/\$29|\$4\.99|first design is free/i);
    expect(FAQS.find((f) => f.q === "Is it free?")!.a).toBe("Yes. The design, the 3D view, the drawings and the price are free, with no obligation.");
  });
  it("'Who sees my plans?' is true on every Google plan, and 'How it works' follows the reader", async () => {
    const a = FAQS.find((f) => f.q === "Who sees my plans?")!.a;
    expect(a).toMatch(/only if you tap Read my plans/);
    expect(a).not.toMatch(/Only Green Cabinets sees/);
    serve({ reading: true, free: true });
    const c = whole();
    await settle();
    expect(c.textContent).not.toMatch(/plans are private/i);
  });
});
