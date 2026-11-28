// Price my plans: the customer flow's state.
//
// What the person decided (rooms, sizes, materials, step, contact draft) is
// kept in localStorage so a reload or a phone call in the middle never loses
// it. The plan files themselves are kept in IndexedDB (see fileStore.ts) and
// restored after a reload; page images live in memory only. Storage access is
// wrapped: a private window or blocked storage simply means nothing is
// remembered, and the flow says so ("Please add your plans again").
//
// Shared computers: everything kept here (contact details too) is forgotten
// 7 days after the last change, checked every time the flow loads.
import { create } from "zustand";
import { createJSONStorage, persist, type StateStorage } from "zustand/middleware";
import type { Area, AreaKind, Materials, PlanRead, ProjectSpec } from "@plans/types.ts";
import { AREA_WORDS, DEFAULT_MATERIALS, hasCounter } from "@plans/catalog.ts";
import { defaultKitchen } from "@plans/layout.ts";
import { clearFiles as clearStoredFiles, saveFiles } from "./fileStore";
import type { PlanPageImage } from "./pdf";

export type { PlanPageImage };

export type FlowStep = "plans" | "check" | "materials" | "design" | "send" | "sent";
export const FLOW_STEPS: FlowStep[] = ["plans", "check", "materials", "design", "send"];

export type Role = "homeowner" | "designer" | "contractor";
export type Timing = "asap" | "1-3" | "3-6" | "pricing";
/** Who the cabinets are for: a home, or a business (restaurant, office, shop, building). */
export type ProjectType = "home" | "business";

/** The spec with the fields this flow sets (kept optional so older specs still load). */
export type FlowSpec = ProjectSpec & { projectType?: ProjectType };
/** How many of a room (kitchens, vanities, closets), default 1. */
export type CountedArea = Area & { count?: number };

/** Everything saved on the device is forgotten this long after the last change. */
export const KEEP_SAVED_MS = 7 * 24 * 60 * 60 * 1000;

/** Why reading stopped, kept across a reload so the screen says the same thing. */
export interface ReadErrorNote {
  busy: boolean;
  words: string;
}

/** Where reading the plans got to. "stopped": the page reloaded while reading. */
export type ReadStatus = "none" | "reading" | "done" | "failed" | "stopped";

/** A plan the person added (to notice when it is gone after a reload). */
export interface PlanFileNote {
  name: string;
  size: number;
}

export interface ContactDraft {
  name: string;
  email: string;
  phone: string;
  address: string;
  role: Role;
  timing: Timing | "";
  notes: string;
}

export interface SentInfo {
  id: string;
  /** The customer's private design page (memory only, never saved on the device). */
  viewUrl?: string;
  /** The customer's own key to that page (memory only; also used to ask for photo renderings). */
  viewToken?: string;
  /** Photo renderings were asked for already (ask once). */
  rendersAsked?: boolean;
  /** Where the copy went (memory only). */
  email?: string;
  firstName: string;
  at: number;
  areas: Array<{ id: string; name: string }>;
  /** Sent without rooms, to be priced by hand from the plans. */
  handOnly?: boolean;
  /** No copy went to the customer's email (memory only). */
  receiptLimited?: boolean;
  /** Why no copy went: "daily-cap" means a very busy day, we write to them ourselves (memory only). */
  receiptReason?: "recipient-limit" | "daily-cap";
  /** Plan files too big to attach (memory only). */
  skippedFiles?: string[];
}

export interface FlowState {
  step: FlowStep;
  /** The furthest step reached (index in FLOW_STEPS), so the step bar can go forward again. */
  reached: number;
  /** When the person started (for the spam guard's wait), ms since epoch. */
  startedAt: number | null;
  /** How the rooms got here. */
  source: "upload" | "typed" | null;
  spec: ProjectSpec;
  /** The room shown in the 3D preview on the materials step. */
  activeAreaId: string | null;
  contact: ContactDraft;
  /** Project notes from the plan reader. */
  readNotes: string[];
  readModel: string;
  /** The plans the person added (names and sizes only). */
  planFiles: PlanFileNote[];
  readStatus: ReadStatus;
  /** Why reading stopped (busy or failed), so a reload shows the same words. */
  readError: ReadErrorNote | null;
  /** Pages in the plans and pages we actually read (a partial read says so). */
  readInfo: { total: number; read: number } | null;
  sent: SentInfo | null;

