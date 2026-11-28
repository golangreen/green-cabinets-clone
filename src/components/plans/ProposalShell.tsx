// Price my plans: the frame around the private pages (brand bar, loading, bad link).
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { CalendarCheck, Mail, MessageSquare, Phone } from "lucide-react";
import logoWhite from "@/assets/logos/logo-white.svg";
import logoBlack from "@/assets/logos/logo-black.svg";

// Base64 like the rest of the site so bundle scrapers don't read them.
export const CONTACT = {
  sms: () => `sms:+1${atob("NzE4ODA0NTQ4OA==")}`,
  /** A text with the first words already written ("?&body=" works on iPhone and Android). */
  smsMeasure: () => `sms:+1${atob("NzE4ODA0NTQ4OA==")}?&body=${encodeURIComponent("Hello Green Cabinets, I would like to book a measure for my design.")}`,
  tel: () => `tel:+1${atob("NzE4ODA0NTQ4OA==")}`,
  mail: () => `mailto:${atob("b3JkZXJzQGdyZWVuY2FiaW5ldHNueS5jb20=")}`,
  phoneText: () => atob("NzE4ODA0NTQ4OA==").replace(/(\d{3})(\d{3})(\d{4})/, "($1) $2-$3"),
  emailText: () => atob("b3JkZXJzQGdyZWVuY2FiaW5ldHNueS5jb20="),
};

/**
 * Print the page (Save as PDF). Lazy images below the fold are switched to
 * eager and given a moment to arrive first, so the PDF never has blank frames.
 */
export async function printDoc(): Promise<void> {
  const imgs = Array.from(document.querySelectorAll<HTMLImageElement>(".pp-doc img"));
  imgs.forEach((img) => {
    if (img.loading === "lazy") img.loading = "eager";
  });
  const pending = imgs.filter((img) => !img.complete);
  if (pending.length) {
    await Promise.race([
      Promise.all(pending.map((img) => new Promise<void>((res) => { img.addEventListener("load", () => res(), { once: true }); img.addEventListener("error", () => res(), { once: true }); }))),
      new Promise<void>((res) => setTimeout(res, 2500)),
    ]);
  }
  window.print();
}

/** The brand mark: white on screen, black on paper. */
export function BrandMark({ size = "md" }: { size?: "md" | "lg" }) {
  const h = size === "lg" ? "h-14" : "h-10";
  return (
    <span className="flex min-w-0 items-center gap-3">
      <img src={logoWhite} alt="" className={`${h} w-auto print:hidden`} width={52} height={40} />
      <img src={logoBlack} alt="" className={`${h} hidden w-auto print:block`} width={52} height={40} />
      <span className={`font-lux leading-none tracking-tight text-foreground whitespace-nowrap ${size === "lg" ? "text-3xl" : "text-[1.35rem]"}`}>
        Green Cabinets
      </span>
    </span>
  );
}

/** Slim top bar for the private pages: brand left, actions right. Never printed. */
export function DocBar({ children, label }: { children?: ReactNode; label?: string }) {
  return (
    <header className="pp-noprint sticky top-0 z-40 border-b border-border lux-material" style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}>
      <div className="mx-auto flex h-16 max-w-[1240px] items-center justify-between gap-3 px-4 sm:px-6 lg:px-10">
        <Link to="/" aria-label="Green Cabinets NY, home" className="min-w-0">
          <BrandMark />
        </Link>
        <div className="flex shrink-0 items-center gap-2">
          {label && <span className="hidden font-display text-xs uppercase tracking-[0.2em] text-muted-foreground sm:inline">{label}</span>}
          {children}
        </div>
      </div>
    </header>
  );
}

export function DocLoading({ text }: { text: string }) {
  return (
    <div className="mx-auto max-w-[1240px] px-4 py-16 sm:px-6 lg:px-10" aria-busy="true" aria-live="polite">
      <p className="lux-eyebrow">{text}</p>
      <div className="mt-6 h-12 w-3/4 max-w-xl animate-pulse rounded-lg bg-foreground/[0.06]" />
      <div className="mt-4 h-5 w-1/2 max-w-sm animate-pulse rounded bg-foreground/[0.05]" />
      <div className="mt-10 aspect-[16/9] w-full animate-pulse rounded-2xl bg-foreground/[0.04]" />
    </div>
  );
}

