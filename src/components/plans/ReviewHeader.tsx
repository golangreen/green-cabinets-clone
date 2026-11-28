// Price my plans (owner review): who the customer is, how to reach them, where the lead stands.
import { useState } from "react";
import { CircleDot, Clock, Mail, MapPin, MessageSquare, Phone, RotateCcw, StickyNote } from "lucide-react";
import { longDate } from "./ProposalFormat";
import { pageOf, stillShows, type SentFinal } from "./ReviewPriceBox";
import type { QuoteStatus, Role as QuoteRole } from "@/lib/plans/api";

export interface ReviewCustomer {
  name?: string;
  email?: string;
  phone?: string;
  address?: string;
  zip?: string;
  timing?: string;
  notes?: string;
}

const ROLE_WORDS: Record<QuoteRole, string> = {
  homeowner: "Homeowner",
  designer: "Designer or architect",
  contractor: "Contractor or developer",
};

const CHIPS: Array<{ id: QuoteStatus; label: string }> = [
  { id: "new", label: "New" },
  { id: "sent", label: "Sent" },
  { id: "won", label: "Won" },
  { id: "lost", label: "Lost" },
];

const digits = (p: string) => p.replace(/[^\d+]/g, "");

/**
 * Where the lead stands, as plain text (not buttons: Won, Lost and New are real buttons in
 * the price box). The current step is bright with a brass dot; the others are quiet.
 */
