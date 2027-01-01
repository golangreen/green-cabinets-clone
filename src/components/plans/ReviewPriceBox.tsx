// Price my plans (owner review): the numbers that matter, the final price, and the one Send button.
import { AlertTriangle, Check, CircleDot, Loader2, RefreshCw, Send, ThumbsDown, Trophy } from "lucide-react";
import type { Handover } from "@plans/area.ts";
import type { CostReport } from "@plans/types.ts";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { longDate, money, moneyRange, pct } from "./ProposalFormat";
import { Field, SelectInput } from "./ReviewFields";
import { paymentSchedule, roundPrice } from "@plans/sell.ts";
import type { QuoteStatus } from "@/lib/plans/api";

export type ScheduleKind = "homeowner" | "contractor";

/** The final price that went out last (what the customer's page shows now). */
export interface SentFinal {
  price: number;
  sentAt?: string;
  note?: string;
  schedule?: ScheduleKind;
}

/**
 * The Send button's words. Before anything went out: "Send final price". After: "Send again"
 * (quiet, nothing changed) until the price, schedule, note or the design changes.
 */
export function sendWords(final: number, sent: SentFinal | null | undefined, s: { schedule: ScheduleKind; note: string; hasDraft?: boolean }): { changed: boolean; label: string; phone: string } {
  if (!sent) return { changed: true, label: "Send final price", phone: `Send ${money(final)}` };
  const priceChanged = final !== sent.price;
  const changed = priceChanged || Boolean(s.hasDraft) || (sent.schedule !== undefined && s.schedule !== sent.schedule) || s.note.trim() !== (sent.note || "").trim();
  if (!changed) return { changed, label: "Send again", phone: "Send again" };
  return { changed, label: priceChanged ? "Send the new price" : "Send the changes", phone: `Send ${money(final)}` };
}

/** "Sarah's page", or "The customer's page" without a name. */
export function pageOf(name?: string): string {
  const first = (name || "").trim().split(/\s+/)[0];
  return first ? `${first}'s page` : "The customer's page";
}

/** What the customer's page shows while the owner's changes wait. */
export function stillShows(sent: SentFinal | null | undefined): string {
  if (!sent) return "the design as it was sent";
  return sent.sentAt ? `the ${money(sent.price)} price sent ${longDate(sent.sentAt)}` : `the ${money(sent.price)} price sent before`;
}

interface Props {
  /** How they get it: the payment steps follow it. */
  how?: Handover;
  report: CostReport;
  /** $ the customer already paid as a design fee: the schedule is on the price minus this. */
  credit?: number;
  /** How the design was paid for. */
  paidWith?: "free" | "design" | "monthly";
  /** The range the customer was shown when they sent the plans. */
  customerSaw?: { low: number; high: number };
  /** The customer saw "priced by hand" instead of a range. */
  customerSawHand?: boolean;
  finalText: string;
  onFinalText: (v: string) => void;
  schedule: ScheduleKind;
  onSchedule: (v: ScheduleKind) => void;
  note: string;
  onNote: (v: string) => void;
  status: QuoteStatus;
  /** Edits not priced yet (the prices update on their own a moment after an edit). */
  dirty: boolean;
  /** Prices are being updated right now. */
  updating: boolean;
  /** The last update failed: plain words. */
  updateError?: string | null;
  onRetryUpdate: () => void;
  busy: null | "send" | "status" | "load";
  sent?: SentFinal | null;
  /** Saved edits the customer has not been sent yet (the server keeps them as a draft). */
  hasDraft?: boolean;
  customerName?: string;
  /** Open the Send confirmation. */
  onAskSend: () => void;
  onStatus: (s: QuoteStatus) => void;
}

export const parseMoney = (s: string): number => {
  const n = Number(String(s).replace(/[^0-9.]/g, ""));
  return Number.isFinite(n) ? Math.round(n) : 0;
};

