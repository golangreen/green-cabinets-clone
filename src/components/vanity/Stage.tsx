// The picture: a real render of the first vanity at once, then the live 3D on top of it.
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState, type KeyboardEvent } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { finishOf, photoOf, stoneOf, stonePhoto, stoneTile, tileOf } from "@/lib/vanity/catalog";
import { DEFAULT_DESIGN } from "@/lib/vanity/defaults";
import { toQuery } from "@/lib/vanity/link";
import { TWO_PAGES } from "@/lib/twoPages";
import type { VanityScene } from "@/lib/vanity/scene";
import type { VanityDesign } from "@/lib/vanity/types";
import { say } from "./words";
import { useVanity } from "./store";
import { Photo } from "./parts";
import { StylePicture } from "./StylePicture";
import { useBackCloses } from "@/components/plans/flowHistory";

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
  const tab = useVanity((s) => s.tab);
  const box = useRef<HTMLDivElement>(null);
  const scene = useRef<VanityScene | null>(null);
  const wanted = useRef<VanityDesign>(design);
  const showing = useRef<Promise<void> | null>(null);
  const [live, setLive] = useState(false);
  const [broken, setBroken] = useState(false);
  const [big, setBig] = useState(false);
  const shell = useRef<HTMLDivElement>(null);
  const done = useRef<HTMLButtonElement>(null);
  useBackCloses(big, () => setBig(false));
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
    const key = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") return setBig(false);
      if (e.key !== "Tab" || !shell.current) return;
      // the Tab key stays in the full screen picture
      const all = [...shell.current.querySelectorAll<HTMLElement>('button, [tabindex="0"]')];
      const at = all.indexOf(document.activeElement as HTMLElement);
      const to = e.shiftKey ? (at <= 0 ? all.length - 1 : -1) : at === all.length - 1 || at < 0 ? 0 : -1;
      if (to < 0) return;
      e.preventDefault();
      all[to].focus();
    };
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
  const stone = tab === "top" && design.piece !== "cabinet" ? stoneOf(design.counter) : undefined;
  const first = toQuery(design) === "" || toQuery(DEFAULT_DESIGN) === toQuery(design);
  // no 3D on this device: the photo of the first vanity, and a drawing of every other one
  const plain = broken && !first;

  return (
    <div className={cn("vd-stage", big && "!z-[80]")}>
    <div
      ref={shell}
      className={cn(big ? "vd-big fixed inset-0" : "absolute inset-0", "overflow-hidden bg-[#CFC8BC]", hidden && !big && "one:hidden")}
      role={big ? "dialog" : undefined}
      aria-modal={big || undefined}
      aria-label={big ? "Your vanity, full screen" : undefined}
    >
      {/* the picture that ships with the page, until the 3D has drawn the real wood */}
      <picture aria-hidden="true" className={cn("pointer-events-none absolute inset-0 transition-opacity duration-300", live || plain ? "opacity-0" : first ? "opacity-100" : "opacity-40")}>
        <source media="(min-width: 1024px)" srcSet="/finishes/vanity/first-wide.webp" />
        <source media="(min-width: 560px) and (min-height: 481px) and (orientation: landscape)" srcSet="/finishes/vanity/first-book.webp" />
        <source media="(min-width: 560px) and (max-width: 640px) and (orientation: landscape)" srcSet="/finishes/vanity/first-slim.webp" />
        <img src="/finishes/vanity/first-phone.webp" alt="" width={1188} height={642} className="h-full w-full object-cover" {...({ fetchpriority: "high" } as object)} />
      </picture>
      <div ref={box} tabIndex={broken ? -1 : 0} onKeyDown={onKey} role="img" aria-label={`${label} Use the left and right arrow keys to turn it.`} className={cn("absolute inset-0 transition-opacity duration-300 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-brass", live ? "opacity-100" : "opacity-0")} />

      {plain && (
        <div className="absolute inset-0 flex items-end justify-center bg-[#CFC8BC] px-[12%] pb-[8%]">
          {design.piece === "cabinet" ? <Photo src={f && tileOf(f)} hex={f?.hex ?? "#C9B79C"} className="h-full w-full rounded-lg" /> : <StylePicture design={design} span={Math.max(design.width, 30) * 1.2} className="h-full w-full" />}
        </div>
      )}

      <div className="vd-over pointer-events-none absolute flex flex-col items-end justify-between [&_button]:pointer-events-auto">
        {big ? (
          <button ref={done} type="button" onClick={() => setBig(false)} className="lux-btn !min-h-[48px] !px-5">
            <X className="h-4 w-4" aria-hidden="true" /> Done
          </button>
        ) : broken ? (
          <span />
        ) : (
          <button ref={bigger} type="button" className={chip} onClick={() => setBig(true)}>
            Bigger
          </button>
        )}
        {!broken && (
          <div className="flex flex-wrap justify-end gap-2">
            {big && (
              <button type="button" className={chip} onClick={() => scene.current?.setView("front")}>
                See the front
              </button>
            )}
            {design.piece !== "cabinet" && (
              <button type="button" className={chip} onClick={() => setOpen(!open)}>
                {open ? "Close" : "Open"}
                <span className="vd-long">&nbsp;{design.style === "doors" ? "doors" : "drawers"}</span>
              </button>
            )}
          </div>
        )}
      </div>

      {(stone || f) && (
        <button
          type="button"
          onClick={() => {
            setBig(false);
            onLook();
          }}
          aria-label={`Real ${stone || f?.photo ? "photo" : "color"}. Look closer at ${stone?.name ?? f?.name}`}
          className="vd-real plan-press absolute w-[72px] overflow-hidden rounded-xl border-2 border-white bg-ink text-center shadow-lg max-[359px]:w-[60px] md:w-[104px] lg:w-32"
        >
          <Photo src={stone ? stoneTile(stone) : f && tileOf(f)} hex={stone?.hex ?? f?.hex ?? ""} className="aspect-[5/4] w-full" />
          <span className="block py-0.5 font-display text-[0.8rem] leading-tight text-ivory md:py-1 md:text-[0.9rem]">
            <span className="max-md:hidden">Real </span>
            <span className="max-md:capitalize">{stone || f?.photo ? "photo" : "color"}</span>
          </span>
        </button>
      )}
      {broken && (
        <p className="absolute bottom-3 left-4 right-4 rounded-xl bg-ink/90 px-4 py-2.5 font-display text-[0.92rem] leading-snug text-ivory">This is a simple drawing. This device cannot show the 3D.</p>
      )}
    </div>
    </div>
  );
});
