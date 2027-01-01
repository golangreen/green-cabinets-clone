// Price my plans: paying for a second design. The first design is free; from the second
// on (same email), the design is saved with us and waits here: $29 for this design (it
// comes off the cabinet order) or $4.99 a month for unlimited designs, by Stripe Checkout.
// Stripe brings the customer back to /price-my-plans?paid=1 (or ?paid=0), and this sheet
// waits for the server to send the design on.
import { useEffect, useId, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Loader2, Lock } from "lucide-react";
import { create } from "zustand";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { checkoutQuote, finalizeQuote, type FinalizeResult } from "@/lib/plans/api";
import { usePlanFlow } from "@/lib/plans/store";
import { PAY_WORDS, feeWords, type PayPlan } from "@plans/paywall.ts";
import { customerPageUrl } from "./submit";
import { cn } from "@/lib/utils";
import { ChoiceGroup, DIALOG, DIALOG_BODY } from "./ui";

/** A design waiting for payment, kept for this browser tab only (it holds the page key). */
export interface PendingPay {
  id: string;
  viewToken: string;
  design: number;
  monthly: number;
  email: string;
  firstName: string;
  areas: Array<{ id: string; name: string }>;
  handOnly: boolean;
  files?: string[];
  away?: boolean;
  pickup?: boolean;
  skippedFiles: string[];
  at: number;
}

const KEY = "pmp-pay";
/** Waiting designs are kept 7 days on our side; the tab forgets them sooner. */
const KEEP_MS = 2 * 24 * 3600 * 1000;

export function savePending(p: PendingPay): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* private mode: the sheet still works in this page */
  }
}

export function loadPending(now = Date.now()): PendingPay | null {
  try {
    const p = JSON.parse(sessionStorage.getItem(KEY) || "null") as PendingPay | null;
    if (!p || typeof p.id !== "string" || typeof p.viewToken !== "string" || !(now - Number(p.at) < KEEP_MS)) return null;
    return p;
  } catch {
    return null;
  }
}

export function clearPending(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

type Mode = "choose" | "going" | "confirming" | "slow";

interface PayFlow {
  pending: PendingPay | null;
  mode: Mode;
  error: string | null;
  open: (p: PendingPay, mode?: Mode) => void;
  set: (patch: Partial<Pick<PayFlow, "mode" | "error">>) => void;
  close: () => void;
}

export const usePayFlow = create<PayFlow>((set) => ({
  pending: null,
  mode: "choose",
  error: null,
  open: (pending, mode = "choose") => {
    savePending(pending);
    set({ pending, mode, error: null });
  },
  set: (patch) => set(patch),
  close: () => set({ pending: null, mode: "choose", error: null }),
}));

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * After Stripe: ask the server to send the design on until it says it is paid (Stripe's
 * webhook usually lands within seconds). Null when it is still waiting after `tries`.
 */
export async function waitForRelease(
  p: Pick<PendingPay, "id" | "viewToken">,
  tries = 20,
  everyMs = 3000,
  wait: (ms: number) => Promise<unknown> = sleep,
): Promise<FinalizeResult | null> {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await finalizeQuote(p.id, p.viewToken);
      if (r.ok) return r;
    } catch {
      /* a dropped connection: ask again */
    }
    if (i < tries - 1) await wait(everyMs);
  }
  return null;
}

function sentFrom(p: PendingPay, r: FinalizeResult) {
  return {
    id: p.id,
    viewUrl: customerPageUrl(p.id, p.viewToken),
    viewToken: p.viewToken,
    email: p.email,
    firstName: p.firstName,
    at: Date.now(),
    areas: p.areas,
    handOnly: p.handOnly,
    files: p.files,
    away: p.away,
    pickup: p.pickup,
    receiptLimited: Boolean(r.receiptLimited),
    receiptReason: r.receiptReason,
    skippedFiles: p.skippedFiles,
  };
}