  goTo: (step: FlowStep) => void;
  setSource: (source: FlowState["source"]) => void;
  addArea: (kind: AreaKind) => Area;
  updateArea: (id: string, area: Area) => void;
  removeArea: (id: string) => void;
  /** Use a finished plan read: its rooms replace the rooms (or are added after typed ones with append). */
  loadRead: (read: PlanRead, opts?: { append?: boolean; totalPages?: number }) => void;
  setMaterials: (patch: Partial<Materials>) => void;
  /** Own choices for one room (copies the shared set first), or null to follow the shared set again. */
  setAreaMaterials: (id: string, patch: Partial<Materials> | null) => void;
  setActiveArea: (id: string | null) => void;
  setContact: (patch: Partial<ContactDraft>) => void;
  setPlanFiles: (files: PlanFileNote[]) => void;
  setReadStatus: (status: ReadStatus) => void;
  setReadError: (e: ReadErrorNote | null) => void;
  /** Home or business (business jobs are priced by hand). */
  setProjectType: (t: ProjectType) => void;
  /** Installation by us (true) or delivery only (false). */
  setInstall: (install: boolean) => void;
  /** "Not you?": forget the name, email, phone, address and notes on this device. */
  clearContact: () => void;
  /** Where the rooms came from, sent with the design (the owner and the pricing use it). */
  setPlanSource: (read: NonNullable<ProjectSpec["source"]>["read"], extra?: { pages?: number }) => void;
  /** "Send my plans as they are": no rooms needed, priced by hand. */
  sendPlansAsTheyAre: () => void;
  setSent: (sent: SentInfo) => void;
  markRendersAsked: () => void;
  /** Start over: everything back to the first screen (only the name and role stay). */
  reset: () => void;
}

export const EMPTY_CONTACT: ContactDraft = { name: "", email: "", phone: "", address: "", role: "homeowner", timing: "", notes: "" };

function emptySpec(): ProjectSpec {
  return { version: 1, areas: [], materials: { ...DEFAULT_MATERIALS } };
}

let idSeq = 0;
export function newAreaId(): string {
  idSeq += 1;
  const rnd = Math.random().toString(36).slice(2, 7);
  return `a${Date.now().toString(36).slice(-4)}${rnd}${idSeq}`;
}

/** A new room with sensible sizes, so the 3D and the price show something right away. */
export function makeArea(kind: AreaKind, existing: Area[] = []): Area {
  const base = AREA_WORDS[kind].one;
  const same = existing.filter((a) => a.kind === kind).length;
  const name = same ? `${base} ${same + 1}` : base;
  const area: Area = { id: newAreaId(), kind, name };
  switch (kind) {
    case "kitchen":
      area.kitchen = defaultKitchen();
      break;
    case "vanity":
      area.vanity = { width: 36, depth: 21, sinks: 1, mount: "floating" };
      break;
    case "closet":
      area.closet = { type: "reach-in", walls: [72], height: 84, doors: true };
      break;
    case "paneling":
      area.paneling = { length: 120, height: 96, style: "flat" };
      break;
    case "builtin":
      area.builtin = { type: "bookcase", length: 96, height: 90, depth: 14 };
      break;
    case "bar":
      area.bar = { length: 96, backBar: false, seats: true };
      break;
  }
  return area;
}

