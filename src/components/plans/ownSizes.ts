// A room starts with sample sizes, so the 3D and the price show something at
// once. These words keep them honest: on the room, on the design, on Send and
// in the message the shop gets.
import type { Area } from "@plans/types.ts";
import { mainSizes, type MainSize } from "@/lib/plans/areas";
import { formatLength } from "@/lib/plans/units";

const list = (parts: string[]) => (parts.length <= 1 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`);
const each = (sizes: MainSize[]) => list(sizes.map((s) => `${s.words} ${formatLength(s.value)}`));

/** On the room: "These are still our sample sizes. ..." Empty when every size is theirs. */
export function sampleNote(area: Area): string {
  const sizes = mainSizes(area);
  const ours = sizes.filter((s) => s.ours);
  if (!ours.length) return "";
  if (ours.length === sizes.length) return `${ours.length === 1 ? "This is still our sample size" : "These are still our sample sizes"}: ${each(ours)}. Change ${ours.length === 1 ? "it" : "them"} to yours.`;
  return `Still our sample size${ours.length === 1 ? "" : "s"}: ${each(ours)}. Change ${ours.length === 1 ? "it" : "them"} to yours.`;
}

/** "long wall 12 ft and side wall 9 ft": the sizes of a room that are still our samples, or "". */
export const sampleSizes = (area: Area): string => each(mainSizes(area).filter((s) => s.ours));

/** Every room that still has a sample size in it. */
export const sampleRooms = (areas: Area[]): Area[] => areas.filter((a) => mainSizes(a).some((s) => s.ours));

/** How a sent room says it: the shop and the design page read it in the room's check. */
export const SAMPLE_CHECK = "Our sample sizes, not changed yet";

/** One line per such room for the shop, in words they can act on. */
export function sampleLeads(areas: Area[]): string[] {
  return sampleRooms(areas).map((a) => {
    const sizes = mainSizes(a);
    const ours = sizes.filter((s) => s.ours);
    return ours.length === sizes.length
      ? `${a.name}: customer did not change the sizes (our sample: ${each(ours)}).`
      : `${a.name}: customer did not change these sizes (our sample: ${each(ours)}).`;
  });
}
