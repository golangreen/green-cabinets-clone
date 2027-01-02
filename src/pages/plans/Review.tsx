// /price-my-plans/review/:id#k=<adminToken>: the owner's private review of one lead.
// Everything about the lead, the private cost breakdown, edits (priced again on their own a
// moment after each change), and one button to send the final price.
// The token arrives in the fragment (old links: ?k=) and leaves the address bar right away.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useParams } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { ChevronUp, Loader2, Printer, RotateCcw, Send } from "lucide-react";
import { toast } from "sonner";
import { handover } from "@plans/area.ts";
import { heldWords, projectWords } from "@plans/costWords.ts";
import type { Area, ProjectSpec } from "@plans/types.ts";
import { resolveMaterials } from "@plans/catalog.ts";
import { roundPrice } from "@plans/sell.ts";
import Seo from "@/components/Seo";
import { DocBar, DocLoading, LinkProblem, LoadFailed, printDoc } from "@/components/plans/ProposalShell";
import { customerExtrasTotal, customerRoomPrices, money, projectTypeWords, roomImages, type RoomImages } from "@/components/plans/ProposalFormat";
import { forgetLinkToken, isExpiredLink, takeLinkToken } from "@/components/plans/ProposalToken";
import { DraftNotice, ReviewHeader, ReviewFlags, type ReviewCustomer, type ReviewFlag } from "@/components/plans/ReviewHeader";
import { ReviewPriceBox, SendConfirm, canSendFinal, parseMoney, sendWords, type ScheduleKind, type SentFinal } from "@/components/plans/ReviewPriceBox";
import { ReviewRooms, type AreaEditorComponent, type PriceSummary, type RoomNumbers } from "@/components/plans/ReviewRooms";
import { ReviewExtras } from "@/components/plans/ReviewExtras";
import { ReviewCostTable } from "@/components/plans/ReviewCostTable";
import { ReviewFiles, ReviewPrintHead, type ReviewFileSet } from "@/components/plans/ReviewFiles";
import { planCropFor, type PlanCropSource } from "@/components/plans/ReviewPlanCrop";
import { AreaEditor } from "@/components/plans/AreaEditor";
import { lookupFinish } from "@/lib/plans/finishLookup";
import {
  renderPhoto,
  repriceQuote,
  reviewQuote,
  sendFinal,
  setQuoteStatus,
  type FinalPrice,
  type OwnerCostReport,
  type Photo,
  type QuoteReview,
  type QuoteStatus,
  type Role,
} from "@/lib/plans/api";
import { isBadLink } from "./Proposal";
import "@/lib/plans/print.css";

export interface ReviewModel {
  id: string;
  status: QuoteStatus;
  createdAt: string;
  role: Role;
  customer: ReviewCustomer;
  /** The owner's working version (the draft when there is one). */
  spec: ProjectSpec;
  pricing: OwnerCostReport;
  /** The range the customer saw when they sent the plans. */
  customerSaw: QuoteReview["customerPrice"];
  /** The customer's price for the working version (follows the owner's edits). */
  customerNow: QuoteReview["customerPrice"];
  /** What the customer's page is priced from right now (before any unsent edits). */
  customerLive: QuoteReview["customerPrice"];
  /** Saved edits the customer has not been sent yet (owner edits wait in a draft until send-final). */
  hasDraft: boolean;
  /** The customer's design while there is a draft (what their page is built from). */
  liveSpec: ProjectSpec | null;
  /** The last final price that went out (what the customer's page shows). */
  final: FinalPrice | null;
  images: Record<string, RoomImages>;
  files: ReviewFileSet;
  flags: ReviewFlag[];
  customerUrl?: string;
  photos: Photo[];
  media: { render3d: Array<{ name: string; url: string }>; marked: Array<{ name: string; url: string }> };
  /** $ the customer already paid as a design fee: it comes off their price. */
  credit: number;
  /** How this design was paid for: free first design, one design, or the monthly plan. */
  paidWith: "free" | "design" | "monthly";
}

