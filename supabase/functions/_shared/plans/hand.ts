// Price my plans: why there is no price on screen yet, in the customer's own case.
// Shared by the design page and the emails, so both always say the same.

import type { ProjectSpec } from "./types.ts";

/** Plans alone, a business, or a very big job. */
export function handPricedWords(spec: Pick<ProjectSpec, "areas" | "projectType">): string {
  const what = !spec.areas.length ? "your plans" : spec.projectType === "business" ? "business projects" : "projects this size";
  return `We price ${what} by hand. You will hear from us within 1 business day.`;
}
