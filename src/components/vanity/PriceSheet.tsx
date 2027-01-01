import { ResponsiveSheet } from "@/components/plans/ui";
import { dollars, priceOf } from "@/lib/vanity/price";
import { useVanity } from "./store";

export function PriceSheet({ open, onClose, onQuote }: { open: boolean; onClose: () => void; onQuote: () => void }) {
  const design = useVanity((s) => s.design);
  const p = priceOf(design);
  const mirror = design.piece === "cabinet";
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
      </dl>
      <div className="mt-3 space-y-4 font-display text-[0.98rem] leading-snug text-ivory/80">
        <p>
          <span className="mb-1 block font-medium text-ivory">In this price</span>
          {mirror ? "The mirror cabinet and its color." : "The cabinet, drawers, color and handles."}
        </p>
        <p>
          <span className="mb-1 block font-medium text-ivory">Not in this price</span>
          {mirror ? "Delivery, installation and sales tax." : `Stone top, sink, faucet, ${design.piece === "set" ? "" : "mirror, "}delivery, installation and sales tax.`} Your quote lists them.
        </p>
      </div>
      <p className="mt-5 font-display text-[0.92rem] leading-snug text-ivory/70">This is an estimate. The final price comes after we measure.</p>
    </ResponsiveSheet>
  );
}
