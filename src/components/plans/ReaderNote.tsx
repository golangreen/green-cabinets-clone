// Who else sees the plans when Google's AI reads them on its free plan. Shown at the
// button that sends them, before the tap; nothing when reading is paid for or off.
import { Info } from "lucide-react";
import { cn } from "@/lib/utils";
import { PRIVACY_TIP_FREE, PRIVACY_WORDS_FREE } from "./describe";
import { useReading } from "./reading";

export function ReaderNote({ className }: { className?: string }) {
  const show = useReading((s) => s.readerOn && s.free);
  if (!show) return null;
  return (
    <div data-reader-note className={cn("flex items-start gap-3 rounded-2xl border border-white/15 px-4 py-3", className)}>
      <Info className="mt-0.5 h-5 w-5 shrink-0 text-brass" aria-hidden="true" />
      <p className="font-display text-[0.95rem] leading-relaxed text-ivory/85">
        {PRIVACY_WORDS_FREE} {PRIVACY_TIP_FREE}
      </p>
    </div>
  );
}

export default ReaderNote;
