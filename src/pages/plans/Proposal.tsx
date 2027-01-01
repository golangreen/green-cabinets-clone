// /price-my-plans/p/:id#k=<viewToken>: the customer's private design and price page.
// The token arrives in the fragment (old links: ?k=), leaves the address bar right away
// and stays in this tab's sessionStorage for reloads (see ProposalToken).
import { useCallback, useEffect, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { Download } from "lucide-react";
import Seo from "@/components/Seo";
import { ProposalDocument, type ProposalModel } from "@/components/plans/ProposalDocument";
import { DocBar, DocFooter, DocLoading, LinkProblem, LoadFailed, printDoc } from "@/components/plans/ProposalShell";
import { planPages, roomImages } from "@/components/plans/ProposalFormat";
import { forgetLinkToken, isExpiredLink, takeLinkToken } from "@/components/plans/ProposalToken";
import { billingPortal, getQuote, type QuoteView } from "@/lib/plans/api";
import { useFlowHistory } from "@/components/plans/flowHistory";
import "@/components/plans/plans.css";
import "@/lib/plans/print.css";

type State = { kind: "loading" } | { kind: "invalid" } | { kind: "expired" } | { kind: "failed" } | { kind: "ready"; model: ProposalModel };

export function toProposalModel(v: QuoteView): ProposalModel {
  const spec = { ...v.spec, areas: v.spec?.areas || [], extras: (v.spec?.extras || []).map(({ id, label, price }) => ({ id, label, price })) };
  const files = v.files || ({} as QuoteView["files"]);
  return {
    status: v.status,
    createdAt: v.createdAt,
    role: v.role,
    firstName: v.firstName || undefined,
    spec,
    price: v.customerPrice,
    final: v.final && v.final.price > 0 ? { price: v.final.price, credit: Number(v.final.credit) || 0, rows: v.final.rows || [], note: v.final.note, sentAt: v.final.sentAt } : null,
    images: roomImages(spec, files, v.photos || []),
    planPages: planPages(spec, files.marked || []),
    sentFiles: (files.plan || []).map((f) => f.name),
    away: v.away === true,
  };
}

export function isBadLink(e: unknown): boolean {
  const s = (e as { status?: number } | null)?.status;
  return s === 400 || s === 401 || s === 403 || s === 404 || s === 410;
}

const stay = () => undefined;
const onPage = () => "design";

export default function Proposal() {
  const { id = "" } = useParams();
  const location = useLocation();
  // Read once: the address bar is scrubbed right after, and in-page anchors change the hash.
  const [k] = useState(() => takeLinkToken("view", id, location));
  const navigate = useNavigate();
  // The router hears about the scrubbed address too, so Back (closing a drawing) is the same
  // place to it, and the page does not jump to its top.
  useEffect(() => {
    if (location.hash || location.search) navigate({ pathname: location.pathname }, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [state, setState] = useState<State>({ kind: "loading" });
  // Monthly plan members can manage the plan (card, cancel) on Stripe's page.
  const [monthly, setMonthly] = useState(false);
  const [billing, setBilling] = useState<"idle" | "going" | "failed">("idle");
  const manage = async () => {
    setBilling("going");
    try {
      const { url } = await billingPortal(id, k || "");
      window.location.assign(url);
    } catch {
      setBilling("failed");
    }
  };

  const load = useCallback(async () => {
    if (!id || !k) {
      setState({ kind: "invalid" });
      return;
    }
    setState({ kind: "loading" });
    try {
      const v = await getQuote(id, k);
      setMonthly(Boolean(v.payment?.monthly));
      setState({ kind: "ready", model: toProposalModel(v) });
    } catch (e) {
      if (isExpiredLink(e)) setState({ kind: "expired" });
      else if (isBadLink(e)) {
        forgetLinkToken("view", id);
        setState({ kind: "invalid" });
      } else setState({ kind: "failed" });
    }
  }, [id, k]);

  useEffect(() => {
    void load();
  }, [load]);

  // One page, no steps: Back closes an open drawing before it leaves.
  useFlowHistory("design", stay, onPage, state.kind === "ready");

  return (
    <div className="pp-doc min-h-screen bg-background text-foreground">
      <Seo title="Your design | Green Cabinets" noindex />
      <Helmet>
        {/* The private token must never travel to another site in a Referer header. */}
        <meta name="referrer" content="no-referrer" />
        <style>{"@page { size: letter portrait; margin: 0.5in 0.55in 0.55in; }"}</style>
      </Helmet>
      <DocBar label={state.kind === "ready" ? "Private design" : undefined}>
        {state.kind === "ready" && monthly && (
          <button type="button" onClick={() => void manage()} disabled={billing === "going"} className="lux-btn-ghost !min-h-11 !px-4 text-sm print:hidden">
            {billing === "failed" ? "Try again: your monthly plan" : "Your monthly plan"}
          </button>
        )}
        {state.kind === "ready" && (
          <button type="button" onClick={() => void printDoc()} aria-label="Save as PDF" className="lux-btn-ghost !min-h-11 !px-4 text-sm">
            <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              <span className="max-[259px]:sr-only">Save as </span>PDF
            </span>
          </button>
        )}
      </DocBar>
      <main id="main" tabIndex={-1}>
        {state.kind === "loading" && <DocLoading text="Opening your design" />}
        {state.kind === "invalid" && <LinkProblem />}
        {state.kind === "expired" && <LinkProblem expired />}
        {state.kind === "failed" && <LoadFailed onRetry={() => void load()} />}
        {state.kind === "ready" && <ProposalDocument model={state.model} />}
      </main>
      {state.kind === "ready" && <DocFooter />}
    </div>
  );
}
