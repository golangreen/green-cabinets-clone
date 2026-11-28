// A whole plan page with every room we found on it marked and tagged. With
// browse on (reading off: "See your plan"), the person can page through
// every page of their plans.
import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { usePlanFiles, usePlanFlow } from "@/lib/plans/store";
import { markPage } from "@/lib/plans/drawings";
import { canvasToUrl, pageBitmap } from "./reading";
import { ResponsiveSheet } from "./ui";

export function PageSheet({
  page,
  onClose,
  tags,
  browse,
  onPage,
}: {
  page: number | null;
  onClose: () => void;
  tags: Record<string, string>;
  /** Show every page with Previous and Next. */
  browse?: boolean;
  onPage?: (page: number) => void;
}) {
  const areas = usePlanFlow((s) => s.spec.areas);
  const pages = usePlanFiles((s) => s.pages);
  const info = pages.find((p) => p.index === page);
  const ready = Boolean(info);
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    if (page == null) return;
    let alive = true;
    let made: string | null = null;
    setUrl(null);
    const marks = areas.flatMap((a) =>
      (a.sources || []).filter((s) => s.page === page).map((s) => ({ tag: tags[a.id] || "", kind: a.kind, box: s.box })),
    );
    pageBitmap(page, 2400)
      ?.then((bmp) => canvasToUrl(markPage(bmp, marks, { maxSide: 2400, legend: marks.length > 0 })))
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
    // ready: the pages were still opening when the sheet opened.
  }, [page, areas, tags, ready]);

  const marked = areas.filter((a) => (a.sources || []).some((s) => s.page === page));
  const at = pages.findIndex((p) => p.index === page);
  const many = Boolean(browse && onPage && pages.length > 1);
  const go = (d: 1 | -1) => {
    const next = pages[at + d];
    if (next && onPage) onPage(next.index);
  };
  const where = info ? `${info.fileName}${many && info.pageNo > 1 ? `, page ${info.pageNo}` : ""}.` : "Opening your plan.";
  return (
    <ResponsiveSheet
      open={page != null}
      onOpenChange={(o) => !o && onClose()}
      wide
      title={info ? (many ? `Page ${at + 1} of ${pages.length}` : `Page ${info.pageNo}`) : "Your plan"}
      description={`${where}${marked.length ? ` Marked: ${marked.map((a) => `${tags[a.id]} ${a.name}`).join(", ")}.` : ""}`}
      footer={
        many ? (
          <div className="flex items-center gap-3">
            <button type="button" onClick={() => go(-1)} disabled={at <= 0} className="lux-btn-ghost !min-h-[52px] !px-4 disabled:opacity-30" aria-label="Previous page">
              <ChevronLeft className="h-5 w-5" aria-hidden="true" />
            </button>
            <button type="button" onClick={onClose} className="lux-btn-ghost !min-h-[52px] flex-1">
              Close
            </button>
            <button
              type="button"
              onClick={() => go(1)}
              disabled={at < 0 || at >= pages.length - 1}
              className="lux-btn-ghost !min-h-[52px] !px-4 disabled:opacity-30"
              aria-label="Next page"
            >
              <ChevronRight className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        ) : (
          <button type="button" onClick={onClose} className="lux-btn-ghost !min-h-[52px] w-full">
            Close
          </button>
        )
      }
    >
      <div className="overflow-hidden rounded-2xl bg-[#f4f1ea]">
        {url ? (
          <img src={url} alt={marked.length ? `Your plan page with ${marked.map((a) => a.name).join(", ")} marked` : "Your plan page"} className="block h-auto w-full" />
        ) : (
          <div className="plan-shimmer aspect-[4/3] w-full" aria-hidden="true" />
        )}
      </div>
    </ResponsiveSheet>
  );
}

export default PageSheet;
