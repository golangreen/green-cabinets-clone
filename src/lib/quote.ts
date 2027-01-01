/** Opens the site-wide quote form (mounted once, in the Header). */
export const QUOTE_EVENT = "gc:open-quote";

/** On the vanity designer the design is the quote: every quote button there goes to its last step. */
export const QUOTE_STEP_EVENT = "gc:vanity-quote-step";

export function openQuote() {
  window.dispatchEvent(new Event(QUOTE_EVENT));
}