/** Fill in anything the plan reader left out, so every area can be laid out and priced. */
export function completeArea(a: Area): Area {
  const fresh = makeArea(a.kind);
  const out: Area = { ...a, id: a.id || fresh.id, name: a.name || fresh.name };
  if (a.kind === "kitchen") out.kitchen = { ...fresh.kitchen!, ...(a.kitchen || {}), appliances: { ...fresh.kitchen!.appliances, ...(a.kitchen?.appliances || {}) } };
  if (a.kind === "vanity") out.vanity = { ...fresh.vanity!, ...(a.vanity || {}) };
  if (a.kind === "closet") out.closet = { ...fresh.closet!, ...(a.closet || {}) };
  if (a.kind === "paneling") out.paneling = { ...fresh.paneling!, ...(a.paneling || {}) };
  if (a.kind === "builtin") out.builtin = { ...fresh.builtin!, ...(a.builtin || {}) };
  if (a.kind === "bar") out.bar = { ...fresh.bar!, ...(a.bar || {}) };
  if (out.kitchen && (!out.kitchen.walls || !out.kitchen.walls.length)) out.kitchen.walls = fresh.kitchen!.walls;
  if (out.closet && (!out.closet.walls || !out.closet.walls.length)) out.closet.walls = fresh.closet!.walls;
  return out;
}

/** Sent without rooms, priced by hand from the plans ("Send my plans as they are"). */
export function isHandOnly(s: Pick<FlowState, "spec">): boolean {
  return s.spec.areas.length === 0 && s.spec.source?.read === "failed";
}

/** Can the person move on to this step with what they have? */
export function canReach(step: FlowStep, s: Pick<FlowState, "spec" | "sent"> & Partial<Pick<FlowState, "planFiles">>): boolean {
  if (step === "plans") return true;
  if (step === "sent") return Boolean(s.sent);
  if (step === "check") return true;
  if (step === "send" && isHandOnly(s) && (s.planFiles?.length ?? 0) > 0) return true;
  return s.spec.areas.length > 0;
}

/** Steps the step bar may jump to: reached before and reachable now. */
export function canJump(step: FlowStep, s: Pick<FlowState, "spec" | "sent" | "reached" | "step"> & Partial<Pick<FlowState, "planFiles">>): boolean {
  const i = FLOW_STEPS.indexOf(step);
  if (i < 0 || step === s.step) return false;
  return i <= Math.max(s.reached, FLOW_STEPS.indexOf(s.step)) && canReach(step, s);
}

/** localStorage that never throws (private windows, blocked storage, SSR). */
const memory = new Map<string, string>();
export const safeStorage: StateStorage = {
  getItem: (k) => {
    try {
      if (typeof window !== "undefined" && window.localStorage) return window.localStorage.getItem(k);
    } catch {
      /* fall through */
    }
    return memory.get(k) ?? null;
  },
  setItem: (k, v) => {
    memory.set(k, v);
    try {
      if (typeof window !== "undefined" && window.localStorage) window.localStorage.setItem(k, v);
    } catch {
      /* storage full or blocked: memory copy is enough */
    }
  },
  removeItem: (k) => {
    memory.delete(k);
    try {
      if (typeof window !== "undefined" && window.localStorage) window.localStorage.removeItem(k);
    } catch {
      /* ignore */
    }
  },
};

export const STORAGE_KEY = "gc-price-my-plans";

type PlanReadExtras = PlanRead & { partial?: boolean; skippedPages?: number[]; failedPages?: number[] };

/** Pages read out of the pages sent, when the reader says it read only part of them. */
export function readCoverage(read: PlanRead, totalPages: number): { total: number; read: number } | null {
  const r = read as PlanReadExtras;
  const missed = new Set<number>([...(Array.isArray(r.skippedPages) ? r.skippedPages : []), ...(Array.isArray(r.failedPages) ? r.failedPages : [])]);
  const total = Math.max(totalPages || 0, read.pages?.length || 0);
  if (!r.partial && !missed.size) return null;
  if (!total) return null;
  return { total, read: Math.max(0, Math.min(total, total - missed.size)) };
}

const fresh = () => ({
  step: "plans" as FlowStep,
  reached: 0,
  source: null,
  spec: emptySpec(),
  activeAreaId: null,
  readNotes: [] as string[],
  readModel: "",
  planFiles: [] as PlanFileNote[],
  readStatus: "none" as ReadStatus,
  readError: null as ReadErrorNote | null,
  readInfo: null,
  sent: null,
});

