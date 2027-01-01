// The size editor in a bottom sheet (phones) or dialog (bigger screens).
// Every change is saved as it is typed, so a phone call or a reload never
// brings our sample sizes back; only Cancel returns to the sizes before.
// A size we can not read is never priced in silence: the main button goes to
// that box instead, and closing the sheet leaves a note on the room.
import { useEffect, useMemo, useRef, useState } from "react";
import { FileSearch } from "lucide-react";
import type { Area } from "@plans/types.ts";
import { layoutArea } from "@plans/layout.ts";
import { isSampleArea } from "@/lib/plans/areas";
import { usePlanFiles, usePlanFlow } from "@/lib/plans/store";
import { AreaEditor } from "./AreaEditor";
import { SizesAsked } from "./fields";
import { PlanPeek } from "./PlanPeek";
import { loadSellTable, usePrice } from "./price";
import { RoomOutline } from "./RoomOutline";
import { ResponsiveSheet, useDrawer, useSheetPages } from "./ui";

export const ROUGH_WORDS = "A rough size is fine. We check every size.";
const SAMPLE_WORDS = `These are sample sizes. Change them to yours. ${ROUGH_WORDS}`;

/** The first size box that is empty or that we can not read. */
const troubleIn = (el: HTMLElement | null) => el?.querySelector<HTMLInputElement>("input[data-size-trouble]") ?? null;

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
  const fields = useRef<HTMLDivElement>(null);
  /** The main button was pressed with a size missing: every such box says so. */
  const [asked, setAsked] = useState(false);

  useEffect(() => {
    if (open) {
      setDraft(area);
      setAsked(false);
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
    const box = troubleIn(fields.current);
    const words = box?.value.trim().slice(0, 60);
    const check = box && `Please check this size. ${words ? `We could not read "${words}"` : "It was left empty"}: ${box.dataset.sizeTrouble}`;
    updateArea(draft.id, { ...rest, confidence: 1, ...(check ? { check } : {}) });
  };

  /** Show my price: goes on only when every size can be read. */
  const done = () => {
    const box = troubleIn(fields.current);
    if (!box) return close(true);
    setAsked(true);
    box.focus({ preventScroll: true });
    box.scrollIntoView?.({ block: "center" });
  };

  const close = (keep: boolean) => {
    if (keep) save();
    else if (isNew && area) removeArea(area.id);
    else if (before.current) updateArea(before.current.id, before.current);
    onClose();
  };

  if (!draft) return null;
  // Gone with the first size they give.
  const sample = isSampleArea(draft);
  const startPage = draft.sources?.[0]?.page;
  const editor = (
    <div ref={fields}>
      <SizesAsked.Provider value={asked}>
        <AreaEditor area={draft} onChange={change} sample drawing={!pages} hasPlans={hasPlans} plan={drawer && !pages && hasPlans ? <PlanPeek startPage={startPage} className="h-[max(200px,34dvh)]" /> : undefined} />
      </SizesAsked.Provider>
    </div>
  );
  const picture = !pages ? undefined : hasPlans ? <PlanPeek startPage={startPage} className="h-full" /> : <Outline area={draft} note={sample ? SAMPLE_WORDS : ROUGH_WORDS} />;
  return (
    <ResponsiveSheet
      open={open}
      onOpenChange={(o) => {
        if (!o && !cancelled.current) close(true);
      }}
      title={isNew ? `${draft.name} sizes` : `Edit ${draft.name.toLowerCase()}`}
      description={sample ? SAMPLE_WORDS : ROUGH_WORDS}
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
        // Two rows when there is no room for both side by side (large text): the main one on top.
        <div className="flex flex-wrap-reverse gap-x-2 gap-y-3">
          <button
            type="button"
            className="lux-btn-ghost !min-h-[52px] flex-1 basis-[5.5rem] !px-3"
            onClick={() => {
              cancelled.current = true;
              close(false);
            }}
          >
            Cancel
          </button>
          <button type="button" className="lux-btn !min-h-[52px] flex-[2] basis-[8.5rem] !px-3" onClick={done}>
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
