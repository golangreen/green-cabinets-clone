// "Your estimate: $18,500 to $22,000", updating as choices change. Jobs we
// price by hand (very big ones, or plans sent as they are) say so instead.
import type { CustomerPrice } from "@plans/types.ts";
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
}: {
  price: CustomerPrice | null;
  failed: boolean;
  retry?: () => void;
  label?: string;
  className?: string;
  /** Plans sent as they are, with no rooms: priced by hand. */
  handOnly?: boolean;
}) {
  const hand = handOnly || Boolean(price?.handPriced);
  return (
    <div className={cn("min-w-0", className)}>
      <p className="font-display text-[0.72rem] uppercase tracking-[0.18em] text-stone">{hand ? "Your price" : label}</p>
      <p
        aria-live="polite"
        aria-atomic="true"
        className={cn("plan-figures font-lux leading-tight text-ivory", hand ? "text-[1.15rem] sm:text-[1.3rem]" : "truncate text-[1.45rem] sm:text-[1.7rem]")}
      >
        {hand ? (
          handOnly ? HAND_ONLY_TITLE : HAND_PRICED_TITLE
        ) : price ? (
          formatRange(price.total)
        ) : failed ? (
          <button type="button" onClick={retry} className="font-display text-[0.92rem] text-ivory/80 underline underline-offset-4">
            Price is taking a moment. Tap to try again
          </button>
        ) : (
          <span className="font-display text-[0.95rem] text-ivory/60">Working out your price</span>
        )}
      </p>
    </div>
  );
}

export default PriceLine;
