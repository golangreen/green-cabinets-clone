// Step 3: choose materials, see them in 3D, watch the price.
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { ArrowLeft } from "lucide-react";
import { toast } from "sonner";
import type { Area, Materials } from "@plans/types.ts";
import { hasCounter, resolveMaterials } from "@plans/catalog.ts";
import { usePlanFlow } from "@/lib/plans/store";
import { cn } from "@/lib/utils";
import { CounterPicker, DoorPicker, FinishPicker, HandlePicker, InstallPicker } from "./MaterialPickers";
import { Preview3D } from "./Preview3D";
import { PriceLine } from "./PriceLine";
import { usePrice } from "./price";
import { ActionBar, ChoiceGroup, StepHeading, TOAST_BUTTONS } from "./ui";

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
  return Object.keys(patch).some((k) => (k === "counter" ? hasCounter(kind) : k === "hardware" ? kind !== "paneling" : true));
}

export function MaterialsStep({ focus }: { focus: boolean }) {
  const spec = usePlanFlow((s) => s.spec);
  const activeId = usePlanFlow((s) => s.activeAreaId);
  const setActive = usePlanFlow((s) => s.setActiveArea);
  const setMaterials = usePlanFlow((s) => s.setMaterials);
  const setAreaMaterials = usePlanFlow((s) => s.setAreaMaterials);
  const setInstall = usePlanFlow((s) => s.setInstall);
  const goTo = usePlanFlow((s) => s.goTo);
  const { price, failed, retry } = usePrice(spec);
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
  const set = (patch: Partial<Materials>) => {
    if (own && active) return setAreaMaterials(active.id, patch);
    // "Every room": other rooms change out of sight, so say so, with a way back.
    const others = active ? areas.filter((a) => a.id !== active.id && !a.materials && touches(a.kind, patch)) : [];
    const before: Partial<Materials> = {};
    for (const k of Object.keys(patch) as Array<keyof Materials>) (before as Record<string, unknown>)[k] = spec.materials[k];
    setMaterials(patch);
    if (!active || !others.length || Object.keys(patch).every((k) => (before as Record<string, unknown>)[k] === (patch as Record<string, unknown>)[k])) return;
    const roomId = active.id;
    toast("Changed for every room", {
      id: "pmp-every-room",
      position: "top-center",
      description: others.length === 1 ? `The ${others[0].name.toLowerCase()} changed too.` : `${others.length} other rooms changed too.`,
      classNames: TOAST_BUTTONS,
      duration: 7000,
      action: { label: "Undo", onClick: () => usePlanFlow.getState().setMaterials(before) },
      cancel: {
        label: "Just this room",
        onClick: () => {
          const st = usePlanFlow.getState();
          st.setMaterials(before);
          st.setAreaMaterials(roomId, patch);
        },
      },
    });
  };

  const counterRooms = own && active ? (hasCounter(active.kind) ? [active] : []) : areas.filter((a) => hasCounter(a.kind) && !a.materials);
  const handleRooms = own && active ? (active.kind === "paneling" ? [] : [active]) : areas.filter((a) => a.kind !== "paneling" && !a.materials);
  const counterNote =
    !own && counterRooms.length && counterRooms.length < areas.filter((a) => !a.materials).length
      ? `For the ${counterRooms.map((a) => a.name.toLowerCase()).join(", ")}.`
      : undefined;

  if (!active) return null;
  return (
    <div>
      <StepHeading
        focus={focus}
        className="lg:!mb-6"
        title="Choose your materials"
        lede={areas.length > 1 ? "One set for every room. You can change a single room too." : "Pick a door, a finish, a countertop and handles. The 3D view follows."}
      />

      <div className="lg:grid lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:gap-10">
        {/* The 3D stays in view while choosing (top of the screen on phones). */}
        <div className="sticky top-[calc(4rem+env(safe-area-inset-top,0px))] z-20 -mx-4 bg-ink px-4 pb-3 pt-2 sm:-mx-6 sm:px-6 lg:top-28 lg:mx-0 lg:self-start lg:bg-transparent lg:p-0">
          {areas.length > 1 && (
            <div role="tablist" aria-label="Rooms" className="-mx-1 mb-2 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none]">
              {areas.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  role="tab"
                  aria-selected={a.id === active.id}
                  onClick={() => setActive(a.id)}
                  className={cn(
                    "plan-press min-h-[44px] shrink-0 rounded-full border px-4 font-display text-[0.9rem]",
                    a.id === active.id ? "border-ivory bg-ivory text-ink" : "border-white/20 text-ivory/80 hover:border-white/40",
                  )}
                >
                  {a.name}
                  {a.materials && <span className="sr-only"> (own choices)</span>}
                  {a.materials && <span aria-hidden="true" className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full bg-brass align-middle" />}
                </button>
              ))}
            </div>
          )}
          <div ref={previewBox} className="h-[min(30svh,250px)] sm:h-[380px] lg:h-[min(52vh,500px)]" style={deskH ? { height: deskH } : undefined}>
            <Preview3D area={active} materials={shown} className="h-full" />
          </div>
        </div>

        <div className="mt-6 space-y-10 lg:mt-0">
          {areas.length > 1 && (
            <div>
              <p id={scopeId} className="mb-2 font-display text-[0.95rem] text-ivory">
                These choices are for
              </p>
              <ChoiceGroup
                labelledBy={scopeId}
                value={own ? "one" : "all"}
                onChange={(v) => setAreaMaterials(active.id, v === "one" ? {} : null)}
                className="grid-cols-2"
                options={[
                  { value: "all", title: "Every room" },
                  { value: "one", title: "This room only", hint: active.name },
                ]}
              />
            </div>
          )}

          <DoorPicker value={editing.door} onChange={(door) => set({ door })} />
          <FinishPicker value={editing.finish} onChange={(finish) => set({ finish })} />
          {counterRooms.length > 0 && <CounterPicker value={editing.counter} onChange={(counter) => set({ counter })} note={counterNote} />}
          {handleRooms.length > 0 && <HandlePicker value={editing.hardware} onChange={(hardware) => set({ hardware })} />}
          <InstallPicker value={spec.install !== false} onChange={setInstall} adds={price && !price.handPriced ? price.install?.amount : undefined} />
        </div>
      </div>

      <ActionBar wide>
        <button type="button" onClick={() => goTo("check")} className="lux-btn-ghost !min-h-[52px] !px-4 sm:!px-6" aria-label="Back to your rooms">
          <ArrowLeft className="h-5 w-5" aria-hidden="true" />
          <span className="hidden sm:inline">Back</span>
        </button>
        <PriceLine price={price} failed={failed} retry={retry} className="flex-1 px-1" />
        <button type="button" onClick={() => goTo("design")} className="lux-btn !min-h-[52px] shrink-0 !px-5 sm:min-w-[240px]">
          <span className="sm:hidden">Next</span>
          <span className="hidden sm:inline">Next: see your design</span>
        </button>
      </ActionBar>
    </div>
  );
}

export default MaterialsStep;
