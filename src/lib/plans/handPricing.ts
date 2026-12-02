// Price my plans: which jobs are priced by hand, with the reason the screens show.
// No screen or store code in here: the website and the iPhone app's bundled engine share it.
import type { CustomerPrice, ProjectSpec } from "@plans/types.ts";

/** Restaurants, offices, shops and buildings: priced by hand, never an instant range. */
export const BUSINESS_REASON = "We price restaurants, offices, shops and buildings by hand, so every detail is right.";

/** The price with the hand-priced reasons the screens show (big jobs from pricing, business jobs here too). */
export function withHandPricing(spec: ProjectSpec, price: CustomerPrice | null): CustomerPrice | null {
  if (!price || price.handPriced) return price;
  if ((spec as ProjectSpec & { projectType?: string }).projectType === "business") return { ...price, handPriced: { reason: BUSINESS_REASON } };
  return price;
}