export function toReviewModel(r: QuoteReview): ReviewModel {
  const spec: ProjectSpec = { version: 1, ...r.spec, areas: r.spec?.areas || [] };
  const files = r.files || ({} as QuoteReview["files"]);
  return {
    id: r.id,
    status: r.status,
    createdAt: r.createdAt,
    role: r.role,
    customer: r.customer || {},
    spec,
    pricing: r.pricing,
    customerSaw: r.submittedPrice || r.customerPrice || r.pricing.customer,
    customerNow: r.customerPrice || r.pricing.customer,
    customerLive: r.livePrice || r.customerPrice || r.pricing.customer,
    hasDraft: Boolean(r.hasDraft),
    liveSpec: r.hasDraft && r.liveSpec ? { version: 1, ...r.liveSpec, areas: r.liveSpec.areas || [] } : null,
    final: r.final && r.final.price > 0 ? r.final : null,
    images: roomImages(spec, files, r.photos || []),
    files: {
      plans: (files.plan || []).map((f) => ({ name: f.name, url: f.url })),
      marked: (files.marked || []).map((f, i) => ({ page: i, url: f.url, name: f.name })),
    },
    flags: r.flags || [],
    customerUrl: r.customerUrl || undefined,
    photos: r.photos || [],
    media: { render3d: files.render3d || [], marked: files.marked || [] },
    credit: Number(r.payment?.credit) || 0,
    paidWith: r.payment?.paid === "design" ? "design" : r.payment?.monthly || r.payment?.paid === "monthly" ? "monthly" : "free",
  };
}

/**
 * Each room's own numbers, what the customer sees for it, and how the total adds up.
 * "Customer sees" is worked out with the customer page's own function (customerRoomPrices)
 * from the same price, extras and final price, so it matches their page to the dollar.
 * While changes wait in a draft, "After you send" says what it becomes once the final
 * price at `finalNow` goes out.
 */
export function roomNumbers(model: ReviewModel, finalNow?: number): { numbers: Map<string, RoomNumbers>; summary: PriceSummary } {
  const areas = model.spec.areas;
  const ids = new Set(areas.map((a) => a.id));
  const numbers = new Map<string, RoomNumbers>();
  let project = 0;
  for (const l of model.pricing.lines) {
    if (!ids.has(l.areaId)) {
      project += l.sell;
      continue;
    }
    const cur = numbers.get(l.areaId) || { cost: 0, sell: 0 };
    numbers.set(l.areaId, { ...cur, cost: cur.cost + l.cost, sell: cur.sell + l.sell });
  }
  const live = customerRoomPrices(model.customerLive, customerExtrasTotal(model.liveSpec || model.spec), model.final?.price);
  const hand = !model.final && Boolean(model.customerLive?.handPriced);
  const next = model.hasDraft ? customerRoomPrices(model.customerNow, customerExtrasTotal(model.spec), finalNow && finalNow > 0 ? finalNow : null) : null;
  for (const a of areas) {
    const cur = numbers.get(a.id) || { cost: 0, sell: 0 };
    const sees = hand && live.size === 0 ? "Priced by hand" : live.get(a.id) || (model.hasDraft ? "Not on their page yet" : undefined);
    const after = next?.get(a.id);
    numbers.set(a.id, { ...cur, sees, after: after && after !== sees ? after : undefined });
  }

  const extras = (model.pricing.extras || []).reduce((s, x) => s + (Number(x.price) || 0), 0);
  const minimum = model.pricing.minimumAdded || 0;
  const held = model.pricing.heldAdded || 0;
  const total = model.pricing.totals.sell;
  const rows: PriceSummary["rows"] = areas.map((a) => ({ label: a.name || "Room", sell: numbers.get(a.id)?.sell || 0 }));
  if (project) rows.push({ label: projectWords(model.spec), sell: project, note: "whole project" });
  if (extras) rows.push({ label: "Added items", sell: extras });
  if (Math.abs(held) >= 0.5) rows.push({ label: heldWords(held), sell: held });
  if (minimum > 0.5) rows.push({ label: "Minimum job top-up", sell: minimum });
  const rest = total - rows.reduce((s, r) => s + r.sell, 0);
  if (Math.abs(rest) >= 0.5) rows.push({ label: "Rounding", sell: rest });
  return { numbers, summary: { rows, total } };
}

