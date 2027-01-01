// "Your estimate: $18,500 to $22,000", updating as choices change. Jobs we
// price by hand (very big ones, or plans sent as they are) say so instead.
import type { CustomerPrice } from "@plans/types.ts";
import { RotateCw } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatRange } from "./describe";

/** Big jobs and business jobs alike: the reason under it says which. */
export const HAND_PRICED_TITLE = "We price this project by hand";
export const HAND_ONLY_TITLE = "We price your plans by hand";

export function PriceLine({
  price,
  failed,
  retry,
  label = "Your estimate",
  className,
  handOnly,
  row,
}: {
  price: CustomerPrice | null;
  failed: boolean;
  retry?: () => void;
  label?: string;
  className?: string;
  /** Plans sent as they are, with no rooms: priced by hand. */
  handOnly?: boolean;
  /** One line: the label left, the price right. */
  row?: boolean;
}) {
  const hand = handOnly || Boolean(price?.handPriced);
  return (
    <div data-hand={hand || undefined} className={cn("plan-price min-w-0", row && "flex flex-wrap items-baseline justify-between gap-x-3", className)}>
      {(hand || label) && <p className="plan-price-label font-display text-[0.75rem] uppercase tracking-[0.16em] text-stone">{hand ? "Your price" : label}</p>}
      {/* Never cut: a long price wraps onto a second line, never inside a number (plan-figures). */}
      <p
        aria-live="polite"
        aria-atomic="true"
        className={cn(
          "plan-figures font-lux leading-tight text-ivory [text-wrap:balance]",
          hand ? "text-[1.1rem] sm:text-[1.3rem]" : row ? "text-[1.3rem]" : "text-[1.2rem] min-[390px]:text-[1.35rem] sm:text-[1.7rem]",
        )}
      >
        {hand ? (
          handOnly ? HAND_ONLY_TITLE : HAND_PRICED_TITLE
        ) : price ? (
          formatRange(price.total)
        ) : failed ? (
          <button type="button" onClick={retry} className="inline-flex min-h-[44px] items-center gap-2 text-left font-display text-[0.95rem] leading-snug text-ivory">
            <RotateCw className="h-4 w-4 shrink-0 text-brass" aria-hidden="true" />
            <span className="underline underline-offset-4">Price did not load. Try again</span>
          </button>
        ) : (
          <span className="font-display text-[0.95rem] text-ivory/60">Working out your price</span>
        )}
      </p>
    </div>
  );
}

export default PriceLine;
