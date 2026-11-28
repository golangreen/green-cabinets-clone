// Step 1: add your plans (or type your sizes).
import { useRef, useState, type DragEvent } from "react";
import { Camera, Clock, FileText, FileUp, Gift, Image as ImageIcon, Ruler, ShieldCheck, X } from "lucide-react";
import type { AreaKind } from "@plans/types.ts";
import { usePlanFiles, usePlanFlow } from "@/lib/plans/store";
import { cn } from "@/lib/utils";
import { AddRoomSheet } from "./AddRoomSheet";
import { ACCEPT, MAX_FILE_MB, MAX_FILES, countPages, isPdf, isPlanFile, planPageTotal, startReading, useReading } from "./reading";
import { PRIVACY_WORDS, PRIVACY_WORDS_NO_AI, READER_OFF_WORDS } from "./describe";
import { SendAsTheyAre } from "./SendAsTheyAre";
import { ActionBar, StepHeading } from "./ui";

function sizeWords(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}

export function PlansStep({ focus }: { focus: boolean }) {
  const files = usePlanFiles((s) => s.files);
  const counts = usePlanFiles((s) => s.pageCounts);
  const setFiles = usePlanFiles((s) => s.setFiles);
  const addArea = usePlanFlow((s) => s.addArea);
  const setSource = usePlanFlow((s) => s.setSource);
  const goTo = usePlanFlow((s) => s.goTo);
  const readerOn = useReading((s) => s.readerOn);
  const roomCount = usePlanFlow((s) => s.spec.areas.length);
  const hasRooms = roomCount > 0;
  const [over, setOver] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [roomsOpen, setRoomsOpen] = useState(false);
  const pick = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);

  const add = (list: FileList | File[] | null) => {
    if (!list) return;
    const incoming = Array.from(list);
    const ok = incoming.filter(isPlanFile).filter((f) => f.size <= MAX_FILE_MB * 1024 * 1024);
    const skipped = incoming.length - ok.length;
    const names = new Set(files.map((f) => `${f.name}:${f.size}`));
    const fresh = ok.filter((f) => !names.has(`${f.name}:${f.size}`));
    const next = [...files, ...fresh].slice(0, MAX_FILES);
    setFiles(next);
    for (const f of fresh) if (isPdf(f)) void countPages(f);
    setNote(
      skipped
        ? `We added the files we can read. PDF, JPG and PNG files up to ${MAX_FILE_MB} MB work best.`
        : files.length + fresh.length > MAX_FILES
          ? `We kept the first ${MAX_FILES} files.`
          : null,
    );
  };

  const remove = (i: number) => setFiles(files.filter((_, j) => j !== i));

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    add(e.dataTransfer.files);
  };

  const typeSizes = (kind: AreaKind) => {
    const a = addArea(kind);
    setSource("typed");
    // Plans added while reading is off still come with the request.
    usePlanFlow.getState().setPlanSource("typed", { pages: files.length ? planPageTotal() || undefined : undefined });
    setRoomsOpen(false);
    useReading.getState().setEditArea(a.id);
    goTo("check");
  };

  const pageWords = (f: File) => {
    const c = counts[f.name];
    if (!isPdf(f)) return "Photo";
    if (c === undefined) return "Counting pages";
    if (c === "error") return "We will open it when we read";
    return c === 1 ? "1 page" : `${c} pages`;
  };

  return (
    <div>
      <StepHeading focus={focus} title="Add your plans" className="!mb-5" lede={readerOn ? undefined : READER_OFF_WORDS} />

      {hasRooms && (
        <div className="mb-5 flex flex-col items-stretch gap-2 rounded-2xl border border-brass/40 bg-brass/[0.06] px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="font-display text-[0.95rem] text-ivory/90">{roomCount === 1 ? "You have 1 room saved." : `You have ${roomCount} rooms saved.`}</p>
          <button type="button" onClick={() => goTo("check")} className={`${files.length ? "lux-btn-ghost" : "lux-btn"} !min-h-[48px] sm:min-w-[220px]`}>
            Go back to your rooms
          </button>
        </div>
      )}

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
        data-over={over}
        className={cn(
          "plan-drop rounded-3xl border border-dashed border-white/25 bg-white/[0.02] text-center transition-colors duration-200",
          files.length ? "px-5 py-6" : "px-5 py-8 sm:py-14",
        )}
      >
        {!files.length && (
          <>
            <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-brass/[0.12] text-brass">
              <FileUp className="h-6 w-6" aria-hidden="true" />
            </span>
            <p className="mt-5 font-lux text-[1.7rem] leading-tight text-ivory">Drop your plans here</p>
            <p className="mt-1 font-display text-sm text-stone">PDF, JPG or PNG. Big sets are fine.</p>
          </>
        )}
        <div className={cn("flex flex-col items-stretch gap-3 sm:flex-row sm:justify-center", !files.length && "mt-7")}>
          <button type="button" onClick={() => pick.current?.click()} className={cn(files.length ? "lux-btn-ghost" : "lux-btn", "!min-h-[52px] sm:min-w-[200px]")}>
            <FileText className="h-5 w-5" aria-hidden="true" />
            {files.length ? "Add more files" : "Choose files"}
          </button>
          <button
            type="button"
            onClick={() => camera.current?.click()}
            className="lux-btn-ghost !min-h-[52px] !hidden sm:min-w-[200px] [@media(pointer:coarse)]:!inline-flex"
          >
            <Camera className="h-5 w-5" aria-hidden="true" />
            Take a photo
          </button>
        </div>
        <input ref={pick} type="file" multiple accept={ACCEPT} className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
        <input ref={camera} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
      </div>

      {note && (
        <p role="status" className="mt-3 font-display text-sm text-ivory/80">
          {note}
        </p>
      )}

      {files.length > 0 && (
        <ul aria-label="Your files" className="mt-5 divide-y divide-white/10 overflow-hidden rounded-2xl border border-white/10 bg-ink">
          {files.map((f, i) => {
            const Icon = isPdf(f) ? FileText : ImageIcon;
            return (
              <li key={`${f.name}-${f.size}`} className="flex items-center gap-3 py-2 pl-4 pr-2">
                <Icon className="h-5 w-5 shrink-0 text-brass" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-display text-[0.95rem] text-ivory">{f.name}</span>
                  <span className="block font-display text-[0.8rem] text-stone" aria-live="polite">
                    {pageWords(f)} · {sizeWords(f.size)}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => remove(i)}
                  aria-label={`Remove ${f.name}`}
                  className="plan-press inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ivory/60 hover:text-ivory"
                >
                  <X className="h-5 w-5" aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <ul className="mt-6 grid gap-3 font-display text-[0.92rem] text-ivory/75 sm:grid-cols-3">
        <li className="flex items-center gap-3">
          <Gift className="h-5 w-5 shrink-0 text-brass" aria-hidden="true" /> Free, no obligation
        </li>
        <li className="flex items-center gap-3">
          <Clock className="h-5 w-5 shrink-0 text-brass" aria-hidden="true" /> Takes a few minutes
        </li>
        <li className="flex items-center gap-3">
          <ShieldCheck className="h-5 w-5 shrink-0 text-brass" aria-hidden="true" /> Your plans are private
        </li>
      </ul>
      <p className="mt-3 font-display text-[0.85rem] leading-relaxed text-stone">{readerOn ? PRIVACY_WORDS : PRIVACY_WORDS_NO_AI}</p>

      {files.length > 0 && !readerOn && (
        <div className="mt-8 border-t border-white/10 pt-6">
          <p className="font-display text-[0.95rem] text-ivory/75">Rather not type sizes?</p>
          <SendAsTheyAre className="mt-3" />
        </div>
      )}

      {!files.length && (
        <div className="mt-10 border-t border-white/10 pt-8 text-center">
          <p className="font-display text-[0.95rem] text-ivory/70">No plans yet?</p>
          <button type="button" onClick={() => setRoomsOpen(true)} className="lux-btn-ghost mt-3 !min-h-[52px] w-full sm:w-auto sm:min-w-[260px]">
            <Ruler className="h-5 w-5" aria-hidden="true" />
            Type your sizes
          </button>
        </div>
      )}

      {files.length > 0 && (
        <ActionBar>
          <p className="hidden flex-1 font-display text-sm text-stone sm:block">
            {files.length === 1 ? "1 file ready" : `${files.length} files ready`}. {readerOn ? "Reading takes a few minutes." : "Next, tell us your rooms."}
          </p>
          {readerOn ? (
            <button type="button" onClick={() => void startReading()} className="lux-btn !min-h-[52px] flex-1 sm:flex-none sm:min-w-[240px]">
              Read my plans
            </button>
          ) : (
            <button type="button" onClick={() => setRoomsOpen(true)} className="lux-btn !min-h-[52px] flex-1 sm:flex-none sm:min-w-[240px]">
              Next: add your rooms
            </button>
          )}
        </ActionBar>
      )}

      <AddRoomSheet open={roomsOpen} onOpenChange={setRoomsOpen} onPick={typeSizes} askProject />
    </div>
  );
}

export default PlansStep;