/** True when the owner can send now: a price, every edit priced, nothing in flight. */
export function canSendFinal(final: number, s: { dirty: boolean; updating: boolean; updateError?: string | null; busy: Props["busy"] }): boolean {
  return final > 0 && !s.dirty && !s.updating && !s.updateError && !s.busy;
}

export function ReviewPriceBox(p: Props) {
  const t = p.report.totals;
  const final = parseMoney(p.finalText);
  const profit = final - t.floor;
  const margin = final > 0 ? profit / final : 0;
  const below = final > 0 && final < t.floor;
  const credit = Math.min(final, Math.max(0, p.credit || 0));
  const rows = paymentSchedule(p.schedule, final - credit, p.how ?? "install");
  const range = p.customerSaw || p.report.customer.total;
  const canSend = canSendFinal(final, p);
  const words = sendWords(final, p.sent, { schedule: p.schedule, note: p.note, hasDraft: p.hasDraft });
  const tile = "rounded-lg bg-foreground/[0.04] px-3 py-2";
  const tileLabel = "text-[0.66rem] uppercase tracking-[0.14em] text-muted-foreground";

  return (
    <section aria-labelledby="price-title" className="pp-noprint rounded-2xl border border-border bg-card p-5">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="price-title" className="!font-display text-[0.72rem] !font-medium uppercase !tracking-[0.2em] text-primary">
          Final price
        </h2>
        <button type="button" onClick={() => p.onFinalText(roundPrice(t.sell).toLocaleString("en-US"))} className="pp-num font-display text-[0.8rem] text-muted-foreground underline decoration-border underline-offset-4 hover:text-foreground">
          Use computed {money(roundPrice(t.sell))}
        </button>
      </div>

      <label className="mt-2.5 block">
        <span className="sr-only">Final price in dollars</span>
        <span className="relative block">
          <span className="pointer-events-none absolute inset-y-0 left-4 flex items-center font-lux text-[2rem] text-muted-foreground">$</span>
          <input
            type="text"
            inputMode="numeric"
            value={p.finalText}
            onChange={(e) => p.onFinalText(e.target.value.replace(/[^0-9,]/g, ""))}
            onBlur={() => final > 0 && p.onFinalText(final.toLocaleString("en-US"))}
            className={`pp-num h-16 w-full rounded-xl border bg-input pl-10 pr-4 font-lux text-[2.3rem] leading-none text-foreground transition-colors focus:outline-none focus-visible:outline-none ${
              below ? "border-destructive" : "border-border focus:border-primary"
            }`}
          />
        </span>
      </label>

      {below && (
        <p role="alert" className="mt-3 flex gap-2 rounded-lg border border-destructive/60 bg-destructive/10 px-3 py-2 font-display text-[0.85rem] text-foreground">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden="true" />
          {money(t.floor - final)} below your floor. This job would lose money.
        </p>
      )}

      <dl className="pp-num mt-3 grid grid-cols-2 gap-2 font-display text-[0.95rem]">
        <div className={tile}>
          <dt className={tileLabel}>Profit at this price</dt>
          <dd className={`mt-0.5 ${profit < 0 ? "text-destructive" : "text-foreground"}`}>
            {money(profit)} <span className="text-[0.8rem] text-muted-foreground">{pct(margin, 1)}</span>
          </dd>
        </div>
        <div className={tile}>
          <dt className={tileLabel}>Floor, zero profit</dt>
          <dd className="mt-0.5 text-foreground">{money(t.floor)}</dd>
        </div>
        <div className={tile}>
          <dt className={tileLabel}>Cost</dt>
          <dd className="mt-0.5 text-foreground">{money(t.direct)}</dd>
        </div>
        <div className={tile}>
          <dt className={tileLabel}>Computed sell</dt>
          <dd className="mt-0.5 text-foreground">
            {money(t.sell)} <span className="text-[0.8rem] text-muted-foreground">{pct(t.margin, 1)}</span>
          </dd>
        </div>
        <div className={`${tile} col-span-2 flex items-baseline justify-between gap-3`}>
          <dt className={tileLabel}>Customer saw</dt>
          <dd className="text-muted-foreground">{p.customerSawHand ? "Priced by hand, no range" : moneyRange(range.low, range.high)}</dd>
        </div>
      </dl>

      <div className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-3">
        {p.paidWith && p.paidWith !== "free" && (
          <p className="rounded-lg bg-primary/10 px-3 py-2 font-display text-[0.84rem] text-foreground" data-testid="paid-with">
            {p.paidWith === "design"
              ? `Design fee paid: ${money(p.credit || 0)}. It comes off what they pay, so the schedule below is on ${money(final - credit)}.`
              : "Monthly plan member: this design was included."}
          </p>
        )}
        <Field label="Payment schedule">
          <SelectInput value={p.schedule} onChange={(v) => p.onSchedule(v as ScheduleKind)}>
            <option value="homeowner">Homeowner: 50, 40, 10</option>
            <option value="contractor">Contractor: 35, 30, 30, 5 net 30</option>
          </SelectInput>
        </Field>
        <ul className="pp-num grid grid-cols-[minmax(0,1fr)] gap-1.5 font-display text-[0.84rem]">
          {rows.map((r) => (
            <li key={r.label} className="grid grid-cols-[minmax(0,1fr)_2.25rem_4.8rem] items-baseline gap-x-2">
              <span className="min-w-0 text-foreground">
                {r.label}
                <span className="block text-[0.76rem] leading-snug text-muted-foreground">{r.when}</span>
              </span>
              <span className="text-right text-muted-foreground">{r.pct}%</span>
              <span className="text-right text-foreground">{money(r.amount)}</span>
            </li>
          ))}
        </ul>
        <Field label="Note to the customer" hint="Shown on their page and in the email. Optional.">
          <textarea
            value={p.note}
            onChange={(e) => p.onNote(e.target.value)}
            rows={2}
            placeholder="Thanks for sending your plans. We can measure next week."
            className="w-full rounded-lg border border-border bg-input px-3 py-2.5 font-display text-[0.95rem] text-foreground placeholder:text-muted-foreground/70 focus:border-primary focus:outline-none focus-visible:outline-none"
          />
        </Field>
      </div>

      <UpdateStatus dirty={p.dirty} updating={p.updating} error={p.updateError} onRetry={p.onRetryUpdate} />

      {p.hasDraft && !p.dirty && !p.updating && !p.updateError && (
        <div role="status" className="mt-4 rounded-lg border border-primary/50 bg-primary/[0.08] px-3 py-2.5 font-display text-[0.85rem] leading-snug">
          <p className="flex items-center gap-2 font-medium text-foreground">
            <CircleDot className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            Changes not sent yet
          </p>
          <p className="pp-num mt-1 text-muted-foreground">
            {pageOf(p.customerName)} still shows {stillShows(p.sent)}.
          </p>
        </div>
      )}

      {p.sent && !p.hasDraft && (
        <p className="pp-num mt-4 flex items-center gap-2 font-display text-[0.85rem] text-muted-foreground">
          <Check className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
          <span>
            Sent {money(p.sent.price)}
            {p.sent.sentAt ? ` on ${longDate(p.sent.sentAt)}` : ""}. {words.changed ? "Your changes are not sent yet." : "Sending again replaces it."}
          </span>
        </p>
      )}

      {/* Brass only when there is something new to send; "Send again" stays quiet. */}
      <button
        type="button"
        disabled={!canSend}
        onClick={p.onAskSend}
        className={`${words.changed ? "lux-btn" : "lux-btn-ghost"} mt-4 w-full !min-h-[52px] disabled:cursor-not-allowed disabled:opacity-50`}
      >
        <Send className="h-4 w-4" aria-hidden="true" />
        {p.busy === "send" ? "Sending" : words.label}
      </button>

      <StatusButtons status={p.status} busy={p.busy} hasFinal={Boolean(p.sent)} onStatus={p.onStatus} />
    </section>
  );
}