export const usePlanFlow = create<FlowState>()(
  persist(
    (set, get) => ({
      ...fresh(),
      startedAt: null,
      contact: { ...EMPTY_CONTACT },

      goTo: (step) => {
        if (!canReach(step, get())) return;
        const i = FLOW_STEPS.indexOf(step);
        set((s) => ({ step, reached: Math.max(s.reached, i), startedAt: s.startedAt ?? Date.now() }));
      },
      setSource: (source) => set((s) => ({ source, startedAt: s.startedAt ?? Date.now() })),
      addArea: (kind) => {
        const area = makeArea(kind, get().spec.areas);
        set((s) => ({ spec: { ...s.spec, areas: [...s.spec.areas, area] }, activeAreaId: s.activeAreaId ?? area.id, startedAt: s.startedAt ?? Date.now() }));
        return area;
      },
      updateArea: (id, area) =>
        set((s) => ({ spec: { ...s.spec, areas: s.spec.areas.map((a) => (a.id === id ? { ...area, id } : a)) } })),
      removeArea: (id) =>
        set((s) => {
          const areas = s.spec.areas.filter((a) => a.id !== id);
          return { spec: { ...s.spec, areas }, activeAreaId: s.activeAreaId === id ? (areas[0]?.id ?? null) : s.activeAreaId };
        }),
      loadRead: (read, opts = {}) => {
        const found = (read.areas || []).map(completeArea);
        const totalPages = opts.totalPages ?? read.pages?.length ?? 0;
        const coverage = readCoverage(read, totalPages);
        set((s) => {
          let areas = found;
          if (opts.append) {
            const names = new Set(s.spec.areas.map((a) => a.name.toLowerCase()));
            areas = [...s.spec.areas, ...found.map((a) => (names.has(a.name.toLowerCase()) ? { ...a, name: `${a.name} (from your plans)` } : a))];
          }
          // The plans say home or business: the question starts answered (an answer the person gave wins).
          const fromRead = (read as PlanRead & { projectType?: unknown }).projectType;
          const projectType: ProjectType | undefined =
            (s.spec as FlowSpec).projectType ?? (fromRead === "home" || fromRead === "business" ? fromRead : undefined);
          return {
            spec: {
              ...s.spec,
              ...(projectType ? { projectType } : {}),
              areas,
              source: read.source
                ? { ...read.source, files: read.source.files ?? (s.planFiles.length || undefined), read: read.source.read === "failed" ? "partial" : read.source.read }
                : { pages: totalPages || undefined, files: s.planFiles.length || undefined, read: coverage ? "partial" : "ai" },
            },
            activeAreaId: opts.append ? (s.activeAreaId ?? areas[0]?.id ?? null) : (areas[0]?.id ?? null),
            readNotes: read.notes || [],
            readModel: read.model || "",
            readStatus: "done",
            readInfo: coverage,
            source: opts.append ? s.source : "upload",
          };
        });
      },
      setMaterials: (patch) => set((s) => ({ spec: { ...s.spec, materials: { ...s.spec.materials, ...patch } } })),
      setAreaMaterials: (id, patch) =>
        set((s) => ({
          spec: {
            ...s.spec,
            areas: s.spec.areas.map((a) => {
              if (a.id !== id) return a;
              if (patch === null) {
                const { materials: _drop, ...rest } = a;
                return rest;
              }
              // A room without a countertop never copies one from the shared set.
              const shared: Partial<Materials> = { ...s.spec.materials };
              if (!hasCounter(a.kind)) delete shared.counter;
              return { ...a, materials: { ...shared, ...(a.materials || {}), ...patch } };
            }),
          },
        })),
      setActiveArea: (activeAreaId) => set({ activeAreaId }),
      setContact: (patch) => set((s) => ({ contact: { ...s.contact, ...patch } })),
      setPlanFiles: (planFiles) => set((s) => ({ planFiles, startedAt: s.startedAt ?? (planFiles.length ? Date.now() : null) })),
      setReadStatus: (readStatus) => set({ readStatus }),
      setReadError: (readError) => set({ readError }),
      setProjectType: (projectType) => set((s) => ({ spec: { ...s.spec, projectType } as FlowSpec })),
      setInstall: (install) => set((s) => ({ spec: { ...s.spec, install } })),
      clearContact: () => set((s) => ({ contact: { ...EMPTY_CONTACT, role: s.contact.role } })),
      setPlanSource: (read, extra = {}) =>
        set((s) => ({
          spec: {
            ...s.spec,
            source: { ...(s.spec.source || {}), ...(extra.pages ? { pages: extra.pages } : {}), files: s.planFiles.length || undefined, read },
          },
        })),
      sendPlansAsTheyAre: () => {
        const pages = planPageTotal();
        // The read status stays as it is: Back shows the screen the person came from.
        set((s) => ({
          spec: {
            ...s.spec,
            source: { ...(s.spec.source || {}), pages: pages || s.spec.source?.pages, files: s.planFiles.length || undefined, read: "failed" },
          },
          readStatus: s.readStatus === "reading" ? "failed" : s.readStatus,
        }));
        get().goTo("send");
      },
      setSent: (sent) => {
        // Sent: the plans are with us now, so they are not kept on this device.
        void clearStoredFiles();
        set((s) => ({
          sent,
          step: "sent",
          // Keep the name for next time; forget how to reach them and the notes.
          contact: { ...EMPTY_CONTACT, name: s.contact.name, role: s.contact.role },
          planFiles: [],
        }));
      },
      markRendersAsked: () => set((s) => (s.sent ? { sent: { ...s.sent, rendersAsked: true } } : {})),
      reset: () => {
        void clearStoredFiles();
        // Like after a send: the name stays for next time, how to reach them does not.
        set((s) => ({ ...fresh(), contact: { ...EMPTY_CONTACT, name: s.contact.name, role: s.contact.role } }));
      },
    }),
    {
      name: STORAGE_KEY,
      version: 1,
      storage: createJSONStorage(() => safeStorage),
      // The server render and the first browser render both show step 1; the
      // page calls rehydrate() after mount so hydration always matches.
      skipHydration: true,
      partialize: (s) => ({
        step: s.step,
        reached: s.reached,
        startedAt: s.startedAt,
        source: s.source,
        spec: s.spec,
        activeAreaId: s.activeAreaId,
        contact: s.contact,
        readNotes: s.readNotes,
        readModel: s.readModel,
        planFiles: s.planFiles,
        readStatus: s.readStatus,
        readError: s.readError,
        readInfo: s.readInfo,
        // The private link, its key and the email address never stay on the device.
        sent: s.sent ? { id: s.sent.id, firstName: s.sent.firstName, at: s.sent.at, areas: s.sent.areas, rendersAsked: s.sent.rendersAsked, handOnly: s.sent.handOnly } : null,
        // The time of the last change: after KEEP_SAVED_MS everything is forgotten.
        savedAt: Date.now(),
      }),
      merge: (persisted, current) => {
        const p = (persisted || {}) as Partial<FlowState> & { savedAt?: unknown };
        // Nothing saved, or saved too long ago (a shared computer): start fresh, with nothing kept.
        if (isExpired(p)) {
          safeStorage.removeItem(STORAGE_KEY);
          void clearStoredFiles();
          return { ...current, ...fresh(), startedAt: null, contact: { ...EMPTY_CONTACT } } as FlowState;
        }
        const spec = p.spec && Array.isArray(p.spec.areas) ? { ...emptySpec(), ...p.spec, materials: { ...DEFAULT_MATERIALS, ...(p.spec.materials || {}) } } : current.spec;
        const merged = {
          ...current,
          ...p,
          spec,
          contact: { ...EMPTY_CONTACT, ...(p.contact || {}) },
          planFiles: Array.isArray(p.planFiles) ? p.planFiles : [],
          reached: typeof p.reached === "number" ? p.reached : 0,
          readError: p.readError && typeof p.readError === "object" && typeof p.readError.words === "string" ? { busy: Boolean(p.readError.busy), words: p.readError.words } : null,
        } as FlowState;
        delete (merged as Partial<FlowState> & { savedAt?: unknown }).savedAt;
        // The page reloaded in the middle of reading: say so, never "nothing found".
        if (merged.readStatus === "reading") merged.readStatus = "stopped";
        // Nothing in memory survived a reload, so the sent design keeps only what is safe.
        if (merged.sent && current.sent && current.sent.id === merged.sent.id) merged.sent = { ...current.sent, ...merged.sent };
        // A step that needs rooms falls back when there are none.
        if (!canReach(merged.step, merged)) merged.step = merged.spec.areas.length || merged.planFiles.length ? "check" : "plans";
        if (!canReach(merged.step, merged)) merged.step = "plans";
        // A design sent more than a day ago: start fresh next visit (the name stays).
        if (merged.sent && Date.now() - merged.sent.at > 24 * 60 * 60 * 1000) {
          return { ...merged, ...fresh() } as FlowState;
        }
        return merged;
      },
    },
  ),
);

