// The customer's design page: small pieces used in more than one place on it.
import { useId, useState, type ReactNode } from "react";
import { CalendarCheck, Check, ChevronDown, Mail, MessageSquare } from "lucide-react";
import { useMedia } from "./ui";
import { ORDERS_EMAIL, PhoneLink, withEmailLink } from "./words";

/** One part of the details. On a phone its name is a row to open, so the page stays short; paper and bigger screens show all of it. */
export function Part({ title, children, className = "" }: { title: string; children: ReactNode; className?: string }) {
  const phone = useMedia("(max-width: 639.98px)");
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className={`pp-avoid ${phone ? "border-b border-border first:border-t print:border-0" : ""} ${className}`}>
      <h3 className={phone ? "font-display text-[1.02rem] text-foreground print:text-[0.72rem] print:uppercase print:tracking-[0.2em] print:text-primary" : "font-display text-[0.72rem] uppercase tracking-[0.2em] text-primary"}>
        {phone ? (
          <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)} className="flex min-h-[56px] w-full items-center justify-between gap-4 text-left print:min-h-0">
            {title}
            <ChevronDown className={`h-5 w-5 shrink-0 text-primary print:hidden ${open ? "rotate-180" : ""}`} aria-hidden="true" />
          </button>
        ) : (
          title
        )}
      </h3>
      <div id={id} className={phone ? (open ? "pb-6 print:pb-0" : "hidden print:block") : ""}>
        {children}
      </div>
    </div>
  );
}

export type Ask = "question" | "measure" | "ahead";

const ASKS: Record<Ask, { touch: string; computer: string; subject: string; body: string }> = {
  question: { touch: "Text us a question", computer: "Email us a question", subject: "A question about my design", body: "Hello Green Cabinets, I have a question about my design." },
  measure: { touch: "Book your measure", computer: "Book your measure", subject: "Book my measure", body: "Hello Green Cabinets, I would like to book a measure for my design." },
  ahead: { touch: "Go ahead with this price", computer: "Go ahead with this price", subject: "Go ahead with my design", body: "Hello Green Cabinets, I would like to go ahead with my design." },
};

/**
 * The page's one brass action. It writes a text message on a phone and an email on a computer
 * (many computers cannot send a text), and our number is always beside it.
 */
export function AskUs({ ask, className = "" }: { ask: Ask; className?: string }) {
  const computer = useMedia("(hover: hover) and (pointer: fine)");
  const a = ASKS[ask];
  const body = encodeURIComponent(a.body);
  // "?&body=" works on iPhone and Android
  const href = computer ? `mailto:${ORDERS_EMAIL}?subject=${encodeURIComponent(a.subject)}&body=${body}` : `sms:+1${atob("NzE4ODA0NTQ4OA==")}?&body=${body}`;
  const Icon = ask === "measure" ? CalendarCheck : ask === "ahead" ? Check : computer ? Mail : MessageSquare;
  return (
    <div className={`pp-noprint ${className}`}>
      <a href={href} className="lux-btn w-full sm:w-auto">
        <Icon className="h-4 w-4" aria-hidden="true" /> {computer ? a.computer : a.touch}
      </a>
      <p className="mt-2 font-display text-[0.95rem] text-muted-foreground">
        {computer ? withEmailLink(`It opens an email to ${ORDERS_EMAIL}.`) : "It opens a text message."} Or call{" "}
        <PhoneLink className="plan-link whitespace-nowrap text-foreground" />
      </p>
    </div>
  );
}
