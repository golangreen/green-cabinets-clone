// The picture: a real render of the first vanity at once, then the live 3D on top of it.
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState, type KeyboardEvent } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { finishOf, photoOf, stoneOf, stonePhoto, tileOf } from "@/lib/vanity/catalog";
import { DEFAULT_DESIGN } from "@/lib/vanity/defaults";
import { toQuery } from "@/lib/vanity/link";
import { TWO_PAGES } from "@/lib/twoPages";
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

export const Stage = forwardRef<StageHandle, { hidden?: boolean; onLook: () => void }>(function Stage({ hidden, onLook }, out) {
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
    const start = () => {
      // the wood and the stone travel next to the 3D code, not after it
      const f = finishOf(wanted.current.finish);
      const s = stoneOf(wanted.current.counter);
      const small = window.matchMedia("(pointer: coarse)").matches && Math.min(screen.width, screen.height) < 820;
      for (const url of [f && photoOf(f), s && stonePhoto(s, !small)]) if (url) new Image().src = url;
      import("@/lib/vanity/scene")
        .then(({ createVanityScene }) => {
          if (gone || !box.current) return;
          scene.current = createVanityScene(box.current, { onFirstPicture: () => setLive(true), onLost: () => setLive(false) });
          (window as unknown as { vanityScene?: VanityScene }).vanityScene = scene.current;
          show();
        })
        .catch(() => setBroken(true));
    };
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
  // on the quote step an upright phone hides the picture; side by side it stays, also when the phone unfolds
  useEffect(() => {
    const two = window.matchMedia(TWO_PAGES);
    const set = () => scene.current?.setActive(!hidden || two.matches);
    set();
    two.addEventListener("change", set);
    return () => two.removeEventListener("change", set);
  }, [hidden, live]);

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
    <div className={cn("vd-stage", big && "!z-[80]")}>
    <div
      className={cn(big ? "fixed inset-0" : "absolute inset-0", "overflow-hidden bg-[#CFC8BC]", hidden && !big && "one:hidden")}
      role={big ? "dialog" : undefined}
      aria-modal={big || undefined}
      aria-label={big ? "Your vanity, full screen" : undefined}
    >
      {/* the picture that ships with the page, until the 3D has drawn the real wood */}
      <picture aria-hidden="true" className={cn("pointer-events-none absolute inset-0 transition-opacity duration-300", live ? "opacity-0" : first || broken ? "opacity-100" : "opacity-40")}>
        <source media="(min-width: 1024px)" srcSet="/finishes/vanity/first-wide.webp" />
        <source media="(min-width: 560px) and (min-height: 481px) and (orientation: landscape)" srcSet="/finishes/vanity/first-book.webp" />
        <source media="(min-width: 560px) and (max-width: 640px) and (orientation: landscape)" srcSet="/finishes/vanity/first-slim.webp" />
        <img src="/finishes/vanity/first-phone.webp" alt="" width={1188} height={642} className="h-full w-full object-cover" {...({ fetchpriority: "high" } as object)} />
      </picture>
      <div ref={box} tabIndex={broken ? -1 : 0} onKeyDown={onKey} role="img" aria-label={`${label} Use the left and right arrow keys to turn it.`} className={cn("absolute inset-0 transition-opacity duration-300 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-brass", live ? "opacity-100" : "opacity-0")} />

      <div className={cn("vd-over pointer-events-none absolute flex items-start justify-between gap-2 [&>*]:pointer-events-auto", !big && "vd-low")}>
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
            <button ref={bigger} type="button" className={chip} onClick={() => setBig(true)}>
              Bigger
            </button>
          )
        )}
      </div>

      {f && (
        <button
          type="button"
          onClick={() => {
            setBig(false);
            onLook();
          }}
          aria-label={`Real ${f.photo ? "photo" : "color"}. Look closer at ${f.name}`}
          className="vd-real plan-press absolute w-16 overflow-hidden rounded-xl border-2 border-white bg-ink text-center shadow-lg max-[359px]:w-[52px] md:w-[104px] lg:w-32"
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
    </div>
  );
});