/** Saved state with no time, or older than KEEP_SAVED_MS, is not used (and is wiped). */
export function isExpired(p: ({ savedAt?: unknown } & Record<string, unknown>) | null | undefined, now = Date.now()): boolean {
  if (!p || typeof p !== "object") return false;
  const keys = Object.keys(p).filter((k) => k !== "savedAt");
  if (!keys.length) return false;
  const at = typeof p.savedAt === "number" && Number.isFinite(p.savedAt) ? p.savedAt : 0;
  return !at || now - at > KEEP_SAVED_MS || at - now > 60 * 60 * 1000;
}

// ------------------------------------------------------------ plan files (memory, kept in IndexedDB)

export interface PlanFilesState {
  files: File[];
  /** Pages of every file, in order, after loading. */
  pages: PlanPageImage[];
  /** Page count per file name, filled as each file is opened. */
  pageCounts: Record<string, number | "error" | undefined>;
  /** The kept files were looked for after a reload (true right away when nothing was kept). */
  restored: boolean;
  /** keep=false: do not save to the device (used when restoring). */
  setFiles: (files: File[], keep?: boolean) => void;
  setPages: (pages: PlanPageImage[]) => void;
  setPageCount: (name: string, n: number | "error") => void;
  setRestored: (restored: boolean) => void;
  clear: () => void;
}

