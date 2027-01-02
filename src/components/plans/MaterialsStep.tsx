// Step 3: choose materials, see them in 3D, watch the price.
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { handover, withHandover, type Handover } from "@plans/area.ts";
import type { Area, Materials } from "@plans/types.ts";
import { hasCounter, resolveMaterials } from "@plans/catalog.ts";
import { lookupFinish } from "@/lib/plans/finishLookup";
import { usePlanFlow, type FlowSpec } from "@/lib/plans/store";
import { cn } from "@/lib/utils";
import { BacksplashPicker, CounterPicker, DoorPicker, FinishPicker, HandlePicker, HandoverPicker } from "./MaterialPickers";
import { Preview3D } from "./Preview3D";
import { HAND_PRICED_TITLE, PriceLine } from "./PriceLine";
import { placed, priceChange, sameAllWays, useFar, usePrice } from "./price";
import { ActionBar, BackButton, BarNote, ChoiceGroup, Note, StepHeading } from "./ui";
import { roomName } from "./words";

/**
 * On big screens the 3D view fits between where it starts and the price bar,
 * so the bar never covers its bottom when the step opens.
 */
function useDesktopPreviewHeight(): { ref: RefObject<HTMLDivElement>; height: number | null } {
  const ref = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number | null>(null);
  useLayoutEffect(() => {
    const measure = () => {
      const el = ref.current;
      if (!el || typeof window === "undefined" || !window.matchMedia?.("(min-width: 1024px)").matches) return setHeight(null);
      const top = el.getBoundingClientRect().top;
      // The price bar is about 80 px tall; keep a little air above it.
      const room = window.innerHeight - Math.max(top, 112) - 96;
      setHeight(Math.round(Math.min(540, Math.max(320, room))));
    };
    measure();
    // Once more after the step has scrolled into place.
    const t = window.setTimeout(measure, 350);
    window.addEventListener("resize", measure);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("resize", measure);
    };
  }, []);
  return { ref, height };
}

/** Does a change to these materials show in a room of this kind? */
function touches(kind: Area["kind"], patch: Partial<Materials>): boolean {
  return Object.keys(patch).some((k) => (k === "counter" ? hasCounter(kind) : k === "splash" ? kind === "kitchen" || kind === "bar" : k === "hardware" ? kind !== "paneling" : true));
}

