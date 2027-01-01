// Step 1: two ways to start. Type a few sizes (a price now), or send the plans
// (we price them by hand, or the plan reader finds the rooms when it is on).
import { useEffect, useId, useRef, useState, type DragEvent } from "react";
import { Camera, Clock, FileText, FileUp, Gift, Image as ImageIcon, Ruler, ShieldCheck, X } from "lucide-react";
import type { AreaKind } from "@plans/types.ts";
import { usePlanFiles, usePlanFlow } from "@/lib/plans/store";
import { cn } from "@/lib/utils";
import { AddRoomSheet } from "./AddRoomSheet";
import { ACCEPT, MAX_FILE_MB, MAX_FILES, clearReadError, countPages, isPdf, isPlanFile, planPageTotal, startReading, useReading } from "./reading";
import { PLANS_CARD_WORDS, PLANS_CARD_WORDS_AI, PRIVACY_TIP_FREE, PRIVACY_WORDS, PRIVACY_WORDS_FREE, PRIVACY_WORDS_NO_AI } from "./describe";
import { ReaderNote } from "./ReaderNote";
import { withEmailLink } from "./words";
import { StepHeading } from "./ui";

/** Files shown before "Show all". */
const SHOWN = 3;
/** The sizes card's link: a tap before the page is fully awake is kept in the address, and answered once it is. */
const SIZES_HASH = "#type-sizes";

function sizeWords(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}

/** What to say about the files that were not added (null when all of them were). */
export function skippedWords(incoming: File[], added: number): string | null {
  const wrong = incoming.filter((f) => !isPlanFile(f));
  const big = incoming.filter((f) => isPlanFile(f) && f.size > MAX_FILE_MB * 1024 * 1024);
  const bad = [...wrong, ...big];
  if (!bad.length) return null;
  const many = bad.length > 1;
  const names = added ? bad.map((f) => f.name).join(", ") : many ? "those files" : "that file";
  const ask = wrong.length
    ? `Please send a PDF, JPG or PNG, or email ${many ? "them" : "it"} to`
    : `${many ? "They are" : "It is"} over ${MAX_FILE_MB} MB. Please email ${many ? "them" : "it"} to`;
  return `We could not add ${names}. ${ask} orders@greencabinetsny.com.`;
}

