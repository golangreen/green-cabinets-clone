import { ResponsiveSheet } from "@/components/plans/ui";
import { dollars, priceOf } from "@/lib/vanity/price";
import { notInPrice, notInPriceAway } from "@/lib/vanity/say";
import { awayPlace, deliveryWords, useContact } from "./contact";
import { useVanity } from "./store";

export function PriceSheet({ open, onClose, onQuote }: { open: boolean; onClose: () => void; onQuote: () => void }) {
  const design = useVanity((s) => s.design);
  const p = priceOf(design);
  const mirror = design.piece === "cabinet";
  const place = awayPlace(useContact((s) => s.contact));
  const delivery = place && deliveryWords(design, place);
  const notIn = (place ? notInPriceAway(design.piece, place.name, "").split(" Delivery to")[0] : notInPrice(design.piece)).replace("Not in this price: ", "");
  return (
    <ResponsiveSheet
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title="Your cabinet estimate"
      footer={
        <button type="button" className="lux-btn w-full" onClick={onQuote}>
          Get my quote
        </button>
      }
    >
      <dl className="font-display text-ivory">
        {p.lines.map((l) => (
          <div key={l.label} className="flex items-baseline justify-between gap-4 border-b border-white/10 py-3">
            <dt className="text-[1rem]">
              {l.label}
              {l.note && <span className="block text-[0.9rem] text-ivory/70">{l.note}</span>}
            </dt>
            <dd className="plan-figures text-[1rem]">{dollars(l.amount)}</dd>
          </div>
        ))}
        <div className="flex items-baseline justify-between gap-4 py-3">
          <dt className="text-[1.05rem] font-medium">Total</dt>
          <dd className="plan-figures text-[1.4rem] font-semibold">{dollars(p.total)}</dd>
        </div>
        {delivery && (
          <div className="flex items-baseline justify-between gap-4 border-t border-white/10 py-3">
            <dt className="text-[1rem]">
              Delivery to {place.name}
              <span className="block text-[0.9rem] text-ivory/70">Your own installer puts it in</span>
            </dt>
            <dd className="plan-figures shrink-0 text-right text-[1rem]">{delivery.price === null ? "In your quote" : `About ${dollars(delivery.price)}`}</dd>
          </div>
        )}
        {delivery && delivery.price !== null && (
          <div className="flex items-baseline justify-between gap-4 border-t border-white/10 py-3">
            <dt className="text-[1.05rem] font-medium">With delivery</dt>
            <dd className="plan-figures text-[1.4rem] font-semibold">{dollars(p.total + delivery.price)}</dd>
          </div>
        )}
      </dl>
      <div className="mt-3 space-y-4 font-display text-[0.98rem] leading-snug text-ivory/80">
        <p>
          <span className="mb-1 block font-medium text-ivory">In this price</span>
          {mirror ? "The mirror cabinet and its color." : "The cabinet, drawers, color and handles."}
        </p>
        <p>
          <span className="mb-1 block font-medium text-ivory">Not in this price</span>
          {notIn.charAt(0).toUpperCase() + notIn.slice(1)}
        </p>
        {!place && (
          <p>
            <span className="mb-1 block font-medium text-ivory">Not in New York City?</span>
            We deliver vanities anywhere in the USA. Type your ZIP code when you get your quote, and you see the delivery price.
          </p>
        )}
      </div>
      <p className="mt-5 font-display text-[0.92rem] leading-snug text-ivory/70">This is an estimate. The final price comes after we {place ? "check your sizes with you" : "measure"}.</p>
    </ResponsiveSheet>
  );
}