export function MaterialsStep({ focus }: { focus: boolean }) {
  const spec = usePlanFlow((s) => s.spec);
  const activeId = usePlanFlow((s) => s.activeAreaId);
  const setActive = usePlanFlow((s) => s.setActiveArea);
  const setMaterials = usePlanFlow((s) => s.setMaterials);
  const setAreaMaterials = usePlanFlow((s) => s.setAreaMaterials);
  const setHandover = usePlanFlow((s) => s.setHandover);
  const goTo = usePlanFlow((s) => s.goTo);
  const { price, table, failed, retry } = usePrice(spec);
  const far = useFar();
  const scopeId = useId();
  const { ref: previewBox, height: deskH } = useDesktopPreviewHeight();

  const areas = spec.areas;
  const active = areas.find((a) => a.id === activeId) || areas[0];
  useEffect(() => {
    if (active && active.id !== activeId) setActive(active.id);
  }, [active, activeId, setActive]);

  const own = Boolean(active?.materials);
  const shown: Materials = useMemo(() => (active ? resolveMaterials(spec, active) : spec.materials), [spec, active]);
  // What the pickers edit: this room's own set, or the shared one.
  const editing: Materials = own && active ? { ...spec.materials, ...active.materials } as Materials : spec.materials;
  // "Every room" changed rooms out of sight: said above the buttons until the next thing is done.
  const [changed, setChanged] = useState<{ words: string; before: Partial<Materials>; patch: Partial<Materials>; roomId: string } | null>(null);
  const [listOpen, setListOpen] = useState(false);
  const set = (patch: Partial<Materials>) => {
    setChanged(null);
    if (own && active) return setAreaMaterials(active.id, patch);
    // "Every room": other rooms change too, with a way back.
    const others = active ? areas.filter((a) => a.id !== active.id && !a.materials && touches(a.kind, patch)) : [];
    const before: Partial<Materials> = {};
    for (const k of Object.keys(patch) as Array<keyof Materials>) (before as Record<string, unknown>)[k] = spec.materials[k];
    setMaterials(patch);
    if (!active || !others.length || Object.keys(patch).every((k) => (before as Record<string, unknown>)[k] === (patch as Record<string, unknown>)[k])) return;
    setChanged({
      words: others.length === 1 ? `The ${roomName(others[0]).toLowerCase()} changed too.` : `${others.length} other rooms changed too.`,
      before,
      patch,
      roomId: active.id,
    });
  };
  const changedNote = (bare?: boolean) =>
    changed && (
      <BarNote
        bare={bare}
        actions={[
          {
            label: "Just this room",
            onClick: () => {
              setMaterials(changed.before);
              setAreaMaterials(changed.roomId, changed.patch);
              setChanged(null);
            },
          },
          {
            label: "Undo",
            onClick: () => {
              setMaterials(changed.before);
              setChanged(null);
            },
          },
        ]}
      >
        {bare ? "Other rooms changed too." : changed.words}
      </BarNote>
    );
  /** Beside "Done" in a full list: the same note and the price, while the list covers the bar. */
  const listFooter = (
    <>
      <div role="status" className="w-full empty:hidden">
        {listOpen && changedNote(true)}
      </div>
      <PriceLine price={price} failed={failed} retry={retry} className="plan-live-price min-w-0 flex-1" />
    </>
  );

  // What another choice would do to the price. Finishes of one kind all cost the same, so each kind is worked out once.
  const changeFor = useMemo(() => {
    const done = new Map<string, string | undefined>();
    return (patch: Partial<Materials>): string | undefined => {
      const f = patch.finish ? lookupFinish(patch.finish) : undefined;
      const key = f ? `finish:${f.tier}` : JSON.stringify(patch);
      if (!done.has(key)) {
        const then =
          own && active
            ? { ...spec, areas: spec.areas.map((a) => (a.id === active.id ? { ...a, materials: { ...a.materials, ...patch } } : a)) }
            : { ...spec, materials: { ...spec.materials, ...patch } };
        done.set(key, priceChange(placed(spec, far), placed(then, far), table));
      }
      return done.get(key);
    };
  }, [spec, table, far, own, active]);

  // The same for how they get it, which is one choice for the whole job.
  const getsFor = useMemo(
    () => Object.fromEntries((["install", "deliver", "pickup"] as const).map((how) => [how, how === handover(spec) ? undefined : priceChange(placed(spec, far), placed(withHandover(spec, how), far), table)])) as Record<Handover, string | undefined>,
    [spec, table, far],
  );

  const same = useMemo(() => sameAllWays(spec, far, table), [spec, far, table]);

  const counterRooms = own && active ? (hasCounter(active.kind) ? [active] : []) : areas.filter((a) => hasCounter(a.kind) && !a.materials);
  const handleRooms = own && active ? (active.kind === "paneling" ? [] : [active]) : areas.filter((a) => a.kind !== "paneling" && !a.materials);
  const counterNote =
    !own && counterRooms.length && counterRooms.length < areas.filter((a) => !a.materials).length
      ? `For the ${counterRooms.map((a) => a.name.toLowerCase()).join(", ")}.`
      : undefined;

  if (!active) return null;
  return (
    <div className="plan-pages">
      <StepHeading
        focus={focus}
        className="plan-head-tight !mb-5 lg:!mb-6"
        title="Choose your materials"
        lede={areas.length > 1 ? "One set for every room. You can change a single room too." : `Pick a door${counterRooms.length ? ", a finish, a countertop and handles" : handleRooms.length ? ", a finish and handles" : " style and a finish"}. The 3D view follows.`}
      />

      <div className="plan-pages lg:grid lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:gap-10">
        {/* The 3D stays in view while choosing (top of the screen on phones). */}
        <div className="plan-left plan-stick sticky top-[calc(4rem+env(safe-area-inset-top,0px))] md:top-[calc(5rem+env(safe-area-inset-top,0px))] z-20 -mx-4 bg-ink px-4 pb-3 pt-2 sm:-mx-6 sm:px-6 lg:top-28 lg:mx-0 lg:self-start lg:bg-transparent lg:p-0">
          {areas.length > 1 && (
            <div role="tablist" aria-label="Rooms" className="-mx-1 mb-2 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none]">
              {areas.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  role="tab"
                  aria-selected={a.id === active.id}
                  onClick={() => {
                    setChanged(null);
                    setActive(a.id);
                  }}
                  className={cn(
                    "plan-press min-h-[44px] shrink-0 rounded-full border px-4 font-display text-[0.9rem]",
                    a.id === active.id ? "border-ivory bg-ivory text-ink" : "border-white/20 text-ivory/80 hover:border-white/40",
                  )}
                >
                  {roomName(a)}
                  {a.materials && <span className="sr-only"> (own choices)</span>}
                  {a.materials && <span aria-hidden="true" className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full bg-brass align-middle" />}
                </button>
              ))}
            </div>
          )}
          <div ref={previewBox} className="plan-stick-fill h-[min(30svh,250px)] sm:h-[380px] lg:h-[min(52svh,500px)]" style={deskH ? { height: deskH } : undefined}>
            <Preview3D area={active} materials={shown} className="h-full" />
          </div>
        </div>

        <div className="mt-6 space-y-10 lg:mt-0">
          {price?.handPriced && (
            <Note>
              <p className="font-medium">{HAND_PRICED_TITLE}</p>
              <p className="mt-0.5 text-ivory/80">{price.handPriced.reason}</p>
              {(spec as FlowSpec).projectType !== "business" && (
                <button type="button" onClick={() => goTo("check")} className="lux-btn-ghost mt-3 w-full sm:w-auto">
                  Change sizes
                </button>
              )}
            </Note>
          )}
          {areas.length > 1 && (
            <div>
              <p id={scopeId} className="mb-2 font-display text-[0.95rem] text-ivory">
                These choices are for
              </p>
              <ChoiceGroup
                labelledBy={scopeId}
                value={own ? "one" : "all"}
                onChange={(v) => {
                  setChanged(null);
                  setAreaMaterials(active.id, v === "one" ? {} : null);
                }}
                className="plan-tight grid-cols-2"
                options={[
                  { value: "all", title: "Every room" },
                  { value: "one", title: "This room only", hint: roomName(active) },
                ]}
              />
            </div>
          )}

          <DoorPicker value={editing.door} onChange={(door) => set({ door })} change={(door) => changeFor({ door })} />
          <FinishPicker value={editing.finish} onChange={(finish) => set({ finish })} change={(finish) => changeFor({ finish })} listFooter={listFooter} onList={setListOpen} />
          {counterRooms.length > 0 && <CounterPicker value={editing.counter} onChange={(counter) => set({ counter })} note={counterNote} change={(counter) => changeFor({ counter })} listFooter={listFooter} onList={setListOpen} />}
          {counterRooms.some((a) => a.kind === "kitchen") && editing.counter !== "none" && editing.counter !== "own" && (
            <BacksplashPicker value={editing.splash === "full" ? "full" : "low"} onChange={(splash) => set({ splash })} change={(splash) => changeFor({ splash })} />
          )}
          {handleRooms.length > 0 && <HandlePicker value={editing.hardware} onChange={(hardware) => set({ hardware })} change={(hardware) => changeFor({ hardware })} />}
          <HandoverPicker note={same ? "This is our smallest job. It costs the same all three ways." : own && areas.length > 1 ? "For the whole job, not one room." : undefined} value={handover(spec)} onChange={setHandover} change={(how) => getsFor[how]} />
        </div>
      </div>

      <ActionBar wide note={!listOpen && changedNote()}>
        <BackButton onClick={() => goTo("check")} to="to your rooms" />
        <PriceLine price={price} failed={failed} retry={retry} className="flex-1 px-1" />
        <button type="button" onClick={() => goTo("design")} className="plan-next lux-btn !min-h-[52px] shrink-0 !px-6">
          <span className="plan-short">Next</span>
          <span className="plan-long">Next: see your design</span>
        </button>
      </ActionBar>
    </div>
  );
}

export default MaterialsStep;
