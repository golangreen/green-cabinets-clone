// Price my plans (owner review): the customer's original files, the marked pages, and the
// print-only head of the cost report.
import { ExternalLink, FileText } from "lucide-react";
import { BrandMark } from "./ProposalShell";
import { longDate, money } from "./ProposalFormat";

export interface ReviewFileSet {
  plans: Array<{ name: string; url: string }>;
  marked: Array<{ page: number; url: string; name?: string }>;
}

export function ReviewFiles({ files, viewUrl }: { files: ReviewFileSet; viewUrl?: string }) {
  if (!files.plans.length && !files.marked.length && !viewUrl) return null;
  return (
    <section aria-labelledby="files-title" className="pp-noprint rounded-2xl border border-border bg-card p-5 sm:p-6">
      <h2 id="files-title" className="font-lux text-[1.7rem] leading-tight text-foreground">
        Plans and links
      </h2>
      {files.plans.length > 0 && (
        <>
          <h3 className="mt-5 font-display text-[0.72rem] uppercase tracking-[0.2em] text-primary">What the customer sent</h3>
          <ul className="mt-3 grid gap-2">
            {files.plans.map((f) => (
              <li key={f.url}>
                <a href={f.url} target="_blank" rel="noreferrer noopener" className="flex min-h-11 items-center gap-3 rounded-lg border border-border px-3 font-display text-[0.92rem] text-foreground transition-colors hover:border-foreground/40">
                  <FileText className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate">{f.name}</span>
                  <ExternalLink className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                </a>
              </li>
            ))}
          </ul>
        </>
      )}
      {files.marked.length > 0 && (
        <>
          <h3 className="mt-6 font-display text-[0.72rem] uppercase tracking-[0.2em] text-primary">Marked pages</h3>
          <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {files.marked.map((m) => (
              <li key={m.url}>
                <a href={m.url} target="_blank" rel="noreferrer noopener" className="block overflow-hidden rounded-lg border border-border bg-white transition-opacity hover:opacity-90">
                  <img src={m.url} alt={m.name || `Plan page ${m.page + 1}, marked`} className="block aspect-[4/3] w-full object-cover object-top" loading="lazy" />
                </a>
                <p className="pp-num mt-1.5 font-display text-[0.78rem] text-muted-foreground">{m.name || `Page ${m.page + 1}`}</p>
              </li>
            ))}
          </ul>
        </>
      )}
      {viewUrl && (
        <a href={viewUrl} target="_blank" rel="noreferrer noopener" className="lux-link mt-6 font-display text-[0.92rem]">
          Open the customer&rsquo;s page <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        </a>
      )}
    </section>
  );
}

/** Top of the printed cost report (never shown on screen). */
export function ReviewPrintHead({ name, createdAt, id, finalPrice }: { name?: string; createdAt: string; id: string; finalPrice?: number }) {
  return (
    <div className="hidden print:block">
      <div className="flex items-end justify-between border-b-2 border-foreground pb-2">
        <BrandMark />
        <span className="pp-num text-right text-[7.5pt] leading-relaxed text-muted-foreground">
          Internal cost report &middot; {longDate()}
          <br />
          Quote {id.slice(0, 8)}
        </span>
      </div>
      <p className="mt-2 rounded-sm border-l-[3px] border-primary bg-muted px-2.5 py-1.5 text-[8pt]">
        <b>Private.</b> For Green Cabinets only. Never send this to the customer.
      </p>
      <p className="mt-3 text-[11pt]">
        {name || "Customer"}, plans sent {longDate(createdAt)}
        {finalPrice ? `. Final price ${money(finalPrice)}` : ""}
      </p>
    </div>
  );
}
