// One room on the Check step: where we found it on the plan (highlighted),
// what is in it in plain words, and Edit sizes / Remove.
import { useEffect, useMemo, useState } from "react";
import { AlertCircle, Maximize2, Pencil, Trash2 } from "lucide-react";
import type { Area } from "@plans/types.ts";
import { layoutArea } from "@plans/layout.ts";
import { cn } from "@/lib/utils";
import { cropArea, markPage } from "@/lib/plans/drawings";
import { areaSummary, checkWords, roomNotes } from "./describe";
import { sampleNote } from "./ownSizes";
import { hold } from "./words";
import { canvasToUrl, pageBitmap } from "./reading";
import { RoomOutline } from "./RoomOutline";
import { KIND_ICONS } from "./AddRoomSheet";

/** A highlighted crop of the plan where this room was found (object URL), or null. */
export function useAreaCrop(area: Area, tag: string, pagesReady: boolean): string | null | "loading" {
  const src = area.sources?.[0];
  const [url, setUrl] = useState<string | null | "loading">(src && pagesReady ? "loading" : null);
  const key = src ? `${src.page}:${src.box.join(",")}:${tag}` : "";
  useEffect(() => {
    if (!src || !pagesReady) {
      setUrl(null);
      return;
    }
    let alive = true;
    let made: string | null = null;
    setUrl("loading");
    const p = pageBitmap(src.page);
    if (!p) {
      setUrl(null);
      return;
    }
    p.then((bmp) => {
      const marked = markPage(bmp, [{ tag, kind: area.kind, box: src.box }], { maxSide: 2400 });
      return canvasToUrl(cropArea(marked, src.box, { maxSide: 960 }));
    })
      .then((u) => {
        made = u;
        if (alive) setUrl(u);
        else URL.revokeObjectURL(u);
      })
      .catch(() => alive && setUrl(null));
    return () => {
      alive = false;
      if (made) URL.revokeObjectURL(made);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, pagesReady]);
  return url;
}

export function needsCheck(area: Area): boolean {
  return Boolean(area.check) || (typeof area.confidence === "number" && area.confidence < 0.6);
}

export function AreaCard({
  area,
  tag,
  pagesReady,
  onEdit,
  onRemove,
  onShowPage,
}: {
  area: Area;
  tag: string;
  pagesReady: boolean;
  onEdit: () => void;
  onRemove: () => void;
  onShowPage: (page: number) => void;
}) {
  const crop = useAreaCrop(area, tag, pagesReady);
  const flag = needsCheck(area);
  const note = flag ? checkWords(area) || { lead: "Please check this size.", rest: "" } : null;
  const layout = useMemo(() => {
    try {
      return layoutArea(area);
    } catch {
      return null;
    }
  }, [area]);
  const notes = useMemo(() => {
    const ours = [hold(sampleNote(area))].filter(Boolean);
    return layout ? [...ours, ...roomNotes(area, layout)] : ours;
  }, [area, layout]);
  const Icon = KIND_ICONS[area.kind];
  const page = area.sources?.[0]?.page;
  const titleId = `area-${area.id}`;

  return (
    <article aria-labelledby={titleId} className={cn("overflow-hidden rounded-3xl border bg-ink", flag ? "border-brass/50" : "border-white/10")}>
      <div className="plan-split plan-card-split grid sm:grid-cols-[minmax(0,min(18rem,45%))_minmax(0,1fr)]">
        {crop ? (
          <button
            type="button"
            onClick={() => page != null && onShowPage(page)}
            className="plan-press group relative block aspect-[16/10] w-full overflow-hidden bg-white sm:aspect-auto sm:h-full sm:min-h-[12rem]"
            aria-label={`See where we found the ${area.name.toLowerCase()} on your plan`}
          >
            {crop === "loading" ? (
              <span className="plan-shimmer absolute inset-0" aria-hidden="true" />
            ) : (
              <img src={crop} alt="" className="absolute inset-0 h-full w-full object-contain" />
            )}
            <span className="absolute bottom-2 right-2 inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-ink/85 px-3 font-display text-[0.8rem] text-ivory">
              <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" /> See the page
            </span>
          </button>
        ) : (
          <div className="flex items-center justify-center border-b border-white/10 bg-[#141311] p-4 sm:border-b-0 sm:border-r">
            {/* Only the wall lengths, big enough to check at a glance. */}
            <RoomOutline area={area} layout={layout} className="h-[170px] max-w-[360px] sm:h-[190px]" />
          </div>
        )}

        <div className="p-5 sm:p-6">
          <div className="plan-icon-row flex items-start gap-3">
            <span className="mt-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brass/[0.12] text-brass">
              <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
            </span>
            <div>
              <h3 id={titleId} className="break-words font-lux text-[1.55rem] leading-tight text-ivory">
                {area.name}
              </h3>
              {area.sources?.length ? (
                <p className="font-display text-[0.78rem] uppercase tracking-[0.16em] text-brass">Marked {tag} on your plan</p>
              ) : null}
            </div>
          </div>

          <p className="mt-3 font-display text-[0.98rem] leading-relaxed text-ivory/80">{hold(areaSummary(area))}</p>

          {note && (
            <p className="mt-3 flex items-start gap-2 rounded-xl bg-brass/[0.08] px-3 py-2.5 font-display text-[0.9rem] text-ivory">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-brass" aria-hidden="true" />
              <span>
                <span className="font-medium">{note.lead}</span>
                {note.rest ? ` ${note.rest}` : null}
              </span>
            </p>
          )}

          {notes.map((t) => (
            <p key={t} className="mt-3 flex items-start gap-2 rounded-xl bg-brass/[0.08] px-3 py-2.5 font-display text-[0.92rem] text-ivory">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-brass" aria-hidden="true" />
              {t}
            </p>
          ))}

          <div className="mt-5 flex flex-wrap items-center gap-2">
            <button type="button" data-area-edit={area.id} onClick={onEdit} className={cn("lux-btn-ghost !min-h-[48px] !px-5", flag && "!border-brass/80")}>
              <Pencil className="h-4 w-4" aria-hidden="true" />
              {flag ? "Check sizes" : "Edit sizes"}
            </button>
            <button
              type="button"
              onClick={onRemove}
              className="plan-press inline-flex min-h-[48px] items-center gap-2 rounded-full px-4 font-display text-[0.92rem] text-ivory/65 hover:text-ivory"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              Remove
              <span className="sr-only"> {area.name}</span>
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}

export default AreaCard;
