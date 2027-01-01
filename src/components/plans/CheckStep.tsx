// Step 2: reading the plans (honest progress), then "Here is what we found".
// Every way reading can end is said plainly: busy, failed, stopped by a
// reload, read only in part, or finished while the person typed sizes.
import { useEffect, useMemo, useRef, useState } from "react";
import { FileSearch, Loader2, Plus, Ruler } from "lucide-react";
import type { Area, AreaKind } from "@plans/types.ts";
import { missingPlanFiles, planPageTotal, usePlanFiles, usePlanFlow, type FlowSpec } from "@/lib/plans/store";
import { AddRoomSheet, ProjectTypeChoice } from "./AddRoomSheet";
import { AreaCard } from "./AreaCard";
import { AreaSheet } from "./AreaSheet";
import { areaTags } from "./describe";
import { PageSheet } from "./PageSheet";
import { PriceLine } from "./PriceLine";
import { usePrice } from "./price";
import { ReAddPlans } from "./ReAddPlans";
import { ReaderNote } from "./ReaderNote";
import { SendAsTheyAre } from "./SendAsTheyAre";
import {
  OFFER_TYPING_AFTER_MS,
  acceptPendingRead,
  cancelReading,
  clearReadError,
  dismissPendingRead,
  pageThumb,
  reopenPages,
  startReading,
  typeWhileReading,
  useReading,
} from "./reading";
import { ActionBar, BackButton, BarNote, StepHeading } from "./ui";
import { roomName } from "./words";

export function CheckStep({ focus }: { focus: boolean }) {
  const status = useReading((s) => s.status);
  const background = useReading((s) => s.background);
  const readStatus = usePlanFlow((s) => s.readStatus);
  const empty = usePlanFlow((s) => s.spec.areas.length === 0);
  if ((status === "opening" || status === "reading") && !background) return <ReadingView focus={focus} />;
  if (status === "error") return <ReadError focus={focus} />;
  if (status === "idle" && empty && readStatus === "stopped") return <ReadStopped focus={focus} />;
  if (status === "idle" && empty && readStatus === "failed") return <ReadError focus={focus} />;
  return <FoundList focus={focus} />;
}

export default CheckStep;

/** "Type your sizes" from the reading, error and stopped screens. */
function useTypeInstead() {
  const addArea = usePlanFlow((s) => s.addArea);
  const setSource = usePlanFlow((s) => s.setSource);
  return (kind: AreaKind) => {
    const a = addArea(kind);
    setSource("typed");
    usePlanFlow.getState().setPlanSource("typed", { pages: planPageTotal() || undefined });
    clearReadError();
    useReading.getState().setEditArea(a.id);
  };
}

// ------------------------------------------------------------ reading

function ReadingView({ focus }: { focus: boolean }) {
  const message = useReading((s) => s.message);
  const fraction = useReading((s) => s.fraction);
  const startedAt = useReading((s) => s.startedAt);
  const pages = usePlanFiles((s) => s.pages);
  const [roomsOpen, setRoomsOpen] = useState(false);
  const secs = useSecondsSince(startedAt);
  const pct = Math.round(Math.max(0.02, Math.min(1, fraction)) * 100);
  const offer = secs * 1000 >= OFFER_TYPING_AFTER_MS;
  return (
    <div className="plan-pages">
      <StepHeading
        focus={focus}
        className="plan-left-head"
        title="Reading your plans"
        lede="We look for every cabinet, vanity and closet, and measure them. Detailed plans can take a few minutes. You can keep this page open while we work."
      />
      <div className="rounded-3xl border border-white/10 bg-ink p-5 sm:p-7">
        <p aria-live="polite" className="font-display text-[1.05rem] text-ivory">
          {message || "Getting started"}
        </p>
        <div
          role="progressbar"
          aria-label="Reading your plans"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct}
          className="plan-progress mt-4 h-2 overflow-hidden rounded-full bg-white/10"
        >
          <div className="h-full rounded-full bg-brass" style={{ width: `${pct}%` }} />
        </div>
        <p className="mt-2 flex justify-between font-display text-sm text-stone">
          <span>{pct}%</span>
          {secs >= 5 && <span aria-hidden="true">Working for {secs < 60 ? `${secs} s` : `${Math.floor(secs / 60)} min ${secs % 60} s`}</span>}
        </p>

        {offer && (
          <div className="mt-6 rounded-2xl border border-brass/40 bg-brass/[0.07] p-4 sm:p-5">
            <p className="font-display text-[1rem] text-ivory">This is taking a while.</p>
            <p className="mt-1 font-display text-[0.92rem] leading-relaxed text-ivory/75">You can type your sizes now. We keep reading, and tell you what we found.</p>
            <button type="button" onClick={() => setRoomsOpen(true)} className="lux-btn mt-4 !min-h-[52px] w-full sm:w-auto sm:min-w-[300px]">
              <Ruler className="h-5 w-5" aria-hidden="true" />
              Type sizes while we keep reading
            </button>
          </div>
        )}

        {pages.length > 0 && (
          <ul aria-label="Your pages" className="mt-6 grid grid-cols-3 gap-2 sm:grid-cols-5">
            {pages.slice(0, 15).map((p) => (
              <li key={p.index}>
                <PageThumb index={p.index} label={`Page ${p.pageNo} of ${p.fileName}`} />
              </li>
            ))}
            {pages.length > 15 && (
              <li className="flex aspect-square items-center justify-center rounded-lg border border-white/10 font-display text-sm text-stone">+{pages.length - 15} more</li>
            )}
          </ul>
        )}
      </div>
      <div className="mt-6 flex justify-center">
        <button type="button" onClick={cancelReading} className="lux-btn-ghost !min-h-[48px]">
          Cancel
        </button>
      </div>
      <AddRoomSheet
        open={roomsOpen}
        onOpenChange={setRoomsOpen}
        title="What are we pricing?"
        askProject
        onPick={(kind) => {
          setRoomsOpen(false);
          typeWhileReading(kind);
        }}
      />
    </div>
  );
}

