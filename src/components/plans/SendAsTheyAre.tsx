// "Send my plans as they are": no rooms or sizes needed, we price the plans by
// hand. Offered whenever plans are added and reading is off, busy or failed.
import { Send } from "lucide-react";
import { usePlanFlow } from "@/lib/plans/store";
import { cn } from "@/lib/utils";
import { clearReadError } from "./reading";

export function SendAsTheyAre({ className, hint = "We price them by hand. No sizes needed." }: { className?: string; hint?: string }) {
  const send = usePlanFlow((s) => s.sendPlansAsTheyAre);
  return (
    <button
      type="button"
      onClick={() => {
        clearReadError();
        send();
      }}
      className={cn("plan-press flex min-h-[64px] w-full items-center gap-4 rounded-2xl border border-white/15 px-4 py-3 text-left hover:border-white/35", className)}
    >
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brass/[0.12] text-brass">
        <Send className="h-5 w-5" aria-hidden="true" />
      </span>
      <span>
        <span className="block font-display text-[1rem] text-ivory">Send my plans as they are</span>
        <span className="block font-display text-[0.88rem] text-stone">{hint}</span>
      </span>
    </button>
  );
}

export default SendAsTheyAre;