export const usePlanFiles = create<PlanFilesState>()((set) => ({
  files: [],
  pages: [],
  pageCounts: {},
  restored: false,
  setFiles: (files, keep = true) => {
    set({ files });
    if (!keep) return;
    usePlanFlow.getState().setPlanFiles(files.map((f) => ({ name: f.name, size: f.size })));
    void saveFiles(files);
  },
  setPages: (pages) => set({ pages }),
  setPageCount: (name, n) => {
    set((s) => ({ pageCounts: { ...s.pageCounts, [name]: n } }));
    syncSourcePages();
  },
  setRestored: (restored) => set({ restored }),
  clear: () => {
    set({ files: [], pages: [], pageCounts: {} });
    void clearStoredFiles();
  },
}));

/** Pages in the files added (a PDF counts its pages once opened, a photo is one page). */
export function planPageTotal(): number {
  const { files, pageCounts } = usePlanFiles.getState();
  return files.reduce((n, f) => {
    const c = pageCounts[f.name];
    return n + (typeof c === "number" ? c : 1);
  }, 0);
}

/**
 * Typed rooms or plans sent as they are: the page count sent with the design follows
 * the files (a count that arrives late still reaches the big-set rule).
 */
export function syncSourcePages(): void {
  const flow = usePlanFlow.getState();
  const src = flow.spec.source;
  if (!src || (src.read !== "typed" && src.read !== "failed")) return;
  if (!usePlanFiles.getState().files.length) return;
  const pages = planPageTotal();
  if (pages && pages !== src.pages) usePlanFlow.setState((s) => ({ spec: { ...s.spec, source: { ...(s.spec.source || {}), pages } } }));
}

/** Plans the person added that are not here any more (after a reload with nothing kept). */
export function missingPlanFiles(notes: PlanFileNote[], files: File[]): PlanFileNote[] {
  return notes.filter((n) => !files.some((f) => f.name === n.name && f.size === n.size));
}
