// The customer's vanity while they design it. Saved on their own device after every change.
import { create } from "zustand";
import { DEFAULT_DESIGN } from "@/lib/vanity/defaults";
import { fromOld, fromQuery, toQuery } from "@/lib/vanity/link";
import { fit, styleOf, withStyle, withWidth } from "@/lib/vanity/rules";
import { inches } from "@/lib/vanity/price";
import type { CabinetDesign, StyleId, VanityDesign } from "@/lib/vanity/types";

export const TABS = ["color", "size", "style", "top", "quote"] as const;
export type Tab = (typeof TABS)[number];

const SAVED = "gc.vanity.v2";
const OLD_SAVED = "gc.designer.state.v1";

export interface Notice {
  text: string;
  undo?: VanityDesign;
  /** Which note this is, so the same words twice still show twice. */
  key: number;
}

interface VanityState {
  design: VanityDesign;
  tab: Tab;
  open: boolean;
  notice: Notice | null;
  sent: boolean;
  /** Opened from someone's link: their design does not replace the one saved here until the first change. */
  visiting: boolean;
  set: (p: Partial<VanityDesign>) => void;
  setCabinet: (p: Partial<CabinetDesign>) => void;
  setWidth: (w: number) => void;
  setStyle: (s: StyleId) => void;
  replace: (d: VanityDesign) => void;
  go: (t: Tab) => void;
  setOpen: (o: boolean) => void;
  note: (text: string, undo?: VanityDesign) => void;
  clearNote: () => void;
  setSent: (s: boolean) => void;
  load: () => void;
  startOver: () => void;
}

function save(d: VanityDesign) {
  try {
    localStorage.setItem(SAVED, toQuery(d) || "w=" + DEFAULT_DESIGN.width);
  } catch {
    /* private mode: the link in the address bar still holds the design */
  }
  try {
    const keep = [...new URLSearchParams(window.location.search)].filter(([k]) => /^(utm_|gclid|fbclid)/.test(k));
    const q = new URLSearchParams([...new URLSearchParams(toQuery(d)), ...keep]).toString();
    window.history.replaceState(window.history.state, "", window.location.pathname + (q ? `?${q}` : ""));
  } catch {
    /* some in-app browsers block this */
  }
}

let notes = 0;

export const useVanity = create<VanityState>((put, get) => {
  const change = (next: VanityDesign, notice: Notice | null = null) => {
    put({ design: next, notice, sent: false, visiting: false });
    save(next);
  };
  const styleNote = (before: VanityDesign, after: VanityDesign): Notice | null =>
    before.style === after.style ? null : { text: `We changed the style to ${styleOf(after.style).name.toLowerCase()}. It fits ${inches(after.width)} in better.`, undo: before, key: ++notes };
  return {
    design: DEFAULT_DESIGN,
    tab: "color",
    open: false,
    notice: null,
    sent: false,
    visiting: false,
    set: (p) => change(fit({ ...get().design, ...p })),
    setCabinet: (p) => change(fit({ ...get().design, cabinet: { ...get().design.cabinet, ...p } })),
    setWidth: (w) => {
      const before = get().design;
      let after = withWidth(before, w);
      // a mirror cabinet as wide as the vanity stays as wide as the vanity
      if (after.piece === "set" && before.cabinet.width === Math.min(60, before.width)) after = fit({ ...after, cabinet: { ...after.cabinet, width: Math.min(60, after.width) } });
      // dragging the slider on: undo still goes back to where it started
      const was = get().notice;
      const note = styleNote(before, after) ?? (was?.undo && was.undo.style !== after.style ? was : null);
      change(after, note);
    },
    setStyle: (s) => change(withStyle(get().design, s)),
    replace: (d) => change(d),
    go: (tab) => put({ tab }),
    setOpen: (open) => put({ open }),
    note: (text, undo) => put({ notice: { text, undo, key: ++notes } }),
    clearNote: () => put({ notice: null }),
    setSent: (sent) => put({ sent }),
    load: () => {
      const q = new URLSearchParams(window.location.search);
      const fromLink = fromQuery(window.location.search);
      if (fromLink) {
        put({ design: fromLink, visiting: true });
        return;
      }
      if ((q.get("s") ?? "").length > 40) {
        put({ notice: { text: "We could not open that design. Here is a fresh one to start from.", key: ++notes } });
        return;
      }
      try {
        const mine = localStorage.getItem(SAVED);
        const old = mine ? null : localStorage.getItem(OLD_SAVED);
        const d = mine ? fromQuery(mine) : old ? fromOld(JSON.parse(old)) : null;
        if (d && toQuery(d)) put({ design: d, notice: { text: "Welcome back. Here is your vanity.", undo: DEFAULT_DESIGN, key: ++notes } });
      } catch {
        /* nothing saved */
      }
    },
    startOver: () => {
      const before = get().design;
      change(DEFAULT_DESIGN, { text: "You are back at the first design.", undo: before, key: ++notes });
    },
  };
});

export function designLink(d: VanityDesign): string {
  const q = toQuery(d);
  return `https://greencabinetsny.com/designer${q ? `?${q}` : ""}`;
}