/** Whole seconds since a moment, ticking (so a slow read never looks stuck). */
function useSecondsSince(t0: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  return t0 ? Math.max(0, Math.floor((now - t0) / 1000)) : 0;
}

function PageThumb({ index, label }: { index: number; label: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    pageThumb(index)
      ?.then((u) => alive && setUrl(u))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [index]);
  return (
    <div className="relative aspect-square overflow-hidden rounded-lg border border-white/10 bg-[#f4f1ea]">
      {url ? <img src={url} alt={label} className="h-full w-full object-contain" /> : <span className="plan-shimmer absolute inset-0" aria-hidden="true" />}
    </div>
  );
}

// ------------------------------------------------------------ error

/** The plans the person added, and which of them are not on this device any more. */
function usePlansHere() {
  const files = usePlanFiles((s) => s.files);
  const restored = usePlanFiles((s) => s.restored);
  const notes = usePlanFlow((s) => s.planFiles);
  const missing = restored ? missingPlanFiles(notes, files) : [];
  return { files, restored, notes, missing, ready: files.length > 0 && missing.length === 0 };
}

/** Busy or failed. The same heading and words after a reload (they are kept with the flow). */
function ReadError({ focus }: { focus: boolean }) {
  const liveError = useReading((s) => s.error);
  const liveBusy = useReading((s) => s.busy);
  const saved = usePlanFlow((s) => s.readError);
  const busy = liveError ? liveBusy : Boolean(saved?.busy);
  const error = liveError || saved?.words || null;
  const { notes, missing, ready } = usePlansHere();
  const typeInstead = useTypeInstead();
  const [roomsOpen, setRoomsOpen] = useState(false);
  const hadFiles = notes.length > 0;
  // The busy words name the reader once, in the heading; the body says what to do.
  const body = busy
    ? "Type a few sizes instead. It takes about a minute. Or send your plans as they are and we price them by hand."
    : `${readFailWords(error)} Typing a few sizes takes about a minute${ready ? ", and your plans still come with your request" : ""}.`;
  return (
    <div className="plan-pages">
      <StepHeading focus={focus} className="plan-left-head" title={busy ? "Our plan reader is busy" : "We could not read these plans"} />
      <div className="rounded-3xl border border-white/10 bg-ink p-6 sm:p-8">
        <ReAddPlans missing={missing} className="mb-6" why="This page reloaded and your plans were not kept on this device. Add them again to try again or to send them." />
        <p className="font-display text-[1.02rem] leading-relaxed text-ivory/85">{body}</p>
        {ready && <ReaderNote className="mt-5" />}
        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          {/* One main button: adding the plans back comes first when they are gone. */}
          <button type="button" onClick={() => setRoomsOpen(true)} className={`${missing.length ? "lux-btn-ghost" : "lux-btn"} !min-h-[52px] sm:min-w-[260px]`}>
            <Ruler className="h-5 w-5" aria-hidden="true" />
            Type your sizes instead
          </button>
          {ready && (
            <button type="button" onClick={() => void startReading()} className="lux-btn-ghost !min-h-[52px] sm:min-w-[160px]">
              Try again
            </button>
          )}
        </div>
        {hadFiles && <SendAsTheyAre className="mt-4" />}
      </div>
      <AddRoomSheet
        open={roomsOpen}
        onOpenChange={setRoomsOpen}
        askProject
        onPick={(kind) => {
          setRoomsOpen(false);
          typeInstead(kind);
        }}
      />
    </div>
  );
}

