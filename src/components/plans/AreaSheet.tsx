// The size editor in a bottom sheet (phones) or dialog (bigger screens).
// Every change is saved as it is typed, so a phone call or a reload never
// brings our sample sizes back; only Cancel returns to the sizes before.
import { useEffect, useMemo, useRef, useState } from "react";
import { FileSearch } from "lucide-react";
import type { Area } from "@plans/types.ts";
import { layoutArea } from "@plans/layout.ts";
import { isSampleArea } from "@/lib/plans/areas";
import { usePlanFiles, usePlanFlow } from "@/lib/plans/store";
import { AreaEditor } from "./AreaEditor";
import { PlanPeek } from "./PlanPeek";
import { loadSellTable, usePrice } from "./price";
import { RoomOutline } from "./RoomOutline";
import { ResponsiveSheet, useDrawer, useSheetPages } from "./ui";

const SAMPLE_WORDS = "These are sample sizes. Change them to yours. Close is fine, we check every size.";

export function AreaSheet({ area, open, onClose, isNew }: { area: Area | null; open: boolean; onClose: () => void; isNew?: boolean }) {
  const updateArea = usePlanFlow((s) => s.updateArea);
  const removeArea = usePlanFlow((s) => s.removeArea);
  // The sizes are saved as they change, so this is the price the next page will show.
  const price = usePrice(usePlanFlow((s) => s.spec)).price;
  const hasPlans = usePlanFiles((s) => s.files.length > 0);
  const drawer = useDrawer(open);
  // Folding phones and phones held sideways: the picture has a page of its own.
  const pages = useSheetPages() && drawer;
  const [draft, setDraft] = useState<Area | null>(area);
  const [peek, setPeek] = useState(false);
  /** The room as it was when the sheet opened (for Cancel), and whether its sizes were ours. */
  const before = useRef<Area | null>(area);
  const cancelled = useRef(false);

  useEffect(() => {
    if (open) {
      setDraft(area);
      before.current = area;
      cancelled.current = false;
      setPeek(false);
      // The price table loads while the sizes are typed, so the price is there at once.
      void loadSellTable().catch(() => undefined);
    }
    // Only when the sheet opens for a room
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, area?.id]);

  const named = (a: Area): Area => ({ ...a, name: a.name.trim() || before.current?.name || "Room" });

  const change = (next: Area) => {
    setDraft(next);
    updateArea(next.id, named(next));
  };

  const save = () => {
    if (!draft) return;
    // The person looked at it: the reader's doubt is answered.
    const { check: _check, ...rest } = named(draft);
    updateArea(draft.id, { ...rest, confidence: 1 });
  };

  const close = (keep: boolean) => {
    if (keep) save();
    else if (isNew && area) removeArea(area.id);
    else if (before.current) updateArea(before.current.id, before.current);
    onClose();
  };

  if (!draft) return null;
  const sample = before.current && isSampleArea(before.current) ? before.current : undefined;
  const startPage = draft.sources?.[0]?.page;
  const editor = <AreaEditor area={draft} onChange={change} sample={sample} drawing={!pages} hasPlans={hasPlans} />;
  const picture = !pages ? undefined : hasPlans ? <PlanPeek startPage={startPage} className="h-full" /> : <Outline area={draft} note={sample && SAMPLE_WORDS} />;
  return (
    <ResponsiveSheet
      open={open}
      onOpenChange={(o) => {
        if (!o && !cancelled.current) close(true);
      }}
      title={isNew ? `${draft.name} sizes` : `Edit ${draft.name.toLowerCase()}`}
      description={sample ? SAMPLE_WORDS : "Type sizes the way you say them, like 12 ft 6 in."}
      wide={hasPlans}
      picture={picture}
      // Room for the outline that stays on top (only on screens tall enough for it).
      bodyClassName="scroll-pt-4 [@media(min-height:700px)]:scroll-pt-[170px] [@media(min-height:700px)]:sm:scroll-pt-[215px]"
      onCloseAutoFocus={(e) => {
        e.preventDefault();
        const id = draft?.id;
        const el = (id && document.querySelector<HTMLElement>(`[data-area-edit="${id}"]`)) || document.querySelector<HTMLElement>("[data-add-room]");
        el?.focus({ preventScroll: true });
      }}
      footer={
        <div className="flex gap-3">
          <button
            type="button"
            className="lux-btn-ghost !min-h-[52px] flex-1 !px-4"
            onClick={() => {
              cancelled.current = true;
              close(false);
            }}
          >
            Cancel
          </button>
          <button type="button" className="lux-btn !min-h-[52px] flex-[2] !px-3" onClick={() => close(true)}>
            {price?.handPriced ? "Save sizes" : "Show my price"}
          </button>
        </div>
      }
    >
      {/* One shape for every screen, so folding the phone never restarts the form. */}
      <div className={hasPlans && !drawer ? "grid grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] gap-8" : undefined}>
        <div className={hasPlans && !pages ? undefined : "hidden"}>
          {drawer && !pages && hasPlans && (
            <>
              <button
                type="button"
                aria-expanded={peek}
                onClick={() => setPeek((p) => !p)}
                className="plan-press mb-3 flex min-h-[48px] w-full items-center gap-3 rounded-2xl border border-white/15 px-4 text-left font-display text-[0.95rem] text-ivory"
              >
                <FileSearch className="h-5 w-5 shrink-0 text-brass" aria-hidden="true" />
                {peek ? "Hide my plan" : "See my plan"}
              </button>
              {peek && <PlanPeek startPage={startPage} className="mb-5 h-[44dvh]" />}
            </>
          )}
          {!drawer && hasPlans && <PlanPeek startPage={startPage} className="sticky top-0 h-[calc(88dvh-16rem)]" />}
        </div>
        {editor}
      </div>
    </ResponsiveSheet>
  );
}

/** The room's outline on its own page. */
function Outline({ area, note }: { area: Area; /** Shown here when there is no height for it above the questions. */ note?: string }) {
  const layout = useMemo(() => {
    try {
      return layoutArea(area);
    } catch {
      return null;
    }
  }, [area]);
  return (
    <div className="flex h-full flex-col rounded-2xl border border-white/10 bg-[#141311]">
      <RoomOutline area={area} layout={layout} className="min-h-0 flex-1" />
      {note && <p className="plan-sheet-note px-4 pb-3 text-center font-display text-sm leading-snug text-stone">{note}</p>}
    </div>
  );
}

export default AreaSheet;
