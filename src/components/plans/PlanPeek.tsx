// The person's own plan pages, right next to the sizes they are typing.
import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut } from "lucide-react";
import { usePlanFiles } from "@/lib/plans/store";
import { cn } from "@/lib/utils";
import { canvasToUrl, pageBitmap, reopenPages } from "./reading";
import { RoundButton } from "./ui";

/** A page as a picture (object URL), or null while it opens. */
function usePageUrl(index: number | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (index === undefined) return;
    let alive = true;
    let made: string | null = null;
    setUrl(null);
    pageBitmap(index, 2400)
      ?.then((bmp) => {
        const c = document.createElement("canvas");
        c.width = bmp.width;
        c.height = bmp.height;
        c.getContext("2d")?.drawImage(bmp, 0, 0);
        return canvasToUrl(c);
      })
      .then((u) => {
        made = u;
        if (alive) setUrl(u);
        else URL.revokeObjectURL(u);
      })
      .catch(() => {});
    return () => {
      alive = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [index]);
  return url;
}

export function PlanPeek({ startPage, className }: { startPage?: number; className?: string }) {
  const pages = usePlanFiles((s) => s.pages);
  const [at, setAt] = useState(0);
  const [big, setBig] = useState(false);
  useEffect(() => {
    void reopenPages();
  }, []);
  useEffect(() => {
    const i = pages.findIndex((p) => p.index === startPage);
    if (i > 0) setAt(i);
  }, [pages, startPage]);
  const url = usePageUrl(pages[at]?.index);
  return (
    <div className={cn("flex min-h-0 flex-col", className)}>
      <div className="min-h-0 flex-1 overflow-auto rounded-2xl bg-[#f4f1ea]" data-vaul-no-drag>
        {url ? (
          <img src={url} alt={`Page ${at + 1} of your plan`} className={cn("block h-auto max-w-none", big ? "w-[220%]" : "w-full")} />
        ) : (
          <div className="plan-shimmer h-full min-h-[180px] w-full" aria-hidden="true" />
        )}
      </div>
      <div className="mt-2 flex items-center justify-between gap-2">
        {pages.length > 1 ? (
          <div className="flex items-center gap-2">
            <RoundButton label="Previous page" disabled={at <= 0} onClick={() => setAt(at - 1)}>
              <ChevronLeft className="h-5 w-5" aria-hidden="true" />
            </RoundButton>
            <p aria-live="polite" className="font-display text-sm text-ivory/80">
              Page {at + 1} of {pages.length}
            </p>
            <RoundButton label="Next page" disabled={at >= pages.length - 1} onClick={() => setAt(at + 1)}>
              <ChevronRight className="h-5 w-5" aria-hidden="true" />
            </RoundButton>
          </div>
        ) : (
          <p className="font-display text-sm text-ivory/80">Your plan</p>
        )}
        <RoundButton label={big ? "See the whole page" : "See it bigger"} onClick={() => setBig((b) => !b)}>
          {big ? <ZoomOut className="h-5 w-5" aria-hidden="true" /> : <ZoomIn className="h-5 w-5" aria-hidden="true" />}
        </RoundButton>
      </div>
    </div>
  );
}

export default PlanPeek;