export function StatusChips({ status }: { status: QuoteStatus }) {
  const steps = CHIPS.filter((c) => (status === "lost" ? c.id !== "won" : c.id !== "lost"));
  return (
    <div className="font-display text-[0.85rem]">
      <span className="text-[0.68rem] uppercase tracking-[0.18em] text-muted-foreground">Status</span>
      <ul className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1" aria-label="Status">
        {status === "draft" && <li className="text-muted-foreground">Not sent by the customer yet</li>}
        {steps.map((c, i) => {
          const on = c.id === status;
          return (
            <li
              key={c.id}
              aria-current={on ? "true" : undefined}
              className={`flex items-center gap-2 ${i > 0 ? "before:text-muted-foreground/40 before:content-['/']" : ""} ${on ? "font-medium text-foreground" : "text-muted-foreground/70"}`}
            >
              {on && <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-primary" />}
              {c.label}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export interface ReviewFlag {
  areaId: string;
  area: string;
  kind: string;
  text: string;
}

/** Things to look at before sending, from the server's checks. */
export function ReviewFlags({ flags }: { flags: ReviewFlag[] }) {
  if (!flags.length) return null;
  return (
    <section aria-labelledby="flags-title" className="pp-noprint rounded-2xl border border-primary/40 bg-primary/[0.06] p-5 sm:p-6">
      <h2 id="flags-title" className="!font-display text-[0.72rem] !font-medium uppercase !tracking-[0.2em] text-primary">
        Look at these first
      </h2>
      <ul className="mt-3 grid gap-2 font-display text-[0.92rem]">
        {flags.map((f, i) => (
          <li key={`${f.areaId}-${i}`} className="flex gap-2.5">
            <span aria-hidden="true" className="mt-[0.55em] h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
            <span>
              <a href={`#r-${f.areaId}`} className="text-foreground underline decoration-border underline-offset-4 hover:decoration-primary">
                {f.area}
              </a>
              <span className="text-muted-foreground">: {f.text}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * The owner's saved edits wait in a draft: the customer's page keeps what they have until the
 * final price goes out. Said at the top, so it is seen before anything else.
 */
export function DraftNotice({ customerName, sent, onUndoAll }: { customerName?: string; sent?: SentFinal | null; onUndoAll?: () => void }) {
  const [asking, setAsking] = useState(false);
  return (
    <section aria-labelledby="draft-title" className="pp-noprint rounded-2xl border border-primary/50 bg-primary/[0.07] p-5 sm:p-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0" role="status">
          <h2 id="draft-title" className="flex items-center gap-2 !font-display text-[0.72rem] !font-medium uppercase !tracking-[0.2em] text-primary">
            <CircleDot className="h-4 w-4 shrink-0" aria-hidden="true" />
            Changes not sent yet
          </h2>
          <p className="pp-num mt-2 font-display text-[0.95rem] leading-snug text-foreground">
            {pageOf(customerName)} still shows {stillShows(sent)}. Your changes reach it when you send the final price.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          {onUndoAll && !asking && (
            <button type="button" onClick={() => setAsking(true)} className="lux-btn-ghost !min-h-11 !px-4 text-sm">
              <RotateCcw className="h-4 w-4" aria-hidden="true" /> Undo all changes
            </button>
          )}
          <a href="#final-price" className="lux-btn-ghost !min-h-11 !px-4 text-sm lg:hidden">
            Go to the price
          </a>
        </div>
      </div>
      {onUndoAll && asking && (
        <div className="mt-4 flex flex-col gap-3 border-t border-primary/30 pt-4 sm:flex-row sm:items-center">
          <p className="font-display text-[0.9rem] text-foreground sm:flex-1">Go back to the design on their page? Your unsent changes are dropped.</p>
          <div className="flex gap-2">
            <button type="button" onClick={() => setAsking(false)} className="lux-btn-ghost !min-h-11 !px-4 text-sm">
              Keep them
            </button>
            <button
              type="button"
              onClick={() => {
                setAsking(false);
                onUndoAll();
              }}
              className="lux-btn-ghost !min-h-11 !border-destructive/60 !px-4 text-sm"
            >
              Undo all changes
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

export function ReviewHeader({
  customer,
  role,
  status,
  createdAt,
  sentAt,
  projectType,
}: {
  customer: ReviewCustomer;
  role: QuoteRole;
  status: QuoteStatus;
  createdAt: string;
  sentAt?: string;
  /** "Home" or "Business", when the design says. */
  projectType?: string;
}) {
  const place = [customer.address, customer.zip && !customer.address?.includes(customer.zip) ? customer.zip : ""].filter(Boolean).join(", ");
  const action = "flex min-h-11 items-center gap-2.5 rounded-full border border-border px-4 font-display text-[0.92rem] text-foreground transition-colors hover:border-foreground/40 active:scale-[0.98] print:min-h-0 print:border-0 print:px-0";
  return (
    <section aria-labelledby="customer-title" className="rounded-2xl border border-border bg-card p-5 sm:p-7 print:rounded-none print:border-0 print:p-0">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="lux-eyebrow flex flex-wrap items-center gap-x-2.5">
            <span>{ROLE_WORDS[role] || "Customer"}</span>
            {projectType && (
              <>
                <span aria-hidden="true" className="text-muted-foreground">&middot;</span>
                <span>{projectType}</span>
              </>
            )}
          </p>
          <h1 id="customer-title" className="lux-display mt-3 break-words text-[clamp(2.2rem,5vw,3.2rem)] text-foreground print:text-[20pt]">
            {customer.name || "No name given"}
          </h1>
          <p className="pp-num mt-2 font-display text-[0.88rem] text-muted-foreground">
            Sent us plans {longDate(createdAt)}
            {sentAt ? `. Final price sent ${longDate(sentAt)}` : ""}
          </p>
        </div>
        <div className="print:hidden">
          <StatusChips status={status} />
        </div>
      </div>

      <div className="mt-6 flex flex-wrap gap-2.5">
        {customer.phone && (
          <>
            <a href={`tel:${digits(customer.phone)}`} className={action}>
              <Phone className="h-4 w-4 text-primary" aria-hidden="true" />
              <span className="pp-num">{customer.phone}</span>
            </a>
            <a href={`sms:${digits(customer.phone)}`} className={`${action} print:hidden`} aria-label={`Text ${customer.phone}`}>
              <MessageSquare className="h-4 w-4 text-primary" aria-hidden="true" /> Text
            </a>
          </>
        )}
        {customer.email && (
          <a href={`mailto:${customer.email}`} className={`${action} min-w-0`}>
            <Mail className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            <span className="truncate">{customer.email}</span>
          </a>
        )}
        {place && (
          <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}`} target="_blank" rel="noreferrer noopener" className={`${action} min-w-0`}>
            <MapPin className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            <span className="truncate">{place}</span>
          </a>
        )}
      </div>

      {(customer.timing || customer.notes) && (
        <dl className="mt-6 grid gap-4 border-t border-border pt-5 font-display text-[0.92rem] sm:grid-cols-[auto_1fr] sm:gap-x-6">
          {customer.timing && (
            <>
              <dt className="flex items-center gap-2 text-[0.72rem] uppercase tracking-[0.16em] text-muted-foreground">
                <Clock className="h-3.5 w-3.5" aria-hidden="true" /> Timing
              </dt>
              <dd className="-mt-3 text-foreground sm:mt-0">{customer.timing}</dd>
            </>
          )}
          {customer.notes && (
            <>
              <dt className="flex items-center gap-2 text-[0.72rem] uppercase tracking-[0.16em] text-muted-foreground">
                <StickyNote className="h-3.5 w-3.5" aria-hidden="true" /> Notes
              </dt>
              <dd className="-mt-3 whitespace-pre-line text-foreground sm:mt-0">{customer.notes}</dd>
            </>
          )}
        </dl>
      )}
    </section>
  );
}
