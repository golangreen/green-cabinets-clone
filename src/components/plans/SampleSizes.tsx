// "These are still our sample sizes": said again on the design and on Send,
// with the sizes one tap away, so nobody is priced for a room they never gave.
import { useState } from "react";
import { usePlanFlow } from "@/lib/plans/store";
import { cn } from "@/lib/utils";
import type { Area } from "@plans/types.ts";
import { AreaSheet } from "./AreaSheet";
import { sampleRooms, sampleSizes } from "./ownSizes";
import { hold, roomName } from "./words";
import { Note } from "./ui";

const one = (a: Area) => !sampleSizes(a).includes(" and ");

/** All rooms together, or one (`only`) inside its own card. */
export function SampleSizes({ className, only }: { className?: string; only?: Area }) {
  const areas = usePlanFlow((s) => s.spec.areas);
  const [editId, setEditId] = useState<string | null>(null);
  const rooms = sampleRooms(only ? [only] : areas);
  const editing = areas.find((a) => a.id === editId) ?? null;
  return (
    <>
      {rooms.length > 0 && (
        <Note className={className}>
          <p className="font-medium">{rooms.length === 1 && one(rooms[0]) ? "One size is still our sample." : "Some sizes are still our samples."}</p>
          <ul className="mt-2 space-y-3">
            {rooms.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                <span className="min-w-0 flex-1 basis-[12rem] text-ivory/85">
                  {hold(only ? sampleSizes(a).replace(/^./, (c) => c.toUpperCase()) : `${roomName(a)}: ${sampleSizes(a)}`)}.
                </span>
                <button type="button" data-area-edit={a.id} onClick={() => setEditId(a.id)} className={cn("lux-btn-ghost !min-h-[44px] shrink-0 !px-5")}>
                  Change {rooms.length > 1 ? <span className="sr-only">{a.name}</span> : one(a) ? "it" : "them"}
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
