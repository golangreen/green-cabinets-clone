// Price my plans: where we design, measure and install. Shared by the customer
// pages and the server, so both always agree on what "outside New York City" is.

import type { ProjectSpec } from "./types.ts";

/** Manhattan, Staten Island, Queens and Brooklyn ZIPs (104, the Bronx, is not one of ours). */
export function inOurBoroughs(zip: string): boolean {
  return /^(100|101|102|103|111|112|113|114|116)/.test(zip) || ["11001", "11004", "11005"].includes(zip);
}

/** Delivery only, to a ZIP outside our four boroughs: the distance is checked and its delivery price told first. */
export function needsDeliveryCheck(spec: Pick<ProjectSpec, "install"> | null | undefined, zip: string | null | undefined): boolean {
  const z = String(zip || "").trim().slice(0, 5);
  return spec?.install === false && /^\d{5}$/.test(z) && !inOurBoroughs(z);
}
