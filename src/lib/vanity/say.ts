// Plain words that the page, the emails and the shop sheet share.
import { finishOf } from "./catalog";
import type { VanityDesign } from "./types";

/** What the panel really is: only Shinnoki is real wood. "" for a color we do not know. */
export function finishKind(id: string): string {
  const f = finishOf(id);
  if (!f) return "";
  return f.real ? "real wood veneer" : f.wood ? "wood look panel" : f.group === "stone" ? "stone look panel" : "one-color panel";
}
/** For the customer: "Sheer Beauty by Tafisa, wood look panel". */
export function finishWords(id: string): string {
  const f = finishOf(id);
  return f ? `${f.name} by ${f.brand}, ${finishKind(id)}` : "To choose";
}

/** What the total does not have in it. The email says the same words (supabase/functions/send-quote-form/mail.ts). */
export function notInPrice(piece: VanityDesign["piece"]): string {
  const more = piece === "cabinet" ? "delivery" : piece === "set" ? "stone top, sink, faucet, delivery" : "stone top, sink, faucet, mirror, delivery";
  return `Not in this price: ${more}, installation${piece === "cabinet" ? "" : ", connecting the water"} and sales tax. Your quote will list them.`;
}
/** The same outside our boroughs, where we deliver and somebody else installs. `delivery`: "about $200". */
export function notInPriceAway(piece: VanityDesign["piece"], state: string, delivery: string): string {
  const more = piece === "cabinet" ? "" : piece === "set" ? "stone top, sink, faucet and " : "stone top, sink, faucet, mirror and ";
  return `Not in this price: ${more}sales tax. Delivery to ${state}: ${delivery}. Your own installer puts it in${piece === "cabinet" ? "" : " and connects the water"}.`;
}