/** Quiet line under the numbers: prices update on their own a moment after an edit. */
function UpdateStatus({ dirty, updating, error, onRetry }: { dirty: boolean; updating: boolean; error?: string | null; onRetry: () => void }) {
  if (error) {
    return (
      <div role="alert" className="mt-4 rounded-lg border border-destructive/60 bg-destructive/10 px-3 py-2.5 font-display text-[0.85rem] text-foreground">
        {error}
        <button type="button" onClick={onRetry} className="lux-btn-ghost mt-2.5 w-full !min-h-11">
          <RefreshCw className="h-4 w-4" aria-hidden="true" /> Try again
        </button>
      </div>
    );
  }
  if (!dirty && !updating) return null;
  return (
    <p role="status" className="mt-4 flex items-center gap-2 font-display text-[0.85rem] text-muted-foreground">
      <Loader2 className="h-4 w-4 animate-spin text-primary motion-reduce:animate-none" aria-hidden="true" />
      Updating the prices with your changes
    </p>
  );
}

/** Won, Lost (and New, to undo either before a final price went out): real buttons. */
function StatusButtons({ status, busy, hasFinal, onStatus }: { status: QuoteStatus; busy: Props["busy"]; hasFinal: boolean; onStatus: (s: QuoteStatus) => void }) {
  const btn = "lux-btn-ghost !min-h-11 !gap-1.5 !px-2 text-[0.82rem] disabled:opacity-60";
  // Back to New would take a sent price off the customer's page, so it is offered only before one went out.
  const canReopen = !hasFinal && (status === "won" || status === "lost");
  return (
    <div className={`mt-3 grid gap-2 ${canReopen ? "grid-cols-3" : "grid-cols-2"}`}>
      <button type="button" onClick={() => onStatus("won")} disabled={busy !== null || status === "won"} aria-pressed={status === "won"} className={`${btn} ${status === "won" ? "!border-primary !text-primary" : ""}`}>
        <Trophy className="h-4 w-4" aria-hidden="true" /> Won
      </button>
      <button type="button" onClick={() => onStatus("lost")} disabled={busy !== null || status === "lost"} aria-pressed={status === "lost"} className={`${btn} ${status === "lost" ? "!border-foreground/60" : ""}`}>
        <ThumbsDown className="h-4 w-4" aria-hidden="true" /> Lost
      </button>
      {canReopen && (
        <button type="button" onClick={() => onStatus("new")} disabled={busy !== null} className={btn}>
          <CircleDot className="h-4 w-4" aria-hidden="true" /> New
        </button>
      )}
    </div>
  );
}

