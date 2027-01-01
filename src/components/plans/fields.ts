// What every box to type in shares.
import { createContext } from "react";

/** A box to type in: an outline and example words everybody can see (3 to 1 and 4.5 to 1 or better on our dark pages). */
export const FIELD =
  "h-12 rounded-xl border bg-white/[0.04] px-4 font-display text-ivory placeholder:text-ivory/60 focus:outline-none focus-visible:outline-2 focus-visible:outline-brass";
/** Its outline: calm, or asking for another look. */
export const fieldEdge = (trouble: boolean) => (trouble ? "border-[#E39B7B]" : "border-white/40");

/**
 * True once the person pressed the sheet's main button while a size was missing
 * or unreadable: every such box then says so in red. The boxes carry
 * `data-size-trouble`, so the sheet can find the first one and go there.
 */
export const SizesAsked = createContext(false);
