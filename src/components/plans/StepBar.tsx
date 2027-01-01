// The five steps at the top of the flow. Every step already reached is a
// button (back, and forward again after going back); the current one is
// marked for screen readers too.
import { Check } from "lucide-react";
import { FLOW_STEPS, canJump, canReach, usePlanFlow, type FlowStep } from "@/lib/plans/store";
import { cn } from "@/lib/utils";

export const STEP_LABELS: Record<Exclude<FlowStep, "sent">, string> = {
  plans: "Start",
  check: "Check",
  materials: "Materials",
  design: "Your design",
  send: "Send",
};

export function StepBar({ step, onGo }: { step: FlowStep; onGo: (s: FlowStep) => void }) {
  const current = FLOW_STEPS.indexOf(step);
  const reached = usePlanFlow((s) => s.reached);
  const spec = usePlanFlow((s) => s.spec);
  const sent = usePlanFlow((s) => s.sent);
  const planFiles = usePlanFlow((s) => s.planFiles);
  const state = { spec, sent, reached, step, planFiles };
  return (
    <nav aria-label="Steps" className="plan-steps mb-5 sm:mb-10">
      <ol className="grid grid-cols-5 gap-1.5 sm:gap-3">
        {FLOW_STEPS.map((s, i) => {
          const on = i === current;
          const jump = canJump(s, state);
          // Steps skipped on the way (plans sent as they are) stay grey.
          const done = jump || (i < current && canReach(s, state));
          const label = STEP_LABELS[s as keyof typeof STEP_LABELS];
          const inner = (
            <>
              <span
                aria-hidden="true"
                className={cn(
                  "plan-step-line block h-1 w-full rounded-full transition-colors duration-300",
                  on ? "bg-brass" : done ? "bg-brass/70" : "bg-white/[0.12]",
                )}
              />
              <span
                className={cn(
                  "plan-step-label mt-2 flex items-center gap-1 font-display text-[0.78rem] leading-tight sm:text-sm",
                  on && "plan-step-on",
                  on ? "text-ivory" : jump ? "text-ivory/80" : "text-ivory/60",
                )}
              >
                {i < current && done && <Check className="hidden h-3.5 w-3.5 shrink-0 text-brass sm:block" aria-hidden="true" />}
                <span>
                  <span className="sr-only">Step {i + 1}: </span>
                  {label}
                  {jump && <span className="sr-only">{i < current ? " (done, go back)" : " (go to this step)"}</span>}
                </span>
              </span>
            </>
          );
          return (
            <li key={s} aria-current={on ? "step" : undefined}>
              {jump ? (
                <button type="button" onClick={() => onGo(s)} className="plan-press flex min-h-[44px] w-full flex-col items-stretch justify-start text-left">
                  {inner}
                </button>
              ) : (
                <div className="min-h-[44px]">{inner}</div>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

export default StepBar;