/** The reader's words for a failed read, without repeating the heading ("We could not read these plans"). */
export function readFailWords(error: string | null): string {
  const fallback = "This happens with some scans and very large sets.";
  if (!error) return fallback;
  const rest = error.replace(/^we could not read these plans( this time)?\.\s*/i, "").trim();
  if (!rest) return fallback;
  return rest.replace(/^that happens/i, "This happens");
}

// ------------------------------------------------------------ stopped by a reload

function ReadStopped({ focus }: { focus: boolean }) {
  const { restored, missing, ready: canRead } = usePlansHere();
  const typeInstead = useTypeInstead();
  const [roomsOpen, setRoomsOpen] = useState(false);
  return (
    <div className="plan-pages">
      <StepHeading focus={focus} className="plan-left-head" title="Reading stopped" lede="The page reloaded before we finished reading your plans. Read again?" />
      <div className="rounded-3xl border border-white/10 bg-ink p-6 sm:p-8">
        <ReAddPlans missing={missing} className="mb-6" />
        <ReaderNote className="mb-5" />
        <div className="flex flex-col gap-3 sm:flex-row">
          <button type="button" disabled={!canRead} onClick={() => void startReading()} className="lux-btn !min-h-[52px] disabled:opacity-40 sm:min-w-[220px]">
            {!restored ? <Loader2 className="h-5 w-5 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null}
            Read again
          </button>
          <button type="button" onClick={() => setRoomsOpen(true)} className="lux-btn-ghost !min-h-[52px] sm:min-w-[240px]">
            <Ruler className="h-5 w-5" aria-hidden="true" />
            Type your sizes instead
          </button>
        </div>
      </div>
      <AddRoomSheet
        open={roomsOpen}
        onOpenChange={setRoomsOpen}
        askProject
        onPick={(kind) => {
          setRoomsOpen(false);
          typeInstead(kind);
        }}
      />
    </div>
  );
}

// ------------------------------------------------------------ found

function FoundList({ focus }: { focus: boolean }) {
  const areas = usePlanFlow((s) => s.spec.areas);
  const source = usePlanFlow((s) => s.source);
  const readStatus = usePlanFlow((s) => s.readStatus);
  const readInfo = usePlanFlow((s) => s.readInfo);
  const notes = usePlanFlow((s) => s.planFiles);
  const goTo = usePlanFlow((s) => s.goTo);
  const addArea = usePlanFlow((s) => s.addArea);
  const removeArea = usePlanFlow((s) => s.removeArea);
  const files = usePlanFiles((s) => s.files);
  const restored = usePlanFiles((s) => s.restored);
  const pagesReady = usePlanFiles((s) => s.pages.length > 0);
  const editAreaId = useReading((s) => s.editAreaId);
  const setEditArea = useReading((s) => s.setEditArea);
  const [newId, setNewId] = useState<string | null>(null);
  const [roomsOpen, setRoomsOpen] = useState(false);
  const [page, setPage] = useState<number | null>(null);
  const tags = useMemo(() => areaTags(areas), [areas]);
  const editing = areas.find((a) => a.id === editAreaId) || null;
  const fromPlans = source === "upload";
  const readerOn = useReading((s) => s.readerOn);
  const missing = restored ? missingPlanFiles(notes, files) : [];
  const filesHere = files.length > 0;
  const firstPage = usePlanFiles((s) => s.pages[0]?.index ?? 0);
  // Not answered yet: asked above the rooms. Answered before: below them, to change. (Fixed for the visit, so it never jumps.)
  const [askFirst] = useState(() => !(usePlanFlow.getState().spec as FlowSpec).projectType);
  // Required before any price: a business job is always priced by hand.
  const projectType = usePlanFlow((s) => (s.spec as FlowSpec).projectType);
  const [browse, setBrowse] = useState(false);
  const spec = usePlanFlow((s) => s.spec);
  const { price, failed, retry } = usePrice(spec);
  const question = useRef<HTMLDivElement>(null);
  const [missed, setMissed] = useState(false);
  /** A room just removed: "Undo" waits above the buttons until the rooms change again. */
  const [gone, setGone] = useState<{ name: string; before: Area[] } | null>(null);
  useEffect(() => {
    if (gone && areas.length >= gone.before.length) setGone(null);
  }, [areas, gone]);

  // The next steps load while the rooms are looked over, so Next opens at once.
  useEffect(() => {
    const t = window.setTimeout(() => {
      for (const load of [() => import("./MaterialsStep"), () => import("./DesignStep"), () => import("./SendStep")]) void load().catch(() => undefined);
    }, 1500);
    return () => window.clearTimeout(t);
  }, []);

  /** Next always answers: it goes on, or shows what is still missing. */
  const next = () => {
    if (projectType) return goTo("materials");
    setMissed(true);
    question.current?.scrollIntoView?.({ block: "center" });
    question.current?.querySelector<HTMLElement>('[role="radio"]')?.focus({ preventScroll: true });
  };

  // A room just added from another screen opens its sizes right away.
  useEffect(() => {
    if (editAreaId && !newId && source === "typed" && areas.length === 1) setNewId(editAreaId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const add = (kind: AreaKind) => {
    const a = addArea(kind);
    setRoomsOpen(false);
    setNewId(a.id);
    setEditArea(a.id);
  };

  const remove = (id: string) => {
    const before = usePlanFlow.getState().spec.areas;
    const removed = before.find((a) => a.id === id);
    removeArea(id);
    setGone(removed ? { name: roomName(removed), before } : null);
  };

  const empty = areas.length === 0;
  const nothingFound = empty && fromPlans && readStatus === "done";
  return (
    <div className="plan-pages">
      <StepHeading
        focus={focus}
        className="plan-left-head plan-head-tight"
        title={empty ? (nothingFound ? "We did not find cabinets yet" : "Add your rooms") : fromPlans ? "Here is what we found" : "Your rooms"}
        lede={
          empty
            ? nothingFound
              ? `Your plans may not show the cabinets, or they were hard to read. Add the rooms you want priced and type a few sizes.${filesHere ? " Your plans still come with your request." : ""}`
              : !readerOn && filesHere
                ? "Tell us your rooms and sizes. We check every size against your plans before your final price, and your plans come with your request."
                : "Tell us what you want built. Pick a room and type a few sizes."
            : fromPlans
              ? "Please look it over. Fix any size with Edit sizes, and add anything we missed."
              : "Add every room you want priced. You can change sizes any time."
        }
      />

      <div className="space-y-4">
        <ReAddPlans missing={missing} why={fromPlans && !empty ? "This page reloaded and your plans were not kept on this device. Your rooms and sizes are saved." : undefined} />
        {!readerOn && filesHere && !missing.length && (
          <button
            type="button"
            onClick={() => {
              void reopenPages();
              setBrowse(true);
              setPage(firstPage);
            }}
            className="plan-press flex min-h-[56px] w-full items-center gap-3 rounded-2xl border border-white/15 px-4 py-3 text-left hover:border-white/35"
          >
            <FileSearch className="h-5 w-5 shrink-0 text-brass" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="block font-display text-[1rem] text-ivory">See your plan</span>
              <span className="block font-display text-sm text-stone">Your pages also open next to the sizes you type.</span>
            </span>
          </button>
        )}
        <ReadNotices />
        {readInfo && readInfo.read < readInfo.total && (
          <p role="status" className="rounded-2xl border border-white/10 bg-ink px-4 py-3 font-display text-[0.95rem] text-ivory/85">
            We read {readInfo.read} of your {readInfo.total} pages. We will look at the rest by hand.
          </p>
        )}
      </div>

      {askFirst && (
        <div ref={question} className="mt-6">
          <ProjectTypeChoice missing={missed} />
        </div>
      )}

      <div className="plan-wide mt-6 space-y-4">
        {areas.map((a) => (
          <AreaCard
            key={a.id}
            area={a}
            tag={tags[a.id]}
            pagesReady={pagesReady}
            onEdit={() => {
              setNewId(null);
              setEditArea(a.id);
            }}
            onRemove={() => remove(a.id)}
            onShowPage={setPage}
          />
        ))}
      </div>

      {!empty && (
        <button
          type="button"
          data-add-room
          onClick={() => setRoomsOpen(true)}
          className="plan-press mt-4 flex min-h-[64px] w-full items-center justify-center gap-2 rounded-3xl border border-dashed border-white/25 font-display text-[1rem] text-ivory/85 hover:border-white/50"
        >
          <Plus className="h-5 w-5 text-brass" aria-hidden="true" />
          {fromPlans ? "Add something we missed" : "Add another room"}
        </button>
      )}

      {empty && filesHere && (nothingFound || !readerOn) && <SendAsTheyAre className="mt-4" />}

      {/* Answered already: still here to change, below the rooms. */}
      {!askFirst && <ProjectTypeChoice compact className="mt-8" />}

      <ActionBar
        note={
          gone && (
            <BarNote actions={[{ label: "Undo", onClick: () => usePlanFlow.setState((s) => ({ spec: { ...s.spec, areas: gone.before } })) }]}>
              {gone.name} removed.
            </BarNote>
          )
        }
      >
        <BackButton onClick={() => goTo("plans")} />
        {empty ? (
          <button type="button" data-add-room onClick={() => setRoomsOpen(true)} className="lux-btn !min-h-[52px] flex-1 sm:ml-auto sm:flex-none sm:min-w-[260px]">
            <Plus className="h-5 w-5" aria-hidden="true" />
            Add a room
          </button>
        ) : (
          <>
            {projectType ? <PriceLine price={price} failed={failed} retry={retry} className="flex-1 px-1" /> : <span className="flex-1" />}
            <button type="button" onClick={next} className="plan-next lux-btn !min-h-[52px] shrink-0 !px-6">
              <span className="plan-short">Next</span>
              <span className="plan-long">Next: choose materials</span>
            </button>
          </>
        )}
      </ActionBar>

      <AreaSheet
        area={editing}
        open={Boolean(editing)}
        isNew={Boolean(editing && editing.id === newId)}
        onClose={() => {
          setEditArea(null);
          setNewId(null);
        }}
      />
      <AddRoomSheet open={roomsOpen} onOpenChange={setRoomsOpen} onPick={add} title={fromPlans ? "What did we miss?" : "What are we pricing?"} />
      <PageSheet
        page={page}
        onPage={setPage}
        browse={browse}
        onClose={() => {
          setPage(null);
          setBrowse(false);
        }}
        tags={tags}
      />
    </div>
  );
}

/** Reading in the background, or a read that finished while the person typed. */
function ReadNotices() {
  const status = useReading((s) => s.status);
  const background = useReading((s) => s.background);
  const fraction = useReading((s) => s.fraction);
  const pending = useReading((s) => s.pendingRead);
  const bgError = useReading((s) => s.backgroundError);
  const filesHere = usePlanFiles((s) => s.files.length > 0);

  if (background && (status === "opening" || status === "reading")) {
    const pct = Math.round(Math.max(0.02, Math.min(1, fraction)) * 100);
    return (
      <div role="status" className="flex items-center gap-3 rounded-2xl border border-white/10 bg-ink px-4 py-3">
        <Loader2 className="h-5 w-5 shrink-0 animate-spin text-brass motion-reduce:animate-none" aria-hidden="true" />
        <p className="font-display text-[0.95rem] text-ivory/85">Still reading your plans ({pct}%). Keep typing; we will tell you what we find.</p>
      </div>
    );
  }
  if (pending) {
    const names = (pending.areas || []).map((a) => a.name).filter(Boolean);
    const found = names.length;
    return (
      <div role="status" className="rounded-2xl border border-brass/40 bg-brass/[0.07] px-4 py-4 sm:px-5">
        <p className="font-display text-[1rem] text-ivory">We finished reading your plans.</p>
        <p className="mt-1 font-display text-[0.92rem] leading-relaxed text-ivory/80">
          {found
            ? `We found ${found === 1 ? "1 item" : `${found} items`}: ${names.slice(0, 6).join(", ")}${found > 6 ? " and more" : ""}. Add them to your list?`
            : "We did not find anything more to add. Your sizes are all set."}
        </p>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          {found > 0 && (
            <button type="button" onClick={acceptPendingRead} className="lux-btn !min-h-[48px] sm:min-w-[200px]">
              Add them
            </button>
          )}
          <button type="button" onClick={dismissPendingRead} className="lux-btn-ghost !min-h-[48px] sm:min-w-[160px]">
            {found ? "No thanks" : "OK"}
          </button>
        </div>
      </div>
    );
  }
  if (bgError) {
    return (
      <div role="status" className="rounded-2xl border border-white/10 bg-ink px-4 py-3">
        <p className="font-display text-[0.95rem] leading-relaxed text-ivory/85">
          We could not finish reading your plans. Your sizes are saved{filesHere ? ", and your plans still come with your request" : ""}.
        </p>
        <button type="button" onClick={dismissPendingRead} className="plan-link mt-1 font-display text-[0.9rem] text-ivory/80">
          OK
        </button>
      </div>
    );
  }
  return null;
}
