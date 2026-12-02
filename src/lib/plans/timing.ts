// Price my plans: when the customer wants the job, in the words the owner reads.
// No screen or store code in here: the website and the iPhone app's bundled engine share it.

export type Timing = "asap" | "1-3" | "3-6" | "pricing";

export const TIMING_WORDS: Record<Timing, string> = {
  asap: "As soon as possible",
  "1-3": "In 1 to 3 months",
  "3-6": "In 3 to 6 months",
  pricing: "Just pricing for now",
};