/** Plain words for a failed "Make photo". */
export function photoErrorWords(e: unknown): string {
  const err = (e || {}) as { message?: string; detail?: string; code?: string };
  const raw = `${err.code || ""} ${err.detail || ""} ${err.message || ""}`;
  if (/billing|FAILED_PRECONDITION|free[\s_-]?tier|limit:\s*0\b/i.test(raw)) return "Photo rendering needs billing turned on for the AI key.";
  return friendly(e, "We could not make the photo right now. Please try again in a minute.");
}

const Editor: AreaEditorComponent = ({ area, onChange }) => <AreaEditor area={area} onChange={onChange} drawing={false} nameField={false} />;

const friendly = (e: unknown, fallback: string) => {
  const m = (e as { message?: string } | null)?.message || "";
  return /^[A-Z][^{}<>]{8,200}[.!]$/.test(m) ? m : fallback;
};

/** Wait after the last edit before the prices update. */
export const REPRICE_DELAY_MS = 900;

type Busy = null | "send" | "status" | "load";
type State = { kind: "loading" } | { kind: "invalid" } | { kind: "expired" } | { kind: "failed" } | { kind: "ready" };

export default function Review() {
  const { id = "" } = useParams();
  const location = useLocation();
  // Read once: the address bar is scrubbed right after, and the flag links change the hash.
  const [k] = useState(() => takeLinkToken("admin", id, location));
  const [state, setState] = useState<State>({ kind: "loading" });
  const [model, setModel] = useState<ReviewModel | null>(null);
  const [spec, setSpec] = useState<ProjectSpec | null>(null);
  const [dirty, setDirty] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [finalText, setFinalText] = useState("");
  const priceTouched = useRef(false);
  const [schedule, setSchedule] = useState<ScheduleKind>("homeowner");
  const [note, setNote] = useState("");
  const [rendering, setRendering] = useState<Set<string>>(new Set());
  const [photoErrors, setPhotoErrors] = useState<Record<string, string>>({});
  const [confirm, setConfirm] = useState(false);
  const specRef = useRef<ProjectSpec | null>(null);
  specRef.current = spec;
  const repriceSeq = useRef(0);

  /** Take a fresh payload: model, and the spec too unless the owner kept editing meanwhile. */
  const adopt = useCallback((r: QuoteReview, first: boolean, keepSpec = false) => {
    const m = toReviewModel(r);
    setModel(m);
    if (!keepSpec) {
      setSpec(m.spec);
      setDirty(false);
    }
    if (first) {
      setFinalText((m.final?.price || roundPrice(m.pricing.totals.sell)).toLocaleString("en-US"));
      setSchedule(m.final?.schedule || (m.role === "contractor" ? "contractor" : "homeowner"));
      setNote(m.final?.note || "");
    } else if (!priceTouched.current) {
      setFinalText(roundPrice(m.pricing.totals.sell).toLocaleString("en-US"));
    }
  }, []);

  const load = useCallback(async () => {
    if (!id || !k) {
      setState({ kind: "invalid" });
      return;
    }
    setState({ kind: "loading" });
    try {
      adopt(await reviewQuote(id, k), true);
      setState({ kind: "ready" });
    } catch (e) {
      if (isExpiredLink(e)) setState({ kind: "expired" });
      else if (isBadLink(e)) {
        forgetLinkToken("admin", id);
        setState({ kind: "invalid" });
      } else setState({ kind: "failed" });
    }
  }, [id, k, adopt]);

  useEffect(() => {
    void load();
  }, [load]);

  // Unsaved room changes: ask before leaving.
  useEffect(() => {
    if (!dirty && !updating) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, updating]);

  const editSpec = (s: ProjectSpec) => {
    setSpec(s);
    setDirty(true);
  };

  /** Save the edits and price them. Only the newest answer counts. */
  const reprice = useCallback(
    async (sent: ProjectSpec) => {
      const my = ++repriceSeq.current;
      setUpdating(true);
      setUpdateError(null);
      try {
        // Half-typed added items (no label or no price yet) stay on screen but are not sent.
        const clean: ProjectSpec = { ...sent, extras: (sent.extras || []).filter((x) => x.label.trim() && x.price > 0) };
        const r = await repriceQuote(id, k, clean);
        if (my !== repriceSeq.current) return;
        // Keep the owner's own spec on screen (it may hold a half-typed item); it is saved now.
        adopt(r, false, true);
        if (specRef.current === sent) setDirty(false);
      } catch (e) {
        if (my !== repriceSeq.current) return;
        setUpdateError(friendly(e, "We could not update the prices. Please check the sizes and try again."));
      } finally {
        if (my === repriceSeq.current) setUpdating(false);
      }
    },
    [id, k, adopt],
  );

  // Prices update on their own a moment after the last edit.
  useEffect(() => {
    if (!dirty || !spec) return;
    const t = window.setTimeout(() => void reprice(spec), REPRICE_DELAY_MS);
    return () => window.clearTimeout(t);
  }, [spec, dirty, reprice]);

  const undo = () => {
    if (!model) return;
    repriceSeq.current++;
    setSpec(model.spec);
    setDirty(false);
    setUpdating(false);
    setUpdateError(null);
  };

  const send = async () => {
    const price = parseMoney(finalText);
    setBusy("send");
    try {
      const r = await sendFinal(id, k, { price, schedule, note: note.trim() });
      adopt(r, false);
      priceTouched.current = true;
      setFinalText(price.toLocaleString("en-US"));
      // What went out is the server's word: the price box compares against it ("Send again").
      if (r.final) {
        setSchedule(r.final.schedule);
        setNote(r.final.note || "");
      }
      if (r.emailed === false) toast.error("Saved, but the email did not go out. Please try sending again.");
      else toast.success(`Sent to ${model?.customer.name?.split(" ")[0] || "the customer"}`);
    } catch (e) {
      toast.error(friendly(e, "We could not send it. Please try again."));
    } finally {
      setBusy(null);
    }
  };

  const changeStatus = async (s: QuoteStatus) => {
    if (s !== "won" && s !== "lost" && s !== "new") return;
    setBusy("status");
    try {
      const r = await setQuoteStatus(id, k, s);
      setModel((m) => (m ? { ...m, status: r.status || s } : m));
      toast.success(s === "won" ? "Marked won" : s === "lost" ? "Marked lost" : "Marked new");
    } catch (e) {
      toast.error(friendly(e, "We could not change the status. Please try again."));
    } finally {
      setBusy(null);
    }
  };

  const rerender = async (areaId: string) => {
    if (!model) return;
    if (dirty || updating) {
      toast("One moment: the prices are updating with your changes.");
      return;
    }
    const area = model.spec.areas.find((a: Area) => a.id === areaId);
    if (!area) return;
    const m = resolveMaterials(model.spec, area);
    setRendering((s) => new Set(s).add(areaId));
    setPhotoErrors(({ [areaId]: _gone, ...rest }) => rest);
    try {
      const r = await renderPhoto({
        id,
        adminToken: k,
        areaId,
        view: "angle",
        finishImage: lookupFinish(m.finish)?.image,
        counterImage: ["none", "own"].includes(m.counter) ? undefined : lookupFinish(m.counter)?.image,
      });
      setModel((cur) => {
        if (!cur) return cur;
        const photos = [...cur.photos.filter((p) => !(p.areaId === areaId && p.view === r.view)), { key: `${areaId}-${r.view}`, areaId, view: r.view, url: r.url, createdAt: r.createdAt }];
        return { ...cur, photos, images: roomImages(cur.spec, cur.media, photos) };
      });
      toast.success("New photo ready");
    } catch (e) {
      setPhotoErrors((cur) => ({ ...cur, [areaId]: photoErrorWords(e) }));
    } finally {
      setRendering((s) => {
        const n = new Set(s);
        n.delete(areaId);
        return n;
      });
    }
  };

  const finalNumber = parseMoney(finalText);
  const priced = useMemo(() => (model ? roomNumbers(model, finalNumber) : null), [model, finalNumber]);
  const crops = useMemo(() => {
    const out: Record<string, PlanCropSource | undefined> = {};
    if (!model || !spec) return out;
    for (const a of spec.areas) out[a.id] = planCropFor(a, model.files, model.images[a.id]?.plan);
    return out;
  }, [model, spec]);

  const ready = state.kind === "ready" && model && spec;
  const sent: SentFinal | null = model?.final ? { price: model.final.price, sentAt: model.final.sentAt, note: model.final.note, schedule: model.final.schedule } : null;
  const words = sendWords(finalNumber, sent, { schedule, note, hasDraft: model?.hasDraft });
  const canSend = canSendFinal(finalNumber, { dirty, updating, updateError, busy });
  const below = model ? finalNumber > 0 && finalNumber < model.pricing.totals.floor : false;

  // The price panel stays in view on wide screens. When it is taller than the window it scrolls
  // with the page until its foot (Won, Lost) shows, then stays: nothing is ever cut off.
  const priceAside = useRef<HTMLElement>(null);
  const [asideH, setAsideH] = useState(0);
  const panelReady = Boolean(ready);
  useEffect(() => {
    const el = priceAside.current;
    if (!el) return;
    const measure = () => setAsideH(el.offsetHeight);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [panelReady]);

  return (
    <div className="pp-doc min-h-screen bg-background text-foreground">
      <Seo title="Owner review | Green Cabinets" noindex />
      <Helmet>
        <meta name="referrer" content="no-referrer" />
        <style>{"@page { size: letter landscape; margin: 0.4in; }"}</style>
      </Helmet>
      <DocBar label={ready ? "Owner review. Private." : undefined}>
        {ready && (
          <button type="button" onClick={() => void printDoc()} className="lux-btn-ghost !min-h-11 !px-4 text-sm">
            <Printer className="h-4 w-4" aria-hidden="true" /> <span className="hidden sm:inline">Print cost report</span>
            <span className="sm:hidden">Print</span>
          </button>
        )}
      </DocBar>
      <main id="main" tabIndex={-1}>
        {state.kind === "loading" && <DocLoading text="Opening the review" />}
        {state.kind === "invalid" && <LinkProblem owner />}
        {state.kind === "expired" && <LinkProblem owner expired />}
        {state.kind === "failed" && <LoadFailed onRetry={() => void load()} />}
        {ready && (
          <div className="mx-auto grid max-w-[1440px] grid-cols-[minmax(0,1fr)] gap-6 px-4 pb-32 pt-6 sm:px-6 sm:pt-8 lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-8 lg:px-10 lg:pb-8 print:block print:max-w-none print:p-0">
            <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-6 lg:col-start-1">
              <ReviewPrintHead name={model.customer.name} createdAt={model.createdAt} id={model.id} finalPrice={model.final?.price} />
              <div className="print:hidden">
                <ReviewHeader
                  customer={model.customer}
                  role={model.role}
                  status={model.status}
                  createdAt={model.createdAt}
                  sentAt={model.final?.sentAt}
                  projectType={projectTypeWords(model.spec)}
                />
              </div>
              {model.hasDraft && (
                <DraftNotice
                  customerName={model.customer.name}
                  sent={sent}
                  onUndoAll={model.liveSpec && !updating ? () => editSpec(model.liveSpec!) : undefined}
                />
              )}
              <ReviewFlags flags={model.flags} />
            </div>

            <aside
              id="final-price"
              ref={priceAside}
              className="min-w-0 scroll-mt-24 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:self-start lg:sticky print:hidden"
              style={{ top: `min(5.5rem, calc(100dvh - ${asideH}px - 1rem))` }}
              aria-label="Final price"
            >
              <ReviewPriceBox
                report={model.pricing}
                how={handover(model.spec)}
                customerSaw={model.customerSaw?.total || model.pricing.customer.total}
                customerSawHand={Boolean(model.customerSaw?.handPriced)}
                credit={model.credit}
                paidWith={model.paidWith}
                finalText={finalText}
                onFinalText={(v) => {
                  priceTouched.current = true;
                  setFinalText(v);
                }}
                schedule={schedule}
                onSchedule={setSchedule}
                note={note}
                onNote={setNote}
                status={model.status}
                dirty={dirty}
                updating={updating}
                updateError={updateError}
                onRetryUpdate={() => spec && void reprice(spec)}
                busy={busy}
                sent={sent}
                hasDraft={model.hasDraft}
                customerName={model.customer.name}
                onAskSend={() => setConfirm(true)}
                onStatus={(s) => void changeStatus(s)}
              />
            </aside>

            <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-10 lg:col-start-1 print:block">
              <ReviewRooms
                spec={spec}
                onSpec={editSpec}
                images={model.images}
                numbers={priced?.numbers || new Map()}
                summary={priced?.summary}
                crops={crops}
                rendering={rendering}
                onRerender={(a) => void rerender(a)}
                photoErrors={photoErrors}
                Editor={Editor}
              />
              <ReviewExtras spec={spec} onSpec={editSpec} />
              <div className="print:mt-4">
                <ReviewCostTable report={model.pricing} spec={model.spec} finalPrice={finalNumber} />
              </div>
              <ReviewFiles files={model.files} viewUrl={model.customerUrl} />
            </div>
          </div>
        )}
      </main>

      {ready && (
        <SendConfirm
          open={confirm}
          onOpenChange={setConfirm}
          price={finalNumber}
          floor={model.pricing.totals.floor}
          schedule={schedule}
          note={note}
          customerName={model.customer.name}
          customerEmail={model.customer.email}
          again={!words.changed}
          onSend={() => void send()}
        />
      )}

      {/* Phones: the price box sits far down the page, so the price and Send stay at hand. */}
      {ready && (
        <div className="pp-noprint lux-material fixed inset-x-0 bottom-0 z-40 border-t border-border lg:hidden" style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}>
          <div className="mx-auto flex max-w-[1440px] items-center gap-3 px-4 py-3">
            {dirty || updating ? (
              <>
                {dirty && (
                  <button type="button" onClick={undo} className="lux-btn-ghost !min-h-11 !px-4 text-sm">
                    <RotateCcw className="h-4 w-4" aria-hidden="true" /> Undo
                  </button>
                )}
                <p role="status" className="flex min-w-0 flex-1 items-center justify-end gap-2 font-display text-[0.88rem] text-muted-foreground">
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin text-primary motion-reduce:animate-none" aria-hidden="true" />
                  Updating the prices
                </p>
              </>
            ) : (
              <>
                <a href="#final-price" className="flex min-h-11 min-w-0 flex-1 flex-col justify-center" aria-label={`Final price ${money(finalNumber)}${sent ? (words.changed ? ", not sent yet" : ", sent") : ""}. Change it`}>
                  <span className={`flex items-center gap-1 font-display text-[0.66rem] uppercase tracking-[0.16em] ${sent && words.changed ? "text-primary" : "text-muted-foreground"}`}>
                    {sent ? (words.changed ? "Not sent yet" : "Sent") : "Final price"} <ChevronUp className="h-3 w-3" aria-hidden="true" />
                  </span>
                  <span className={`pp-num truncate font-lux text-[1.45rem] leading-tight ${below ? "text-destructive" : "text-foreground"}`}>{money(finalNumber)}</span>
                </a>
                <button
                  type="button"
                  onClick={() => setConfirm(true)}
                  disabled={!canSend}
                  className={`${words.changed ? "lux-btn" : "lux-btn-ghost"} !min-h-11 shrink-0 !px-5 disabled:opacity-50`}
                >
                  <Send className="h-4 w-4" aria-hidden="true" /> {updateError ? "Fix the sizes first" : words.phone}
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
