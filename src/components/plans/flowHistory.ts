// Price my plans and the vanity designer: the browser's Back button walks the flow.
//
// Every step is an entry in the browser history (same URL), and so is every
// open sheet. Back closes an open sheet first, then goes to the step before.
// After sending, the flow's entries collapse into one, so Back leaves the page
// instead of opening the form again.
//
// Our own history moves (closing a sheet with its button, collapsing after a
// send) are asynchronous; pushes wait for them, so entries never get crossed.
//
// Opened fresh in the middle of the flow (a new tab, a link, the next day):
// the steps before are added behind it, so Back walks the flow instead of
// leaving the page.
import { useEffect, useId, useRef } from "react";

type FlowStep = string;

interface Entry {
  step: FlowStep;
  depth: number;
  sheet?: string;
}

const ok = () => typeof window !== "undefined" && typeof window.history !== "undefined";

function current(): Entry | null {
  try {
    const s = window.history.state as { pmp?: Entry } | null;
    return s && s.pmp && typeof s.pmp.step === "string" ? s.pmp : null;
  } catch {
    return null;
  }
}

function write(mode: "push" | "replace", pmp: Entry) {
  try {
    // Keep the router's own state (key, idx) on the entry.
    const next = { ...((window.history.state as object | null) || {}), pmp };
    if (mode === "push") window.history.pushState(next, "");
    else window.history.replaceState(next, "");
  } catch {
    /* history blocked: Back simply leaves the page */
  }
}

let expected = 0;
let queue: Array<() => void> = [];
let timer: ReturnType<typeof setTimeout> | undefined;

function settle() {
  expected = 0;
  if (timer) clearTimeout(timer);
  timer = undefined;
  const q = queue;
  queue = [];
  for (const fn of q) fn();
}

function whenIdle(fn: () => void) {
  if (expected > 0) queue.push(fn);
  else fn();
}

/** The step this page was on before a reload, or when somebody comes back to it with Back or Forward. */
export const stepBefore = (): string | null => current()?.step ?? null;

/** A history move we make ourselves (its popstate is ours, not the person's). */
function move(delta: number) {
  expected++;
  if (timer) clearTimeout(timer);
  // A move past the first entry does nothing and fires no event: never wait forever.
  timer = setTimeout(settle, 700);
  try {
    window.history.go(delta);
  } catch {
    settle();
  }
}

// ------------------------------------------------------------ sheets

const sheets: Array<{ id: string; close: () => void }> = [];
/** The step on screen (set by the flow), so a sheet's entry always sits on its step. */
let stepNow: () => FlowStep | null = () => null;

/** An open sheet or dialog is an entry too: Back closes it. */
export function useBackCloses(open: boolean, close: () => void) {
  const id = useId();
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    if (!open || !ok()) return;
    sheets.push({ id, close: () => closeRef.current() });
    // After this commit's step change (parents' effects run after ours).
    const t = setTimeout(
      () =>
        whenIdle(() => {
          const c = current();
          if (c && sheets.some((s) => s.id === id)) write("push", { step: stepNow() ?? c.step, depth: c.depth + 1, sheet: id });
        }),
      0,
    );
    return () => {
      clearTimeout(t);
      const i = sheets.findIndex((s) => s.id === id);
      // Closed by Back: the entry is gone already.
      if (i < 0) return;
      sheets.splice(i, 1);
      whenIdle(() => {
        if (current()?.sheet === id) move(-1);
      });
    };
  }, [open, id]);
}

// ------------------------------------------------------------ steps

/**
 * Wires the flow's steps to the browser history. `step` is the step on screen,
 * `goTo` moves the flow (it may refuse a step that is out of reach).
 */
export function useFlowHistory<S extends string>(
  step: S,
  goTo: (s: S) => void,
  getStep: () => S,
  ready: boolean,
  /** The steps Back can walk to before this one, in order (for a fresh load mid-flow). */
  stepsBefore?: (s: S) => S[],
) {
  const prev = useRef<S | null>(null);
  const behindOf = useRef(stepsBefore);
  behindOf.current = stepsBefore;

  // Back and forward.
  useEffect(() => {
    if (!ready || !ok()) return;
    stepNow = getStep;
    let restore: ScrollRestoration | undefined;
    try {
      // The flow scrolls each step to its top itself.
      restore = window.history.scrollRestoration;
      window.history.scrollRestoration = "manual";
    } catch {
      /* ignore */
    }
    const onPop = (e: PopStateEvent) => {
      if (expected > 0) {
        expected--;
        if (expected === 0) settle();
        return;
      }
      const top = sheets.pop();
      if (top) {
        top.close();
        return;
      }
      const pmp = (e.state as { pmp?: Entry } | null)?.pmp;
      if (!pmp) return;
      const now = getStep();
      if (now === "sent") {
        // The design is sent: there is no going back into the form.
        write("replace", { step: "sent", depth: pmp.depth });
        return;
      }
      if (pmp.step !== now) {
        goTo(pmp.step as S);
        // Out of reach (rooms removed meanwhile): the entry follows the screen.
        if (getStep() !== pmp.step) write("replace", { step: getStep(), depth: pmp.depth });
      }
    };
    window.addEventListener("popstate", onPop);
    return () => {
      stepNow = () => null;
      window.removeEventListener("popstate", onPop);
      try {
        if (restore) window.history.scrollRestoration = restore;
      } catch {
        /* ignore */
      }
    };
  }, [ready, goTo, getStep]);

  // A new step: a new entry.
  useEffect(() => {
    if (!ready || !ok()) return;
    const before = prev.current;
    prev.current = step;
    whenIdle(() => {
      const c = current();
      if (before === null) {
        // A reload keeps its entries (and their depth): this entry is the current step.
        if (c && c.depth > 0) {
          write("replace", { step, depth: c.depth });
          return;
        }
        // Opened fresh mid-flow: the steps before go in behind this one.
        const list = behindOf.current;
        const behind = step === "sent" || !list ? [] : list(step).filter((s) => s !== step);
        if (!behind.length) {
          write("replace", { step, depth: 0 });
          return;
        }
        write("replace", { step: behind[0], depth: 0 });
        behind.slice(1).forEach((s, i) => write("push", { step: s, depth: i + 1 }));
        write("push", { step, depth: behind.length });
        return;
      }
      if (c && c.step === step && !c.sheet) return; // Back or forward got here already.
      if (step === "sent") {
        const d = c?.depth ?? 0;
        if (d > 0) move(-d);
        whenIdle(() => write("replace", { step: "sent", depth: 0 }));
        return;
      }
      if (before === "sent") {
        write("replace", { step, depth: c?.depth ?? 0 });
        return;
      }
      write("push", { step, depth: (c?.depth ?? 0) + 1 });
    });
  }, [step, ready]);
}

/** Test helper: forget pending moves. */
export function resetFlowHistory() {
  settle();
  sheets.length = 0;
}