/** Mounted once in the flow: the payment choice, and the return from Stripe. */
export function PaySheet() {
  const { pending, mode, error, set, close } = usePayFlow();
  const [plan, setPlan] = useState<PayPlan>("design");
  const [params, setParams] = useSearchParams();
  const labelId = useId();
  // Only leaving the page stops the wait (clearing ?paid from the address must not).
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Back from Stripe: ?paid=1 (paid) or ?paid=0 (went back without paying).
  const paid = params.get("paid");
  useEffect(() => {
    if (paid !== "1" && paid !== "0") return;
    const next = new URLSearchParams(params);
    next.delete("paid");
    setParams(next, { replace: true });
    const p = loadPending();
    if (!p) return;
    if (paid === "0") {
      usePayFlow.getState().open(p, "choose");
      return;
    }
    usePayFlow.getState().open(p, "confirming");
    void waitForRelease(p).then((r) => {
      if (!mounted.current) return;
      if (r) {
        clearPending();
        usePayFlow.getState().close();
        usePlanFlow.getState().setSent(sentFrom(p, r));
      } else usePayFlow.getState().set({ mode: "slow" });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paid]);

  const pay = async () => {
    if (!pending) return;
    set({ mode: "going", error: null });
    try {
      const { url } = await checkoutQuote(pending.id, pending.viewToken, plan);
      window.location.assign(url);
    } catch (e) {
      const msg = (e as { message?: unknown })?.message;
      set({ mode: "choose", error: typeof msg === "string" && msg ? msg : "We could not open the card payment. Please try again." });
    }
  };

  const waiting = mode === "confirming" || mode === "going";
  return (
    <Dialog
      open={Boolean(pending)}
      onOpenChange={(o) => {
        if (!o && !waiting) close();
      }}
    >
      <DialogContent
        className={cn(DIALOG, "w-[calc(100%-2rem)] max-w-lg")}
        onEscapeKeyDown={(e) => waiting && e.preventDefault()}
        onPointerDownOutside={(e) => waiting && e.preventDefault()}
        onInteractOutside={(e) => waiting && e.preventDefault()}
      >
        <div className={DIALOG_BODY}>
          {mode === "confirming" || mode === "slow" ? (
            <>
              <DialogTitle className="font-lux text-[1.9rem] font-medium leading-tight text-ivory pr-10">{mode === "slow" ? "Payment received" : "Thank you"}</DialogTitle>
              <DialogDescription className="mt-2 font-display text-[0.95rem] text-ivory/75">
                {mode === "slow"
                  ? "Your payment went through. We are finishing your design and will email it to you within a few minutes."
                  : "We are confirming your payment and sending your design to Green Cabinets."}
              </DialogDescription>
              {mode === "confirming" ? (
                <p className="mt-6 flex items-center gap-3 font-display text-[0.95rem] text-ivory/85" aria-live="polite">
                  <Loader2 className="h-5 w-5 animate-spin text-brass motion-reduce:animate-none" aria-hidden="true" /> One moment
                </p>
              ) : (
                <button type="button" onClick={close} className="lux-btn mt-7 !min-h-[52px] w-full">
                  Close
                </button>
              )}
            </>
          ) : (
            <>
              <DialogTitle className="font-lux text-[1.9rem] font-medium leading-tight text-ivory pr-10">{PAY_WORDS.title}</DialogTitle>
              <DialogDescription className="mt-2 font-display text-[0.95rem] text-ivory/75">{PAY_WORDS.lede}</DialogDescription>
              <p id={labelId} className="sr-only">
                How do you want to pay?
              </p>
              <ChoiceGroup
                labelledBy={labelId}
                value={plan}
                onChange={(v) => setPlan(v === "monthly" ? "monthly" : "design")}
                className="mt-6 grid-cols-1 sm:grid-cols-2 book:!grid-cols-1"
                options={[
                  { value: "design", title: `${PAY_WORDS.design.title}, ${PAY_WORDS.design.price}`, hint: PAY_WORDS.design.hint },
                  { value: "monthly", title: `${PAY_WORDS.monthly.title}, ${PAY_WORDS.monthly.price}`, hint: PAY_WORDS.monthly.hint },
                ]}
              />
              {error && (
                <p role="alert" className="mt-4 font-display text-[0.92rem] text-[#E39B7B]">
                  {error}
                </p>
              )}
              <button type="button" onClick={() => void pay()} disabled={mode === "going"} className="lux-btn mt-6 !min-h-[52px] w-full disabled:opacity-60">
                {mode === "going" ? (
                  <Loader2 className="h-5 w-5 animate-spin motion-reduce:animate-none" aria-label="Opening the card payment" />
                ) : plan === "design" ? (
                  `Pay ${feeWords(pending?.design ?? 29)} and send my design`
                ) : (
                  `Start the ${feeWords(pending?.monthly ?? 4.99)} plan and send`
                )}
              </button>
              <p className="mt-4 flex items-start gap-2 font-display text-[0.82rem] text-stone">
                <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" /> {PAY_WORDS.secure} Your design is saved with us for 7 days.
              </p>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default PaySheet;
