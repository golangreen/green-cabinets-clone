// Price my plans: the words of the owner's cost rows (the owner email and the review page),
// so a row never names stone or a delivery the job does not have.

import { bringsIt } from "./area.ts";
import type { ProjectSpec } from "./types.ts";

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** What others make or bring in this job: "Stone and delivery". Empty when there is nothing. `added`: the owner added items by hand. */
export function outsourcedWords(lines: Array<{ key: string; sub: number }>, added = false): string {
  const paid = lines.filter((l) => l.sub > 0);
  const stone = (l: { key: string }) => l.key === "counter-sf" || l.key === "sink-cutout-ea";
  const names = [
    paid.some(stone) ? "stone" : "",
    paid.some((l) => l.key === "delivery-ea") ? "delivery" : "",
    paid.some((l) => !stone(l) && l.key !== "delivery-ea") ? "parts from others" : "",
    added ? "added items" : "",
  ].filter(Boolean);
  const last = names.pop();
  return last ? cap(names.length ? `${names.join(", ")} and ${last}` : last) : "";
}

/** The lines that belong to the whole job, not to a room. */
export function projectWords(spec: Pick<ProjectSpec, "install" | "pickup" | "far">): string {
  return bringsIt(spec) ? "Design and delivery" : "Design";
}

/** The row for a price held level with the next size down (more) or up (a little less). */
export function heldWords(added: number): string {
  return `Held at the price of a slightly ${added < 0 ? "bigger" : "smaller"} kitchen`;
}
