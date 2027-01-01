// "What are we pricing?" Pick a kind of room; it is added with sensible sizes.
// On the typed path it first asks if the project is for a home or a business.
import { useId, useRef } from "react";
import { Bath, Building2, Columns3, CookingPot, Home, Library, Shirt, Wine, type LucideIcon } from "lucide-react";
import type { AreaKind } from "@plans/types.ts";
import { AREA_WORDS } from "@plans/catalog.ts";
import { usePlanFlow, type FlowSpec, type ProjectType } from "@/lib/plans/store";
import { cn } from "@/lib/utils";
import { KIND_ORDER } from "./describe";
import { ChoiceGroup, ResponsiveSheet } from "./ui";

export const PROJECT_QUESTION = "Is this for a home or a business?";
export const BUSINESS_HINT = "We price these by hand within 1 business day";

/** "Is this for a home or a business?" Home / Business. Sets the project type right away. */
export function ProjectTypeChoice({ className, compact, missing }: { className?: string; compact?: boolean; /** They went on without it: say so here. */ missing?: boolean }) {
  const id = useId();
  const value = usePlanFlow((s) => (s.spec as FlowSpec).projectType);
  const set = usePlanFlow((s) => s.setProjectType);
  return (
    <div className={className}>
      <p id={id} className={cn("mb-2 font-display text-ivory", compact ? "text-[0.95rem]" : "text-[1rem] font-medium")}>
        {PROJECT_QUESTION}
      </p>
      <ChoiceGroup<ProjectType>
        labelledBy={id}
        value={value}
        onChange={set}
        className="plan-project grid-cols-1 min-[440px]:grid-cols-2"
        options={[
          { value: "home", title: "Home", visual: <Home className="h-5 w-5 shrink-0 text-brass" aria-hidden="true" /> },
          { value: "business", title: "Business", hint: BUSINESS_HINT, visual: <Building2 className="h-5 w-5 shrink-0 text-brass" aria-hidden="true" /> },
        ]}
      />
      {missing && !value && (
        <p role="alert" className="mt-2 font-display text-[0.95rem] text-[#E9AE93]">
          Please pick one, then we can go on.
        </p>
      )}
    </div>
  );
}

export const KIND_ICONS: Record<AreaKind, LucideIcon> = {
  kitchen: CookingPot,
  vanity: Bath,
  closet: Shirt,
  paneling: Columns3,
  builtin: Library,
  bar: Wine,
};

export function AddRoomSheet({
  open,
  onOpenChange,
  onPick,
  title = "What are we pricing?",
  askProject,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onPick: (kind: AreaKind) => void;
  title?: string;
  /** Ask "home or business?" first (the typed path). */
  askProject?: boolean;
}) {
  const picked = useRef(false);
  const listId = useId();
  return (
    <ResponsiveSheet
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description={askProject ? "Two quick taps. You can add more rooms after." : "Pick one. You can add more rooms after."}
      onCloseAutoFocus={(e) => {
        // After a pick, the size editor or the next step takes focus, not the old button.
        if (picked.current) e.preventDefault();
        picked.current = false;
      }}
    >
      {askProject && <ProjectTypeChoice className="pb-5 pt-1" />}
      {askProject && (
        <p id={listId} className="mb-1 font-display text-[1rem] font-medium text-ivory">
          Pick a room to start
        </p>
      )}
      <ul aria-labelledby={askProject ? listId : undefined} className="plan-rooms grid grid-cols-1 gap-3 pt-2 sm:grid-cols-2">
        {KIND_ORDER.map((kind) => {
          const Icon = KIND_ICONS[kind];
          return (
            <li key={kind}>
              <button
                type="button"
                onClick={() => {
                  picked.current = true;
                  onPick(kind);
                }}
                className="plan-press flex h-full min-h-[72px] w-full items-center gap-4 rounded-2xl border border-white/[0.12] bg-white/[0.025] px-4 py-3 text-left hover:border-white/30"
              >
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brass/[0.12] text-brass">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <span>
                  <span className="block font-display text-[1rem] font-medium text-ivory">{AREA_WORDS[kind].one}</span>
                  <span className="mt-0.5 block font-display text-sm text-stone book:hidden">{AREA_WORDS[kind].blurb}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </ResponsiveSheet>
  );
}

export default AddRoomSheet;
