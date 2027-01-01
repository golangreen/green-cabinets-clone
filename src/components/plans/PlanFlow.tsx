// The customer flow: one step at a time, remembered across reloads. The
// browser's Back button walks the steps (and closes an open sheet first).
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { lazyWithReload as lazy } from "@/lib/lazyWithReload";
import { purgeOldFiles } from "@/lib/plans/fileStore";
import { FLOW_STEPS, canReach, usePlanFlow, type FlowStep } from "@/lib/plans/store";
import { cn } from "@/lib/utils";
import { disposeCaptureScene } from "./captures";
import { CheckStep } from "./CheckStep";
import { useFlowHistory } from "./flowHistory";
import { PaySheet } from "./PaySheet";
import { PlansStep } from "./PlansStep";
import { checkReader, restorePlanFiles } from "./reading";
import { StepBar } from "./StepBar";
import { Shimmer } from "./ui";
import { CallLine } from "./words";
import "./plans.css";

const MaterialsStep = lazy(() => import("./MaterialsStep"));
const DesignStep = lazy(() => import("./DesignStep"));
const SendStep = lazy(() => import("./SendStep"));
const SentScreen = lazy(() => import("./SentScreen"));

/** Steps that come before this one and can be shown now (for Back after a fresh load). */
function stepsBefore(step: FlowStep): FlowStep[] {
  const s = usePlanFlow.getState();
  const i = FLOW_STEPS.indexOf(step);
  if (i <= 0) return [];
  return FLOW_STEPS.slice(0, i).filter((x) => canReach(x, s));
}

export function PlanFlow() {
  const step = usePlanFlow((s) => s.step);
  const goTo = usePlanFlow((s) => s.goTo);
  const top = useRef<HTMLDivElement>(null);
  const [moved, setMoved] = useState(false);
  const [ready, setReady] = useState(false);
  const prev = useRef(step);

  // Restore saved choices after hydration, so the server HTML always matches.
  // Then the plan files kept on this device come back too.
  useEffect(() => {
    let alive = true;
    // Is AI plan reading on right now? (Off until the owner turns it on; any trouble counts as on.)
    void checkReader();
    Promise.resolve(usePlanFlow.persist.rehydrate())
      .catch(() => undefined)
      .then(async () => {
        // Shared computers: plans kept more than 7 days, or kept for nothing (the flow forgot them), go now.
        // (Never waits long: slow storage only delays the clean-up, not the flow.)
        await Promise.race([purgeOldFiles({ keepNone: usePlanFlow.getState().planFiles.length === 0 }), new Promise((r) => setTimeout(r, 1500))]);
        if (!alive) return;
        setReady(true);
        void restorePlanFiles();
      });
    return () => {
      alive = false;
      disposeCaptureScene();
    };
  }, []);

  const getStep = useCallback(() => usePlanFlow.getState().step, []);
  const go = useCallback((s: FlowStep) => goTo(s), [goTo]);
  useFlowHistory(step, go, getStep, ready, stepsBefore);

  // Each new step starts at its top, with focus on its heading.
  useEffect(() => {
    if (prev.current === step) return;
    prev.current = step;
    setMoved(true);
    const el = top.current;
    // Held sideways the flow has no box of its own (its pieces sit on the page's two halves): measure the page.
    const first = el && !el.getClientRects().length ? el.closest(".plan-wrap") || el : el;
    if (!el || !first || typeof window === "undefined") return;
    // The step's top lands just under the fixed header (its scroll-margin-top), the page title
    // fully above it: never half under the header.
    let margin = 80;
    try {
      margin = parseFloat(window.getComputedStyle(el).scrollMarginTop) || 80;
    } catch {
      /* keep 80 */
    }
    const at = first.getBoundingClientRect().top;
    // The page title partly under the header (or the step's top above it): land with the step's
    // top at its margin, which puts the title wholly above the header line.
    const headerBottom = margin - 16;
    const title = document.querySelector("main h1")?.getBoundingClientRect();
    const titleCut = Boolean(title && title.top < headerBottom - 1 && title.bottom > headerBottom - 4);
    if (at < margin - 1 || titleCut) window.scrollTo({ top: Math.max(0, at + window.scrollY - margin), behavior: "auto" });
  }, [step]);

  return (
    <div ref={top} data-plan-flow className="plan-flow scroll-mt-20 md:scroll-mt-24">
      {step !== "sent" && <StepBar step={step} onGo={go} />}
      <Suspense fallback={<Shimmer className="h-[60svh] w-full" />}>
        <div key={step} className={cn("plan-flow", moved && "plan-step")}>
          {step === "plans" && <PlansStep focus={moved} />}
          {step === "check" && <CheckStep focus={moved} />}
          {step === "materials" && <MaterialsStep focus={moved} />}
          {step === "design" && <DesignStep focus={moved} />}
          {step === "send" && <SendStep focus={moved} />}
          {step === "sent" && <SentScreen focus={moved} />}
        </div>
      </Suspense>
      <CallLine />
      {/* A second design waiting for payment, and the way back from Stripe */}
      <PaySheet />
    </div>
  );
}

export default PlanFlow;
