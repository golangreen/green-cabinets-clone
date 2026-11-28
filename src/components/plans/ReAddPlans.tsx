// "Please add your plans again": shown when plans the person added are not on
// this device any more (a reload in a private window, storage turned off).
// Honest, with one button that adds them right here.
import { useRef } from "react";
import { FileUp } from "lucide-react";
import type { PlanFileNote } from "@/lib/plans/store";
import { cn } from "@/lib/utils";
import { ACCEPT, addPlansAgain } from "./reading";

export function ReAddPlans({ missing, className, why }: { missing: PlanFileNote[]; className?: string; why?: string }) {
  const pick = useRef<HTMLInputElement>(null);
  if (!missing.length) return null;
  const names = missing.map((m) => m.name);
  const list = names.length <= 3 ? names.join(", ") : `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`;
  return (
    <div role="status" className={cn("rounded-2xl border border-brass/40 bg-brass/[0.07] px-4 py-4 sm:px-5", className)}>
      <p className="font-display text-[1rem] font-medium text-ivory">Please add your plans again</p>
      <p className="mt-1 font-display text-[0.92rem] leading-relaxed text-ivory/80">
        {why || "This page reloaded and your plans were not kept on this device."} <span className="text-ivory/60 [overflow-wrap:anywhere]">({list})</span>
      </p>
      <button type="button" onClick={() => pick.current?.click()} className="lux-btn mt-3 !min-h-[48px] w-full sm:w-auto sm:min-w-[220px]">
        <FileUp className="h-5 w-5" aria-hidden="true" />
        Add your plans
      </button>
      <input
        ref={pick}
        type="file"
        multiple
        accept={ACCEPT}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          addPlansAgain(e.target.files);
          e.target.value = "";
        }}
      />
    </div>
  );
}

export default ReAddPlans;