export function PlansStep({ focus }: { focus: boolean }) {
  const files = usePlanFiles((s) => s.files);
  const counts = usePlanFiles((s) => s.pageCounts);
  const setFiles = usePlanFiles((s) => s.setFiles);
  const addArea = usePlanFlow((s) => s.addArea);
  const setSource = usePlanFlow((s) => s.setSource);
  const goTo = usePlanFlow((s) => s.goTo);
  const sendAsTheyAre = usePlanFlow((s) => s.sendPlansAsTheyAre);
  // Automatic reading is offered only once we know it is on.
  const reading = useReading((s) => s.readerOn && s.readerKnown);
  // On Google's free plan the plans are not private once they are read: said at the button, before the tap.
  const free = useReading((s) => s.free) && reading;
  const roomCount = usePlanFlow((s) => s.spec.areas.length);
  const hasRooms = roomCount > 0;
  const hasFiles = files.length > 0;
  const [over, setOver] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const [roomsOpen, setRoomsOpen] = useState(false);
  const [justAdded, setJustAdded] = useState(false);
  const pick = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);

  const add = (list: FileList | File[] | null) => {
    const incoming = Array.from(list || []);
    if (!incoming.length) return;
    const have = usePlanFiles.getState().files;
    const ok = incoming.filter(isPlanFile).filter((f) => f.size <= MAX_FILE_MB * 1024 * 1024);
    const names = new Set(have.map((f) => `${f.name}:${f.size}`));
    const fresh = ok.filter((f) => !names.has(`${f.name}:${f.size}`));
    if (fresh.length) {
      setFiles([...have, ...fresh].slice(0, MAX_FILES));
      setJustAdded(true);
      for (const f of fresh) if (isPdf(f)) void countPages(f);
    }
    setNote(
      skippedWords(incoming, fresh.length) || (have.length + fresh.length > MAX_FILES ? `We kept the first ${MAX_FILES} files.` : !fresh.length ? "You added that already." : null),
    );
  };

  const take = (input: HTMLInputElement | null) => {
    if (!input?.files?.length) return;
    add(input.files);
    input.value = "";
  };

  // Taps made while the page was still loading: a file already picked, or "Type my sizes".
  useEffect(() => {
    take(pick.current);
    take(camera.current);
    if (window.location.hash === SIZES_HASH) {
      window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
      setRoomsOpen(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The first file swaps the two cards for the file list: start again from the top.
  useEffect(() => {
    if (justAdded) window.scrollTo?.({ top: 0, behavior: "auto" });
  }, [justAdded]);

  const remove = (i: number) => {
    setNote(null);
    setFiles(files.filter((_, j) => j !== i));
    if (files.length === 1) setJustAdded(false);
  };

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

  const sendPlans = () => {
    clearReadError();
    sendAsTheyAre();
  };

  const pageWords = (f: File) => {
    const c = counts[f.name];
    if (!isPdf(f)) return "Photo";
    if (c === undefined) return "Counting pages";
    if (c === "error") return "PDF";
    return c === 1 ? "1 page" : `${c} pages`;
  };

  const pickers = (
    <>
      <FilePick inputRef={pick} label={hasFiles ? "Add more files" : "Choose files"} icon={FileText} multiple accept={ACCEPT} onPick={take} />
      <FilePick inputRef={camera} label="Take a photo" icon={Camera} accept="image/*" capture="environment" onPick={take} className="hidden [@media(pointer:coarse)]:block" />
    </>
  );

  const message = note && (
    <div>
      <p role="alert" className="mb-4 rounded-2xl border border-brass/40 bg-brass/[0.07] px-4 py-3 font-display text-[0.95rem] leading-relaxed text-ivory">
        {withEmailLink(note)}
      </p>
    </div>
  );

  return (
    <div
      className="plan-pages"
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={onDrop}
    >
      {hasRooms && (
        <div>
          <div className="mb-4 flex flex-col items-stretch gap-3 rounded-3xl border border-white/15 p-5 sm:flex-row sm:items-center sm:justify-between book:!flex-col book:!items-stretch">
            <p className="font-display text-[1rem] text-ivory">{roomCount === 1 ? "You have 1 room saved." : `You have ${roomCount} rooms saved.`}</p>
            <button type="button" onClick={() => goTo("check")} className="lux-btn !min-h-[52px] sm:min-w-[240px] book:!min-w-0">
              Go back to your rooms
            </button>
          </div>
        </div>
      )}

      {hasFiles ? (
        <>
          <div className="plan-left">
            <StepHeading focus={focus || justAdded} title={`Got it. ${files.length === 1 ? "1 file" : `${files.length} files`} added.`} className="!mb-4" />
            {message}
            <ul aria-label="Your files" className="divide-y divide-white/10 overflow-hidden rounded-2xl border border-white/10 bg-ink">
              {(all ? files : files.slice(0, SHOWN)).map((f, i) => {
                const Icon = isPdf(f) ? FileText : ImageIcon;
                return (
                  <li key={`${f.name}-${f.size}`} className="flex items-center gap-3 py-2 pl-4 pr-2">
                    <Icon className="h-5 w-5 shrink-0 text-brass" aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-display text-[0.95rem] text-ivory">{f.name}</span>
                      <span className="block font-display text-sm text-stone" aria-live="polite">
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
              {!all && files.length > SHOWN && (
                <li>
                  <button
                    type="button"
                    onClick={() => setAll(true)}
                    className="flex min-h-[48px] w-full items-center justify-center font-display text-[0.95rem] text-ivory/80 hover:text-ivory"
                  >
                    Show all {files.length} files
                  </button>
                </li>
              )}
            </ul>
          </div>

          <div className="mt-5 book:mt-0">
            {free && <ReaderNote className="mb-4" />}
            <button
              type="button"
              onClick={() => (reading ? void startReading() : sendPlans())}
              className={cn(hasRooms ? "lux-btn-ghost" : "lux-btn", "!min-h-[56px] w-full !text-[1.05rem]")}
            >
              {reading ? "Read my plans" : "Send my plans"}
            </button>
            <p className="mt-2 text-center font-display text-[0.92rem] text-ivory/70">
              {reading ? "We find the cabinets for you. It takes a few minutes." : "No sizes needed. We price them for you within 1 business day."}
            </p>
          </div>

          <div className="mt-6 grid gap-3 min-[350px]:grid-cols-2 book:!grid-cols-1 md:!grid-cols-2">
            <button
              type="button"
              onClick={() => setRoomsOpen(true)}
              className={cn("lux-btn-ghost !min-h-[52px] w-full", reading ? "col-span-full sm:!col-span-1" : "[@media(pointer:coarse)]:col-span-full")}
            >
              <Ruler className="h-5 w-5 shrink-0" aria-hidden="true" />
              {reading ? "Type my sizes instead" : "Get an instant range"}
            </button>
            {reading && (
              <button type="button" onClick={sendPlans} className="lux-btn-ghost !min-h-[52px] w-full col-span-full sm:!col-span-1">
                Send my plans as they are
              </button>
            )}
            {pickers}
          </div>
        </>
      ) : (
        <>
          <StepHeading focus={focus} title="How do you want to start?" className="sr-only" />
          {message}
          <div className="plan-cards plan-fit grid gap-3 [--fit:max(15rem,40%)] sm:gap-4">
            <StartCard icon={Ruler} title="I know my sizes." text="See a price now.">
              <a
                href={SIZES_HASH}
                role="button"
                onClick={(e) => {
                  e.preventDefault();
                  setRoomsOpen(true);
                }}
                onKeyDown={(e) => {
                  if (e.key !== " ") return;
                  e.preventDefault();
                  setRoomsOpen(true);
                }}
                className={cn(hasRooms ? "lux-btn-ghost" : "lux-btn", "!min-h-[52px] w-full")}
              >
                {hasRooms ? "Add another room" : "Type my sizes"}
              </a>
            </StartCard>
            <StartCard icon={FileUp} title="I have plans." text={reading ? PLANS_CARD_WORDS_AI : PLANS_CARD_WORDS} over={over}>
              <div className="grid auto-cols-fr grid-flow-row gap-3 min-[350px]:grid-flow-col sm:grid-flow-row book:!grid-flow-row md:!grid-flow-col">{pickers}</div>
              <p className="mt-2 hidden text-center font-display text-sm text-stone [@media(pointer:fine)]:block">PDF, JPG or PNG. You can drop them here too.</p>
            </StartCard>
          </div>
        </>
      )}

      <ul className="mt-6 flex flex-wrap gap-x-6 gap-y-2 font-display text-[0.92rem] text-ivory/75">
        <li className="flex items-center gap-2">
          <Gift className="h-4 w-4 shrink-0 text-brass" aria-hidden="true" /> Free, no obligation
        </li>
        <li className="flex items-center gap-2">
          <Clock className="h-4 w-4 shrink-0 text-brass" aria-hidden="true" /> Takes a few minutes
        </li>
        {!free && (
          <li className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 shrink-0 text-brass" aria-hidden="true" /> Your plans are private
          </li>
        )}
      </ul>
      {/* With plans added, the free words sit at the button instead. */}
      {!(free && hasFiles) && (
        <p className="mt-3 font-display text-sm leading-relaxed text-stone">{free ? `${PRIVACY_WORDS_FREE} ${PRIVACY_TIP_FREE}` : reading ? PRIVACY_WORDS : PRIVACY_WORDS_NO_AI}</p>
      )}

      <AddRoomSheet open={roomsOpen} onOpenChange={setRoomsOpen} onPick={typeSizes} askProject />
    </div>
  );
}

export default PlansStep;

function StartCard({ icon: Icon, title, text, over, children }: { icon: typeof Ruler; title: string; text: string; over?: boolean; children: React.ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} data-over={over} className="plan-drop flex flex-col rounded-3xl border border-white/15 bg-ink p-4 transition-colors duration-200 sm:p-6">
      <div className="plan-icon-row flex flex-1 items-start gap-4">
        <span className="mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brass/[0.12] text-brass">
          <Icon className="h-5 w-5" aria-hidden="true" />
        </span>
        <div>
          <h3 id={id} className="font-lux text-[1.55rem] leading-tight text-ivory">
            {title}
          </h3>
          <p className="mt-0.5 font-display text-[0.98rem] leading-snug text-ivory/80">{text}</p>
        </div>
      </div>
      <div className="mt-4">{children}</div>
    </section>
  );
}

/** A file picker the browser opens by itself, so it works from the very first second. */
function FilePick({
  inputRef,
  label,
  icon: Icon,
  onPick,
  className,
  ...input
}: {
  inputRef: React.RefObject<HTMLInputElement>;
  label: string;
  icon: typeof Camera;
  onPick: (el: HTMLInputElement) => void;
  className?: string;
  multiple?: boolean;
  accept: string;
  capture?: "environment";
}) {
  const id = useId();
  return (
    <div className={cn("relative", className)}>
      <input {...input} ref={inputRef} id={id} type="file" className="peer sr-only" onChange={(e) => onPick(e.currentTarget)} />
      <label
        htmlFor={id}
        className="lux-btn-ghost !min-h-[52px] w-full cursor-pointer !px-3 peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brass"
      >
        <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
        {label}
      </label>
    </div>
  );
}
