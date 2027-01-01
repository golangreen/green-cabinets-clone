// Price my plans: the makers of our door finishes, our main three first (the same words and
// order as the vanity designer), and one list of every finish with both filters: maker and look.
import { FINISH_LOOKS, FINISH_TAB_BLURBS, finishLook, finishTabs, type FinishLook, type FinishTab } from "./finishTabs";
import type { FinishInfo } from "./finishLookup";

export type MakerId = FinishTab | "all";

const ORDER: Array<{ id: FinishTab; name: string; words: string }> = [
  { id: "Shinnoki", name: "Shinnoki", words: "Real wood" },
  { id: "Egger", name: "Egger", words: "Plain and wood" },
  { id: "Tafisa", name: "Tafisa", words: "Wood looks" },
  { id: "More", name: "More makers", words: "Extra tough" },
  { id: "Painted", name: "Painted", words: "Painted doors" },
];

export interface Maker {
  id: MakerId;
  name: string;
  /** Two plain words about it. */
  words: string;
  /** One line over its list. */
  about: string;
  items: FinishInfo[];
}

/** Every maker with its finishes, and "All colors" last. */
export function finishMakers(): Maker[] {
  const tabs = finishTabs();
  const makers = ORDER.flatMap((m): Maker[] => {
    const items = tabs.find((t) => t.id === m.id)?.items;
    return items?.length ? [{ ...m, about: FINISH_TAB_BLURBS[m.id], items }] : [];
  });
  const items = makers.flatMap((m) => m.items);
  return [...makers, { id: "all", name: "All colors", words: "Every maker", about: "Every color we have, from every maker.", items }];
}

/** The looks this maker has something in. */
export function looksOf(items: FinishInfo[]): typeof FINISH_LOOKS {
  const has = new Set<FinishLook>(items.map(finishLook));
  return FINISH_LOOKS.filter((l) => has.has(l.id));
}

/** One short row: the last picks that are not our lead ones, then the leads, never losing the one in use. */
export function shortRow(leads: string[], recent: string[], value: string, total = leads.length): string[] {
  const extra = recent.filter((id) => !leads.includes(id));
  if (value && !leads.includes(value) && !extra.includes(value)) extra.unshift(value);
  const room = Math.max(0, total - extra.length);
  const kept = leads.slice(0, room);
  if (leads.includes(value) && !kept.includes(value) && room > 0) kept[room - 1] = value;
  return [...extra, ...kept];
}

/** The last few picks from a full list, newest first. One already there keeps its place, so nothing jumps. */
export function addRecent(recent: string[], id: string, leads: string[], max = 3): string[] {
  if (!id || leads.includes(id) || recent.includes(id)) return recent;
  return [id, ...recent].slice(0, max);
}
