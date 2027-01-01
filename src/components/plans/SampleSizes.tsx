// "These are still our sample sizes": said again on the design and on Send,
// with the sizes one tap away, so nobody is priced for a room they never gave.
import { useState } from "react";
import { usePlanFlow } from "@/lib/plans/store";
import { cn } from "@/lib/utils";
import { AreaSheet } from "./AreaSheet";
import { sampleRooms, sampleSizes } from "./ownSizes";
import { Note } from "./ui";

export function SampleSizes({ className }: { className?: string }) {
  const areas = usePlanFlow((s) => s.spec.areas);
  const [editId, setEditId] = useState<string | null>(null);
  const rooms = sampleRooms(areas);
  const editing = areas.find((a) => a.id === editId) ?? null;
  return (
    <>
      {rooms.length > 0 && (
        <Note className={className}>
          <p className="font-medium">{rooms.length === 1 && !sampleSizes(rooms[0]).includes(" and ") ? "One size is still our sample." : "Some sizes are still our samples."}</p>
          <ul className="mt-2 space-y-3">
            {rooms.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                <span className="min-w-0 flex-1 basis-[12rem] text-ivory/85">
                  {a.name}: {sampleSizes(a)}.
                </span>
                <button type="button" data-area-edit={a.id} onClick={() => setEditId(a.id)} className={cn("lux-btn-ghost !min-h-[44px] shrink-0 !px-5")}>
                  Change {rooms.length > 1 ? <span className="sr-only">{a.name}</span> : "them"}
                </button>
              </li>
            ))}
          </ul>
        </Note>
      )}
      <AreaSheet area={editing} open={Boolean(editing)} onClose={() => setEditId(null)} />
    </>
  );
}

export default SampleSizes;
