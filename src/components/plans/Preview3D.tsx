// The live 3D view of one room in the exact materials picked.
// Three.js loads only when this mounts (kept out of the page's first load).
import { useEffect, useRef, useState } from "react";
import type { Area, Materials } from "@plans/types.ts";
import { layoutArea } from "@plans/layout.ts";
import { cn } from "@/lib/utils";
import type { PlanScene } from "@/lib/plans/render3d";

export type View = "angle" | "front" | "top";
const VIEWS: Array<{ id: View; label: string }> = [
  { id: "angle", label: "Angle" },
  { id: "front", label: "Front" },
  { id: "top", label: "Top" },
];

export function Preview3D({ area, materials, className }: { area: Area; materials: Materials; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const scene = useRef<PlanScene | null>(null);
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(true);
  // until the first room is drawn the cover is solid: no empty floor showing through
  const [drawn, setDrawn] = useState(false);
  // a new color usually shows at once: the picture only dims when it takes a while
  const [slow, setSlow] = useState(false);
  const [failed, setFailed] = useState(false);
  const [view, setView] = useState<View>("angle");
  const shown = useRef(0);

  // Start the scene once.
  useEffect(() => {
    let alive = true;
    let ro: ResizeObserver | null = null;
    import("@/lib/plans/render3d")
      .then(({ createPlanScene }) => {
        if (!alive || !box.current) return;
        // the studio backdrop matches the room's walls and ceiling: no dark void above the cabinets
        scene.current = createPlanScene(box.current, { interactive: true });
        ro = new ResizeObserver(() => scene.current?.resize());
        ro.observe(box.current);
        setReady(true);
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
      ro?.disconnect();
      scene.current?.dispose();
      scene.current = null;
    };
  }, []);

  // Show the room whenever it or its materials change.
  useEffect(() => {
    if (!ready || !scene.current) return;
    const n = ++shown.current;
    setLoading(true);
    let layout;
    try {
      layout = layoutArea(area);
    } catch {
      setFailed(true);
      return;
    }
    scene.current
      .show(layout, materials)
      .then(() => {
        if (n !== shown.current) return;
        scene.current?.setView(view);
        setLoading(false);
        setDrawn(true);
      })
      .catch(() => {
        if (n !== shown.current) return;
        setLoading(false);
        setDrawn(true);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, area, materials.door, materials.finish, materials.counter, materials.hardware]);

  useEffect(() => {
    setSlow(false);
    if (!loading) return;
    const t = window.setTimeout(() => setSlow(true), 700);
    return () => window.clearTimeout(t);
  }, [loading, area, materials]);

  const pick = (v: View) => {
    setView(v);
    scene.current?.setView(v);
  };

  const buttons = (overlay: boolean) => (
    <div
      role="group"
      aria-label="View"
      className={cn(
        "flex gap-0.5 rounded-full p-1",
        overlay ? "absolute right-3 top-3 hidden bg-ink/80 backdrop-blur sm:flex" : "mx-auto mt-2 w-fit shrink-0 bg-white/[0.06] sm:hidden",
      )}
    >
      {VIEWS.map((v) => (
        <button
          key={v.id}
          type="button"
          aria-pressed={view === v.id}
          onClick={() => pick(v.id)}
          className={cn(
            "plan-press min-h-[44px] min-w-[64px] rounded-full px-4 font-display text-[0.88rem] transition-colors sm:min-h-[40px] sm:min-w-[56px] sm:px-3 sm:text-[0.85rem]",
            view === v.id ? "bg-ivory text-ink" : "text-ivory/80 hover:text-ivory",
          )}
        >
          {v.label}
        </button>
      ))}
    </div>
  );

  return (
    // the size given by the caller covers the picture and (on phones) the buttons under it
    <div className={cn("flex flex-col", className)}>
      <div className="relative min-h-0 flex-1 overflow-hidden rounded-3xl border border-white/10 bg-[#E7E3DC]">
        <div ref={box} className="absolute inset-0" aria-hidden="true" />
        {(loading || !ready) && (!drawn || slow) && !failed && (
          // the color sits inline, so the shimmer class (which sets its own background) cannot thin it
          <div
            className="plan-shimmer pointer-events-none absolute inset-0 !rounded-none"
            style={{ backgroundColor: drawn ? "rgba(28, 26, 23, 0.6)" : "#1c1a17" }}
            aria-hidden="true"
          />
        )}
        <p className="sr-only" aria-live="polite">
          {failed ? "The 3D view could not start on this device." : loading ? "Loading your 3D view" : `3D view of the ${area.name.toLowerCase()}, ${view} view`}
        </p>
        {failed && (
          <div className="absolute inset-0 flex items-center justify-center bg-[#141210] p-6 text-center">
            <p className="max-w-xs font-display text-sm text-ivory/70">The 3D view could not start on this device. Your choices and price still work.</p>
          </div>
        )}
        {/* larger screens: the view buttons sit on the picture's corner */}
        {!failed && buttons(true)}
      </div>
      {/* phones: below the picture, so they never cover the cabinets */}
      {!failed && buttons(false)}
    </div>
  );
}

export default Preview3D;
