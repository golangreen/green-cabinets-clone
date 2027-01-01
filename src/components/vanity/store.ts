// The customer's vanity while they design it. Saved on their own device after every change.
import { create } from "zustand";
import { DEFAULT_DESIGN } from "@/lib/vanity/defaults";
import { fromOld, fromQuery, openLink, toQuery } from "@/lib/vanity/link";
import { fit, styleOf, withStyle, withWalls, withWidth } from "@/lib/vanity/rules";
import { inches } from "@/lib/vanity/price";
import type { CabinetDesign, StyleId, VanityDesign } from "@/lib/vanity/types";

export const TABS = ["color", "size", "style", "top", "quote"] as const;
export type Tab = (typeof TABS)[number];

const SAVED = "gc.vanity.v2";
const OLD_SAVED = "gc.designer.state.v1";

export interface Notice {
  text: string;
  undo?: VanityDesign;
  /** Stays until the next change: nobody should have to hurry to undo a lost design. */
  stay?: boolean;
  /** What it is about, so it can follow the design or go away. */
  about?: "style";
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
  setWalls: (left: boolean, right: boolean) => void;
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
  showInAddress(d);
}

/** The address bar always holds the design on the screen, also after Back went to an older entry. */
function showInAddress(d: VanityDesign) {
  try {
    const keep = [...new URLSearchParams(window.location.search)].filter(([k]) => /^(utm_|gclid|fbclid)/.test(k));
    const q = new URLSearchParams([...new URLSearchParams(toQuery(d)), ...keep]).toString();
    window.history.replaceState(window.history.state, "", window.location.pathname + (q ? `?${q}` : ""));
  } catch {
    /* some in-app browsers block this */
  }
}
export const keepAddress = () => showInAddress(useVanity.getState().design);

/** The design saved on this device, if there is one. */
function savedHere(): VanityDesign | null {
  try {
    const mine = localStorage.getItem(SAVED);
    const old = mine ? null : localStorage.getItem(OLD_SAVED);
    return mine ? fromQuery(mine) : old ? fromOld(JSON.parse(old)) : null;
  } catch {
    return null;
  }
}

let notes = 0;

/** What a new width changed besides the width, in plain words. */
function whatChanged(before: VanityDesign, after: VanityDesign): string {
  const w = inches(after.width);
  const style = styleOf(after.style).name.toLowerCase();
  if (before.style === after.style) return after.sinks === 2 ? `We added a second sink. ${w} in has room for it.` : `It has one sink now. ${w} in is too small for two.`;
  return `We changed it to ${style}${before.sinks === after.sinks ? "" : after.sinks === 2 ? " and 2 sinks" : " and one sink"}. That fits ${w} in better.`;
}

export const useVanity = create<VanityState>((put, get) => {
  const change = (next: VanityDesign, notice: Notice | null = null) => {
    // the first change to a design from a link takes the place of their own saved one: say so, with a way back
    const mine = get().visiting && !notice ? savedHere() : null;
    if (mine && toQuery(mine)) notice = { text: "Saved as your design.", undo: mine, key: ++notes };
    put({ design: next, notice, sent: false, visiting: false });
    save(next);
  };
  const styleNote = (before: VanityDesign, after: VanityDesign): Notice | null =>
    before.style === after.style && before.sinks === after.sinks ? null : { text: whatChanged(before, after), undo: before, about: "style", key: ++notes };
  return {
    design: DEFAULT_DESIGN,
    tab: "color",
    open: false,
    notice: null,
    sent: false,
    visiting: false,
    set: (p) => change(fit({ ...get().design, ...p })),
    setCabinet: (p) => change(fit({ ...get().design, cabinet: { ...get().design.cabinet, ...p } })),
    setWalls: (left, right) => {
      const before = fit({ ...get().design, wallLeft: left, wallRight: right });
      const after = withWalls(get().design, left, right);
      change(after, after.sinkSide === before.sinkSide ? null : { text: `We moved the sink to the ${after.sinkSide}, away from the wall.`, undo: before, key: ++notes });
    },
    setWidth: (w) => {
      const before = get().design;
      let after = withWidth(before, w);
      // a mirror cabinet as wide as the vanity stays as wide as the vanity
      if (after.piece === "set" && before.cabinet.width === Math.min(60, before.width)) after = fit({ ...after, cabinet: { ...after.cabinet, width: Math.min(60, after.width) } });
      // dragging the slider on: undo still goes back to where it started
      const was = get().notice;
      const note = styleNote(was?.about === "style" && was.undo ? was.undo : before, after);
      change(after, note && was?.about === "style" ? { ...note, key: was.key } : note);
    },
    setStyle: (s) => change(withStyle(get().design, s)),
    replace: (d) => change(d),
    // the picture in the quote and the emails shows the vanity closed: the button says the same
    go: (tab) => put(tab === "quote" ? { tab, notice: null, open: false } : { tab, notice: null }),
    setOpen: (open) => put({ open }),
    note: (text, undo) => put({ notice: { text, undo, key: ++notes } }),
    clearNote: () => put({ notice: null }),
    setSent: (sent) => put({ sent }),
    load: () => {
      const q = new URLSearchParams(window.location.search);
      const opened = openLink(window.location.search);
      if (opened) {
        const { design: fromLink, left } = opened;
        const mine = savedHere();
        const theirs = !mine || toQuery(mine) !== toQuery(fromLink);
        put({ design: fromLink, visiting: theirs, notice: left.length ? { text: left.join(" "), stay: true, key: ++notes } : theirs ? { text: "This is the design from your link. Change anything you like.", key: ++notes } : null });
        return;
      }
      if ((q.get("s") ?? "").length > 40) {
        put({ notice: { text: "We could not open that design. Here is a fresh one to start from.", key: ++notes } });
        return;
      }
      const d = savedHere();
      if (d && toQuery(d)) put({ design: d, notice: { text: "Welcome back. Here is your vanity.", undo: DEFAULT_DESIGN, key: ++notes } });
    },
    startOver: () => {
      const before = get().design;
      change(DEFAULT_DESIGN, { text: "You are back at the first design.", undo: before, stay: true, key: ++notes });
    },
  };
});

/** Never a bare address: that would open whatever design is saved on the phone it is opened on. */
export function designLink(d: VanityDesign): string {
  return `https://greencabinetsny.com/designer?${toQuery(d) || `w=${DEFAULT_DESIGN.width}`}`;
}
