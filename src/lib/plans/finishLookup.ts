// Price my plans: resolve a finish / countertop id to what screens, drawings and the 3D scene need.
import { ALL_PANELS, PANELS_BY_BRAND } from "@/data/finishes";
import type { MaterialPanel } from "@/types/materials";
import { PAINT_COLORS, TIER_WORDS, tierOf, type FinishTier } from "@plans/catalog.ts";

export interface FinishInfo {
  id: string;
  name: string;
  /** "Tafisa", "Shinnoki", "Egger", "Raphael Stone", "Paint" ... */
  brand: string;
  kind: "panel" | "paint" | "stone";
  tier: FinishTier;
  /** Customer words for the tier ("Real wood veneer"). */
  tierWords: string;
  /** Supplier photo, large (may need the /swatch proxy for WebGL). */
  image?: string;
  /** Supplier photo, small. */
  thumb?: string;
  /** We have the supplier's own photo. Without one the color on screen is close, not exact. */
  realPhoto: boolean;
  /** Flat color when there is no photo (Egger, paint). */
  hex?: string;
  /** Supplier codes, owner-facing. */
  codes: string[];
  category?: string;
  /** Wood grain look (drives the 3D grain direction and the AI prompt). */
  woodgrain: boolean;
}

const byId = new Map<string, MaterialPanel>(ALL_PANELS.map((p) => [p.id, p]));

// Whole words, so "Alpine White" and "Cashmere Grey" get no wood grain.
const WOOD_WORDS = /\b(oak|walnut|maple|cherry|ash|elm|larch|sapele|triba|eucalyptus|acacia|teak|pine)\b|wood/i;

export function lookupFinish(id: string): FinishInfo | undefined {
  if (!id) return undefined;
  if (id.startsWith("paint:")) {
    const p = PAINT_COLORS.find((c) => c.id === id);
    if (!p) return undefined;
    return { id, name: p.name, brand: "Paint", kind: "paint", tier: "paint", tierWords: TIER_WORDS.paint, hex: p.hex, realPhoto: false, codes: [], woodgrain: false };
  }
  const p = byId.get(id);
  if (!p) return undefined;
  const stone = p.brand === "Raphael Stone";
  const image = p.hiRes || undefined;
  const thumb = p.thumb || undefined;
  const hex = p.swatchHex && p.swatchHex.startsWith("#") ? p.swatchHex : undefined;
  const tier = tierOf(id);
  return {
    id,
    name: p.name.replace(/&amp;/g, "&"),
    brand: p.brand,
    kind: stone ? "stone" : "panel",
    tier,
    tierWords: stone ? "Stone" : TIER_WORDS[tier],
    image,
    thumb,
    realPhoto: Boolean(image || thumb),
    hex,
    codes: p.codes,
    category: p.category,
    woodgrain: !stone && (WOOD_WORDS.test(p.name) || WOOD_WORDS.test(p.category) || /woodgrain|knotted|aspen/i.test(`${p.category} ${p.finish}`)),
  };
}

/** Door / panel finishes by supplier, leading suppliers first (Raphael Stone is countertops only). */
export function finishGroups(): Array<{ brand: string; items: FinishInfo[] }> {
  const order = ["Tafisa", "Shinnoki", "Egger", "Wilsonart", "AGT"] as const;
  return order
    .map((b) => ({ brand: b as string, items: (PANELS_BY_BRAND[b] || []).map((p) => lookupFinish(p.id)).filter(Boolean) as FinishInfo[] }))
    .filter((g) => g.items.length);
}

export function counterOptions(): FinishInfo[] {
  return (PANELS_BY_BRAND["Raphael Stone"] || []).map((p) => lookupFinish(p.id)).filter(Boolean) as FinishInfo[];
}

/**
 * Supplier photo through our own same-origin proxy so WebGL can read it
 * (supplier servers send no CORS headers). worker/index.ts serves /swatch.
 */
export function swatchUrl(url: string | undefined, width = 1024): string | undefined {
  if (!url) return undefined;
  if (url.startsWith("/") || url.startsWith("data:") || url.startsWith("blob:")) return url;
  return `/swatch?w=${width}&u=${encodeURIComponent(url)}`;
}

/**
 * Our own small copy of a finish's supplier photo (scripts/build-first-looks.mjs). It shows at once,
 * before the supplier's server has answered.
 */
export function firstLookUrl(info: Pick<FinishInfo, "id" | "realPhoto"> | undefined): string | undefined {
  return info?.realPhoto ? `/finishes/plans/${info.id}.webp` : undefined;
}
