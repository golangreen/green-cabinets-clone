// Price my plans: where we design, measure and install. Shared by the customer
// pages and the server, so both always agree on what "outside New York City" is.

import type { ProjectSpec } from "./types.ts";

/** Manhattan, Staten Island, Queens and Brooklyn ZIPs (104 is not one of ours). */
export function inOurBoroughs(zip: string): boolean {
  return /^(100|101|102|103|111|112|113|114|116)/.test(zip) || ["11001", "11004", "11005"].includes(zip);
}

/** How the customer gets it: we bring and install it, we only bring it, or they pick it up from us. */
export type Handover = "install" | "deliver" | "pickup";

/** Missing means installed by us. */
export function handover(spec: Pick<ProjectSpec, "install" | "pickup"> | null | undefined): Handover {
  if (spec?.install !== false) return "install";
  return spec.pickup ? "pickup" : "deliver";
}

/** The same job with another way to get it. `pickup` is only written when it is one. */
export function withHandover<T extends Pick<ProjectSpec, "install" | "pickup">>(spec: T, how: Handover): T {
  const { pickup: _was, ...rest } = spec;
  return { ...rest, install: how === "install", ...(how === "pickup" ? { pickup: true } : {}) } as T;
}

/** There is a delivery in the price. Not for a pick up, and not when its price is told later (`far`). */
export function bringsIt(spec: Pick<ProjectSpec, "install" | "pickup" | "far"> | null | undefined): boolean {
  const how = handover(spec);
  return how === "install" || (how === "deliver" && !spec?.far);
}

/** What the price covers, in one sentence (emails and proposals). `away`: its delivery price comes later. */
export function coversWords(how: Handover, away = false): string {
  if (how === "install") return "Design, building, delivery and installation";
  return how === "pickup" || away ? "Design and building" : "Design, building and delivery";
}

/** What the price leaves out, as a sentence. Empty when we do it all. */
export function notCoveredWords(how: Handover, away = false): string {
  if (how === "install") return "";
  return how === "pickup" || away ? "Delivery and installation are not included." : "Installation is not included.";
}

/** They pick it up. We have no shop to walk into, so a day is always set first. */
export const PICKUP_WORDS = "You pick it up in Brooklyn, by appointment. We tell you when it is ready and where to come.";

/** Delivery only, to a ZIP outside our four boroughs: the distance is checked and its delivery price told first. */
export function needsDeliveryCheck(spec: Pick<ProjectSpec, "install" | "pickup"> | null | undefined, zip: string | null | undefined): boolean {
  const z = String(zip || "").trim().slice(0, 5);
  return handover(spec) === "deliver" && /^\d{5}$/.test(z) && !inOurBoroughs(z);
}

/** The job as it is priced for this ZIP: the ZIP decides `far`, never what was sent. */
export function forZip<T extends Pick<ProjectSpec, "install" | "pickup" | "far">>(spec: T, zip: string | null | undefined): T {
  const { far: _was, ...rest } = spec;
  return { ...rest, ...(needsDeliveryCheck(spec, zip) ? { far: true } : {}) } as T;
}