/**
 * The one next step: book the measure (a text, with the first words written), then
 * quieter ways to reach us. The brass button is the only primary action on the page.
 */
export function ContactButtons({ compact = false }: { compact?: boolean }) {
  return (
    <div className={`flex flex-col gap-3 sm:flex-row sm:flex-wrap ${compact ? "" : "sm:items-center"}`}>
      <a href={CONTACT.smsMeasure()} className="lux-btn">
        <CalendarCheck className="h-4 w-4" aria-hidden="true" /> Book your measure
      </a>
      <a href={CONTACT.mail()} className="lux-btn-ghost">
        <Mail className="h-4 w-4" aria-hidden="true" /> Email us
      </a>
      {!compact && (
        <a href={CONTACT.tel()} className="lux-btn-ghost">
          <Phone className="h-4 w-4" aria-hidden="true" /> Call the office
        </a>
      )}
    </div>
  );
}

/** Plain contact links for a link problem (no booking yet: the page did not open). */
function ReachUs() {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
      <a href={CONTACT.sms()} className="lux-btn">
        <MessageSquare className="h-4 w-4" aria-hidden="true" /> Text us
      </a>
      <a href={CONTACT.mail()} className="lux-btn-ghost">
        <Mail className="h-4 w-4" aria-hidden="true" /> Email us
      </a>
    </div>
  );
}

/** Wrong, expired or missing link. Says nothing about the quote itself. */
export function LinkProblem({ owner = false, expired = false }: { owner?: boolean; expired?: boolean }) {
  return (
    <div className="mx-auto max-w-[720px] px-4 py-20 sm:px-6 sm:py-28" role="alert">
      <p className="lux-eyebrow">Private link</p>
      <h1 className="lux-display mt-5 text-[clamp(2.4rem,6vw,3.6rem)] text-foreground">{expired ? "This link has expired" : "This link is not valid"}</h1>
      {owner ? (
        <p className="lux-body mt-5 max-w-lg text-base text-muted-foreground sm:text-lg">
          {expired
            ? "Review links stop working after 90 days, so the numbers stay private. Open the review button in a newer email about this customer."
            : "It may be missing a part. Please open the review button in the latest email again."}
        </p>
      ) : (
        <>
          <p className="lux-body mt-5 max-w-lg text-base text-muted-foreground sm:text-lg">
            {expired
              ? "Links to a design stop working after a while, so it stays private. Text us or email us and we will send you a fresh link."
              : "It may be missing a part, or it may be old. Text us or email us and we will send you a fresh link to your design."}
          </p>
          <div className="mt-9">
            <ReachUs />
          </div>
        </>
      )}
    </div>
  );
}

export function LoadFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="mx-auto max-w-[720px] px-4 py-20 sm:px-6 sm:py-28" role="alert">
      <p className="lux-eyebrow">Something went wrong</p>
      <h1 className="lux-display mt-5 text-[clamp(2.2rem,5vw,3.2rem)] text-foreground">We could not open this page</h1>
      <p className="lux-body mt-5 text-base text-muted-foreground">Please check your connection and try again.</p>
      <button type="button" onClick={onRetry} className="lux-btn mt-9">
        Try again
      </button>
    </div>
  );
}

/** Company line at the foot of every page and the end of the PDF. */
export function DocFooter() {
  return (
    <footer className="mx-auto mt-20 max-w-[1240px] px-4 sm:px-6 lg:px-10 print:hidden">
      <div className="flex flex-col justify-between gap-3 border-t border-border py-10 font-display text-sm text-muted-foreground sm:flex-row print:flex-row print:py-4 print:text-[8pt]">
        <span>Green Cabinets NY. Custom cabinetry and millwork. Designed in Bushwick.</span>
        <span className="pp-num">
          Office {CONTACT.phoneText()} &middot; greencabinetsny.com
        </span>
      </div>
    </footer>
  );
}
