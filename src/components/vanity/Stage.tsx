// The picture: a real render of the first vanity at once, then the live 3D on top of it.
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState, type KeyboardEvent } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { finishOf, tileOf } from "@/lib/vanity/catalog";
import { DEFAULT_DESIGN } from "@/lib/vanity/defaults";
import { toQuery } from "@/lib/vanity/link";
import type { VanityScene } from "@/lib/vanity/scene";
import type { VanityDesign } from "@/lib/vanity/types";
import { say } from "./words";
import { useVanity } from "./store";
import { Photo } from "./parts";

export interface StageHandle {
  picture(width: number, height: number): Promise<Blob | null>;
}

const noGL = () => {
  try {
    const c = document.createElement("canvas");
    return !c.getContext("webgl2");
  } catch {
    return true;
  }
};

export const Stage = forwardRef<StageHandle, { className?: string; hidden?: boolean; onLook: () => void }>(function Stage({ className, hidden, onLook }, out) {
  const design = useVanity((s) => s.design);
  const open = useVanity((s) => s.open);
  const setOpen = useVanity((s) => s.setOpen);
  const box = useRef<HTMLDivElement>(null);
  const scene = useRef<VanityScene | null>(null);
  const wanted = useRef<VanityDesign>(design);
  const showing = useRef<Promise<void> | null>(null);
  const [live, setLive] = useState(false);
  const [broken, setBroken] = useState(false);
  const [big, setBig] = useState(false);
  const done = useRef<HTMLButtonElement>(null);
  const bigger = useRef<HTMLButtonElement>(null);

  // Show the newest design. While one is being built, only the last of the next ones matters.
  const show = useCallback(() => {
    if (showing.current || !scene.current) return;
    const d = wanted.current;
    showing.current = scene.current
      .show(d)
      .catch(() => undefined)
      .then(() => {
        showing.current = null;
        if (wanted.current !== d) show();
      });
  }, []);

  useEffect(() => {
    let gone = false;
    if (noGL()) {
      setBroken(true);
      return;
    }
    const start = () =>
      import("@/lib/vanity/scene")
        .then(({ createVanityScene }) => {
          if (gone || !box.current) return;
          scene.current = createVanityScene(box.current, { onFirstPicture: () => setLive(true), onLost: () => setLive(false) });
          (window as unknown as { vanityScene?: VanityScene }).vanityScene = scene.current;
          show();
        })
        .catch(() => setBroken(true));
    // the page's own words, tiles and price come first
    const t = window.setTimeout(start, 60);
    return () => {
      gone = true;
      window.clearTimeout(t);
      scene.current?.dispose();
      scene.current = null;
    };
  }, [show]);

  useEffect(() => {
    wanted.current = design;
    show();
  }, [design, show]);
  useEffect(() => scene.current?.setOpen(open), [open, live]);
  // on the quote step a phone hides the picture; a computer still shows it
  useEffect(() => scene.current?.setActive(!hidden || window.matchMedia("(min-width: 1024px)").matches), [hidden, live]);

  useImperativeHandle(out, () => ({
    async picture(width, height) {
      if (!scene.current) return null;
      try {
        while (showing.current) await showing.current;
        scene.current.setOpen(false);
        return await scene.current.capture({ width, height, view: "angle", tight: true, type: "image/jpeg", quality: 0.9 });
      } catch {
        return null;
      }
    },
  }));

  // full screen: pinch to zoom, Escape or Back closes
  useEffect(() => {
    if (!big) return;
    const s = scene.current;
    s?.setFree(true);
    done.current?.focus();
    const was = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const key = (e: globalThis.KeyboardEvent) => e.key === "Escape" && setBig(false);
    window.addEventListener("keydown", key);
    const back = bigger.current;
    return () => {
      s?.setFree(false);
      document.body.style.overflow = was;
      window.removeEventListener("keydown", key);
      back?.focus({ preventScroll: true });
    };
  }, [big]);

  const f = finishOf(design.finish);
  const label = `Your vanity. ${say(design)}`;
  const onKey = (e: KeyboardEvent) => {
    const s = scene.current;
    if (!s || e.target !== e.currentTarget) return;
    if (e.key === "ArrowLeft") s.turn(-10);
    else if (e.key === "ArrowRight") s.turn(10);
    else if (e.key === "Home") s.setView("front");
    else return;
    e.preventDefault();
  };
  const chip = "plan-press inline-flex min-h-[44px] items-center rounded-full bg-ink/85 px-4 font-display text-[0.92rem] text-ivory hover:bg-ink";
  const first = toQuery(design) === "" || toQuery(DEFAULT_DESIGN) === toQuery(design);

  return (
    <div
      className={cn(big ? "fixed inset-0 z-[70]" : className, "overflow-hidden bg-[#CFC8BC]", hidden && !big && "max-lg:hidden")}
      role={big ? "dialog" : undefined}
      aria-modal={big || undefined}
      aria-label={big ? "Your vanity, full screen" : undefined}
    >
      {/* the picture that ships with the page, until the 3D has drawn the real wood */}
      <picture aria-hidden="true" className={cn("pointer-events-none absolute inset-0 transition-opacity duration-300", live ? "opacity-0" : first || broken ? "opacity-100" : "opacity-40")}>
        <source media="(min-width: 1024px)" srcSet="/finishes/vanity/first-wide.webp" />
        <img src="/finishes/vanity/first-phone.webp" alt="" width={780} height={642} className="h-full w-full object-cover" {...({ fetchpriority: "high" } as object)} />
      </picture>
      <div ref={box} tabIndex={broken ? -1 : 0} onKeyDown={onKey} role="img" aria-label={`${label} Use the left and right arrow keys to turn it.`} className={cn("absolute inset-0 transition-opacity duration-300 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-brass", live ? "opacity-100" : "opacity-0")} />

      <div className="pointer-events-none absolute inset-x-3 top-3 flex items-start justify-between gap-2 lg:inset-x-6 lg:top-auto lg:bottom-6 lg:flex-row-reverse lg:items-end [&>*]:pointer-events-auto">
        {!broken && design.piece !== "cabinet" ? (
          <button type="button" className={chip} onClick={() => setOpen(!open)} aria-pressed={open}>
            {design.style === "doors" ? (open ? "Close doors" : "Open doors") : open ? "Close drawers" : "Open drawers"}
          </button>
        ) : (
          <span />
        )}
        {big ? (
          <button ref={done} type="button" onClick={() => setBig(false)} className="lux-btn !min-h-[48px] !px-5">
            <X className="h-4 w-4" aria-hidden="true" /> Done
          </button>
        ) : (
          !broken && (
            <button ref={bigger} type="button" className={cn(chip, "lg:hidden")} onClick={() => setBig(true)}>
              Bigger
            </button>
          )
        )}
      </div>
      {!broken && !big && (
        <button type="button" className={cn(chip, "absolute right-6 top-6 hidden lg:inline-flex")} onClick={() => setBig(true)}>
          Bigger
        </button>
      )}

      {f && (
        <button
          type="button"
          onClick={onLook}
          aria-label={`Look closer at the real ${f.name} ${f.photo ? "photo" : "color"}`}
          className="plan-press absolute bottom-3 left-3 w-16 overflow-hidden rounded-xl border-2 border-white bg-ink text-center shadow-lg max-[359px]:w-[52px] md:w-[104px] lg:bottom-6 lg:left-6 lg:w-32"
        >
          <Photo src={tileOf(f)} hex={f.hex} className="aspect-[5/4] w-full" />
          <span className="block py-0.5 font-display text-[0.7rem] leading-tight text-ivory md:py-1 md:text-[0.85rem]">
            <span className="max-[359px]:hidden">Real </span>
            <span className="max-[359px]:capitalize">{f.photo ? "photo" : "color"}</span>
          </span>
        </button>
      )}
      {broken && (
        <p className="absolute inset-x-3 top-3 rounded-xl bg-ink/90 px-4 py-3 font-display text-[0.92rem] leading-snug text-ivory">The 3D view cannot open on this device. You can still choose and send your design.</p>
      )}
    </div>
  );
});
