// Delivery of a vanity anywhere in the USA. We install only in our four boroughs (contact.ts BOROUGHS).

/**
 * Dollars to deliver one vanity or mirror cabinet, by state: the table of the old designer.
 * Golan sets these: never change them here without asking.
 */
export const DELIVERY: Record<string, number> = { "New York": 150, "New Jersey": 200, Connecticut: 250, Pennsylvania: 300 };
export const DELIVERY_OTHER = 400;
/** Too far for one price: we ask the carrier. */
const ASK = ["Alaska", "Hawaii", "Puerto Rico"];

/** State by the first three digits of the ZIP (USPS). The first match wins. */
const STATES: Array<[from: number, to: number, name: string]> = [
  [5, 5, "New York"], [6, 7, "Puerto Rico"], [9, 9, "Puerto Rico"], [10, 27, "Massachusetts"], [28, 29, "Rhode Island"], [30, 38, "New Hampshire"], [39, 49, "Maine"], [55, 55, "Massachusetts"], [50, 59, "Vermont"],
  [60, 69, "Connecticut"], [70, 89, "New Jersey"], [100, 149, "New York"], [150, 196, "Pennsylvania"], [197, 199, "Delaware"], [201, 201, "Virginia"], [200, 205, "Washington, D.C."], [206, 219, "Maryland"],
  [220, 246, "Virginia"], [247, 268, "West Virginia"], [270, 289, "North Carolina"], [290, 299, "South Carolina"], [300, 319, "Georgia"], [320, 339, "Florida"], [341, 342, "Florida"], [344, 344, "Florida"], [346, 347, "Florida"], [349, 349, "Florida"],
  [350, 369, "Alabama"], [370, 385, "Tennessee"], [386, 397, "Mississippi"], [398, 399, "Georgia"], [400, 427, "Kentucky"], [430, 459, "Ohio"], [460, 479, "Indiana"], [480, 499, "Michigan"], [500, 528, "Iowa"],
  [530, 549, "Wisconsin"], [550, 567, "Minnesota"], [570, 577, "South Dakota"], [580, 588, "North Dakota"], [590, 599, "Montana"], [600, 629, "Illinois"], [630, 658, "Missouri"], [660, 679, "Kansas"], [680, 693, "Nebraska"],
  [700, 714, "Louisiana"], [716, 729, "Arkansas"], [733, 733, "Texas"], [730, 749, "Oklahoma"], [750, 799, "Texas"], [800, 816, "Colorado"], [820, 831, "Wyoming"], [832, 838, "Idaho"], [840, 847, "Utah"], [850, 865, "Arizona"],
  [870, 884, "New Mexico"], [885, 885, "Texas"], [889, 898, "Nevada"], [900, 961, "California"], [967, 968, "Hawaii"], [970, 979, "Oregon"], [980, 994, "Washington"], [995, 999, "Alaska"],
];

export interface Place {
  zip: string;
  /** "New Jersey" */
  name: string;
}

/** null: not a ZIP we can deliver to. */
export function placeOf(zip: string): Place | null {
  if (!/^\d{5}$/.test(zip)) return null;
  if (zip === "06390") return { zip, name: "New York" }; // Fishers Island
  const n = Number(zip.slice(0, 3));
  const s = STATES.find(([from, to]) => n >= from && n <= to);
  return s ? { zip, name: s[2] } : null;
}

/** Dollars for the delivery, or null when we price it by hand. */
export function deliveryTo(place: Place, pieces: number): number | null {
  if (pieces > 1 || ASK.includes(place.name)) return null;
  return DELIVERY[place.name] ?? DELIVERY_OTHER;
}

/** The borough of a ZIP where we measure and install. */
export function boroughOf(zip: string): "Brooklyn" | "Manhattan" | "Queens" | "Staten Island" | null {
  if (!/^\d{5}$/.test(zip)) return null;
  const n = Number(zip.slice(0, 3));
  if (n >= 100 && n <= 102) return "Manhattan";
  if (n === 103) return "Staten Island";
  if (n === 112) return "Brooklyn";
  return n === 111 || n === 113 || n === 114 || n === 116 || zip === "11004" || zip === "11005" ? "Queens" : null;
}