/** The one confirmation before an email goes to the customer (from the price box or the phone bar). */
export function SendConfirm({
  open,
  onOpenChange,
  price,
  floor,
  schedule,
  note,
  customerName,
  customerEmail,
  again = false,
  onSend,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  price: number;
  floor: number;
  schedule: ScheduleKind;
  note: string;
  customerName?: string;
  customerEmail?: string;
  /** The same price, schedule and note went out before: this sends the email again. */
  again?: boolean;
  onSend: () => void;
}) {
  const first = (customerName || "the customer").split(" ")[0];
  const below = price > 0 && price < floor;
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="font-lux text-[1.8rem] font-medium leading-tight">
            Send {money(price)} to {first}{again ? " again" : ""}?
          </AlertDialogTitle>
          <AlertDialogDescription className="font-display text-[0.95rem] leading-relaxed">
            {customerEmail ? `${customerEmail} gets` : "The customer gets"} an email with the link to the final proposal: the price, the {schedule === "contractor" ? "35, 30, 30, 5" : "50, 40, 10"} payment schedule
            {note.trim() ? " and your note" : ""}.{below ? " This price is below your floor." : ""}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="gap-2">
          <AlertDialogCancel className="rounded-full">Not yet</AlertDialogCancel>
          <AlertDialogAction
            className="rounded-full bg-primary text-primary-foreground hover:bg-primary/90"
            onClick={() => {
              onOpenChange(false);
              onSend();
            }}
          >
            Send it
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
