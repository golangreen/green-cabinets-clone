// The size editor in a bottom sheet (phones) or dialog (bigger screens).
// Closing it any way keeps what was typed; only Cancel throws it away.
import { useEffect, useRef, useState } from "react";
import type { Area } from "@plans/types.ts";
import { usePlanFlow } from "@/lib/plans/store";
import { AreaEditor } from "./AreaEditor";
import { ResponsiveSheet } from "./ui";

export function AreaSheet({ area, open, onClose, isNew }: { area: Area | null; open: boolean; onClose: () => void; isNew?: boolean }) {
  const updateArea = usePlanFlow((s) => s.updateArea);
  const removeArea = usePlanFlow((s) => s.removeArea);
  const [draft, setDraft] = useState<Area | null>(area);
  const cancelled = useRef(false);

  useEffect(() => {
    if (open) {
      setDraft(area);
      cancelled.current = false;
    }
    // Only when the sheet opens for a room
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, area?.id]);

  const save = () => {
    if (!draft) return;
    // The person looked at it: the reader's doubt is answered.
    const { check: _check, ...rest } = draft;
    updateArea(draft.id, { ...rest, confidence: 1, name: draft.name.trim() || area?.name || "Room" });
  };

  const close = (keep: boolean) => {
    if (keep) save();
    else if (isNew && area) removeArea(area.id);
    onClose();
  };

  if (!draft) return null;
  return (
    <ResponsiveSheet
      open={open}
      onOpenChange={(o) => {
        if (!o && !cancelled.current) close(true);
      }}
      title={isNew ? `${draft.name} sizes` : `Edit ${draft.name.toLowerCase()}`}
      description="Type sizes the way you say them, like 12 ft 6 in. The drawing follows along."
      bodyClassName="scroll-pt-[220px] sm:scroll-pt-[260px]"
      onCloseAutoFocus={(e) => {
        e.preventDefault();
        const id = draft?.id;
        const el =
          (id && document.querySelector<HTMLElement>(`[data-area-edit="${id}"]`)) || document.querySelector<HTMLElement>("[data-add-room]");
        el?.focus({ preventScroll: true });
      }}
      footer={
        <div className="flex gap-3">
          <button
            type="button"
            className="lux-btn-ghost !min-h-[52px] flex-1"
            onClick={() => {
              cancelled.current = true;
              close(false);
            }}
          >
            Cancel
          </button>
          <button type="button" className="lux-btn !min-h-[52px] flex-[2]" onClick={() => close(true)}>
            Save sizes
          </button>
        </div>
      }
    >
      <AreaEditor area={draft} onChange={setDraft} />
    </ResponsiveSheet>
  );
}

export default AreaSheet;
