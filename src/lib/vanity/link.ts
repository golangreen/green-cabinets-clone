// A design in a link: /designer?w=48&c=tafisa-muse. Only what differs from the first design is written.
// Links and saves from the old designer (?s=, base64) still open.
import { OWN_TOP, finishOf, stoneOf } from "./catalog";
import { DEFAULT_DESIGN } from "./defaults";
import { STYLES, fit, leftOut, styleForWidth } from "./rules";
import type { CabinetDesign, MetalId, VanityDesign } from "./types";

type Plain = Exclude<keyof VanityDesign, "cabinet">;
const KEYS: Array<[string, Plain]> = [
  ["x", "piece"], ["s", "style"], ["w", "width"], ["h", "height"], ["d", "depth"], ["ch", "counterHeight"], ["m", "mount"],
  ["k", "sinks"], ["sk", "sink"], ["sp", "sinkSide"], ["f", "faucet"], ["r", "rowSplit"], ["o", "shelf"], ["ow", "shelfWidth"], ["b", "openBase"],
  ["c", "finish"], ["g", "grain"], ["p", "handle"], ["mt", "metal"], ["t", "counter"], ["dr", "drain"], ["wl", "wallLeft"], ["wr", "wallRight"], ["q", "qty"], ["wall", "wall"],
];
const CAB_KEYS: Array<[string, keyof CabinetDesign]> = [
  ["mc", "style"], ["mw", "width"], ["mh", "height"], ["md", "depth"], ["mm", "mount"], ["ms", "shelf"], ["msw", "shelfWidth"], ["mb", "openBase"], ["mq", "qty"],
];

/** The words each choice may be. Anything else in a link is ignored. */
const WORDS: Record<string, readonly string[]> = {
  piece: ["vanity", "cabinet", "set"],
  style: STYLES.map((s) => s.id),
  mount: ["floating", "standing", "surface", "recessed"],
  sink: ["undermount", "vessel", "stone"],
  sinkSide: ["left", "center", "right"],
  faucet: ["deck", "wall"],
  rowSplit: ["even", "deep-bottom"],
  shelf: ["none", "left", "right", "both", "middle"],
  grain: ["across", "up"],
  handle: ["channel", "push", "bar", "knob", "edge"],
  metal: ["brass", "black", "nickel", "chrome"],
  drain: ["wall", "floor", "unsure"],
  wall: ["plaster", "tile", "dark"],
};
const CAB_STYLES = ["framed-shelf", "framed", "led"];

const write = (v: unknown) => (typeof v === "boolean" ? (v ? "1" : "0") : String(v));

export function toQuery(d: VanityDesign): string {
  const q = new URLSearchParams();
  for (const [k, p] of KEYS) if (d[p] !== DEFAULT_DESIGN[p]) q.set(k, write(d[p]));
  if (d.piece !== "vanity") for (const [k, p] of CAB_KEYS) if (d.cabinet[p] !== DEFAULT_DESIGN.cabinet[p]) q.set(k, write(d.cabinet[p]));
  return q.toString();
}

function read(text: string, was: unknown, key: string, cabinet: boolean): unknown {
  if (typeof was === "number") {
    const n = Number(text);
    return Number.isFinite(n) ? n : was;
  }
  if (typeof was === "boolean") return text === "1";
  if (key === "finish") return finishOf(text) ? text : was;
  if (key === "counter") return stoneOf(text) || text === OWN_TOP ? text : was;
  const words = cabinet && key === "style" ? CAB_STYLES : WORDS[key];
  return words?.includes(text) ? text : was;
}

/** The design in a link, and what it asked for that can not be built, in words for the customer. */
export interface Opened {
  design: VanityDesign;
  left: string[];
}
export function openLink(search: string): Opened | null {
  const asked = askedFor(search);
  if (!asked) return null;
  const design = fit(asked);
  return { design, left: leftOut(asked, design) };
}
export const fromQuery = (search: string): VanityDesign | null => openLink(search)?.design ?? null;

/** What the link says, before anybody checks that it can be built. */
function askedFor(search: string): VanityDesign | null {
  const q = new URLSearchParams(search);
  const old = q.get("s");
  if (old && old.length > 40) return fromOldText(old);
  const d: VanityDesign = { ...DEFAULT_DESIGN, cabinet: { ...DEFAULT_DESIGN.cabinet } };
  let any = false;
  for (const [k, p] of KEYS) {
    const v = q.get(k);
    if (v === null) continue;
    any = true;
    (d as unknown as Record<string, unknown>)[p] = read(v, DEFAULT_DESIGN[p], p, false);
  }
  for (const [k, p] of CAB_KEYS) {
    const v = q.get(k);
    if (v === null) continue;
    any = true;
    (d.cabinet as unknown as Record<string, unknown>)[p] = read(v, DEFAULT_DESIGN.cabinet[p], p, true);
  }
  return any ? d : null;
}

function fromOldText(text: string): VanityDesign | null {
  try {
    const raw = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
    return oldDesign(JSON.parse(new TextDecoder().decode(Uint8Array.from(raw, (c) => c.charCodeAt(0)))));
  } catch {
    return null;
  }
}

/** A design saved by the designer that was here before 2027. */
export function fromOld(o: unknown): VanityDesign | null {
  const d = oldDesign(o);
  return d && fit(d);
}
function oldDesign(o: unknown): VanityDesign | null {
  if (!o || typeof o !== "object") return null;
  const s = o as Record<string, unknown>;
  const n = (k: string, or: number) => (typeof s[k] === "number" && Number.isFinite(s[k]) ? (s[k] as number) : or);
  const D = DEFAULT_DESIGN;
  const width = n("vW", D.width);
  const wish = ({ float2: "two-drawer", float4: "four-drawer", stone: "stone-apron", compact: "powder" } as const)[String(s.vStyle)] ?? D.style;
  const style = styleForWidth(wish, width);
  const finish = finishOf(String(s.finish));
  const metal = (["brass", "black", "nickel", "chrome"].includes(String(s.hwfinish)) ? s.hwfinish : D.metal) as MetalId;
  const pos = (v: unknown) => (["left", "right", "both", "middle"].includes(String(v)) ? (v as "left") : null);
  return {
    ...D,
    piece: s.type === "medicine" ? "cabinet" : s.type === "both" ? "set" : "vanity",
    style,
    width,
    height: STYLES.find((x) => x.id === style)!.height[2],
    depth: n("vD", D.depth),
    counterHeight: style === "powder" ? 31 : D.counterHeight,
    sinks: s.sinks === "sink2" ? 2 : 1,
    sink: style === "powder" ? "vessel" : style === "stone-apron" ? "stone" : "undermount",
    shelf: pos(s.vshelf) ?? "none",
    shelfWidth: n("vShelfW", D.shelfWidth),
    openBase: s.vbottom === "bottom",
    finish: finish?.id ?? D.finish,
    handle: (["bar", "knob", "edge"].includes(String(s.hardware)) ? s.hardware : "channel") as VanityDesign["handle"],
    metal,
    // the old page asked for a kind of trap, never where the pipe is
    drain: s.trap === "strap" ? "floor" : "unsure",
    qty: n("vQty", 1),
    cabinet: {
      ...D.cabinet,
      style: s.mStyle === "framed" ? "framed" : s.mStyle === "ledmirror" ? "led" : "framed-shelf",
      width: n("mW", D.cabinet.width),
      height: n("mH", D.cabinet.height),
      depth: n("mD", D.cabinet.depth),
      shelf: pos(s.shelfpos) ?? "right",
      openBase: s.mbottom === "bottom",
      qty: n("mQty", 1),
    },
  };
}
