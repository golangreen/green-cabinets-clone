// After sending: thanks, what happens next, and the rooms as they were sent.
// A photo-like rendering shows only when one is really made; we never promise
// one that may not come.
import { useEffect, useRef, useState } from "react";
import { ArrowRight, CalendarClock, Mail } from "lucide-react";
import type { Area } from "@plans/types.ts";
import { usePlanFiles, usePlanFlow } from "@/lib/plans/store";
import { resolveMaterials } from "@plans/catalog.ts";
import { renderPhoto } from "@/lib/plans/api";
import { lookupFinish } from "@/lib/plans/finishLookup";
import { useRoomShots } from "./captures";
import { CLOSE_WORDS, EXACT_WORDS, exactColors } from "./describe";
import { HAND_ONLY_TITLE, HAND_PRICED_TITLE } from "./PriceLine";
import { usePrice } from "./price";
import { StepHeading } from "./ui";
import { ORDERS_EMAIL, withEmailLink } from "./words";

type Photo = { state: "waiting" | "done" | "failed"; url?: string };

export function SentScreen({ focus }: { focus: boolean }) {
  const sent = usePlanFlow((s) => s.sent);
  const spec = usePlanFlow((s) => s.spec);
  const reset = usePlanFlow((s) => s.reset);
  const markAsked = usePlanFlow((s) => s.markRendersAsked);
  const clearFiles = usePlanFiles((s) => s.clear);
  const { price } = usePrice(spec);
  const [photos, setPhotos] = useState<Record<string, Photo>>({});
  const started = useRef(false);

  // Ask for one photo rendering per room, once, quietly (the design page keeps them).
  useEffect(() => {
    if (!sent || !sent.viewToken || sent.rendersAsked || started.current || !sent.areas.length) return;
    started.current = true;
    markAsked();
    const rooms = sent.areas.slice(0, 8);
    setPhotos(Object.fromEntries(rooms.map((a) => [a.id, { state: "waiting" } as Photo])));
    let i = 0;
    const next = async (): Promise<void> => {
      const a = rooms[i++];
      if (!a) return;
      try {
        const sp = usePlanFlow.getState().spec;
        const area = sp.areas.find((x) => x.id === a.id);
        const m = area ? resolveMaterials(sp, area) : undefined;
        const stone = m && m.counter !== "none" && m.counter !== "own" ? lookupFinish(m.counter) : undefined;
        const r = await renderPhoto({
          id: sent.id,
          viewToken: sent.viewToken!,
          areaId: a.id,
          view: "angle",
          finishImage: m ? lookupFinish(m.finish)?.image : undefined,
          // The small photo first: some of the large stone photos are too big for the photo maker.
          counterImage: stone?.thumb || stone?.image,
          hardware: m?.hardware,
        });
        setPhotos((p) => ({ ...p, [a.id]: r?.url ? { state: "done", url: r.url } : { state: "failed" } }));
      } catch {
        setPhotos((p) => ({ ...p, [a.id]: { state: "failed" } }));
      }
      return next();
    };
    void Promise.all([next(), next()]);
  }, [sent, markAsked]);

  if (!sent) return null;
  const rooms = sent.areas.map((s) => spec.areas.find((a) => a.id === s.id)).filter(Boolean) as Area[];
  const anyPhoto = Object.values(photos).some((p) => p.state === "done");
  const somePending = Object.values(photos).some((p) => p.state !== "done");
  const hand = price?.handPriced;
  const exact = rooms.every((a) => exactColors(resolveMaterials(spec, a), a.kind));
  return (
    <div className="plan-pages mx-auto max-w-3xl">
      <StepHeading
        className="plan-sent-head"
        focus={focus}
        title={sent.firstName ? `Thank you, ${sent.firstName}. Your design is with us.` : "Thank you. Your design is with us."}
      />

      <div className="plan-sent-next rounded-3xl border border-white/10 bg-ink p-5 sm:p-8">
        <ol className="space-y-5">
          <li className="flex gap-4">
            <span className="plan-sent-icon flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brass/[0.12] text-brass">
              <Mail className="h-5 w-5" aria-hidden="true" />
            </span>
            {sent.receiptReason === "daily-cap" ? (
              <p className="font-display text-[1rem] leading-relaxed text-ivory/85">
                <span className="block text-ivory">We have your design.</span>
                We will email you within 1 business day.
              </p>
            ) : sent.receiptLimited ? (
              <p className="font-display text-[1rem] leading-relaxed text-ivory/85">
                <span className="block text-ivory">Your price comes by email.</span>
                {sent.email ? (
                  <>
                    We will write to <span className="text-ivory [overflow-wrap:anywhere]">{sent.email}</span>. Keep the link below to see your design now.
                  </>
                ) : (
                  "Keep the link below to see your design now."
                )}
              </p>
            ) : (
              <p className="font-display text-[1rem] leading-relaxed text-ivory/85">
                <span className="block text-ivory">Check your email.</span>
                {sent.email ? (
                  <>
                    We sent a copy of your design to <span className="text-ivory [overflow-wrap:anywhere]">{sent.email}</span>.
                  </>
                ) : (
                  "We sent a copy of your design to your email."
                )}
              </p>
            )}
          </li>
          <li className="flex gap-4">
            <span className="plan-sent-icon flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brass/[0.12] text-brass">
              <CalendarClock className="h-5 w-5" aria-hidden="true" />
            </span>
            <p className="font-display text-[1rem] leading-relaxed text-ivory/85">
              {sent.handOnly ? (
                <>
                  <span className="block text-ivory">{HAND_ONLY_TITLE}.</span>
                  Your price comes within 1 business day.
                </>
              ) : hand ? (
                <>
                  <span className="block text-ivory">{HAND_PRICED_TITLE}.</span>
                  {hand.reason} Your price comes within 1 business day.
                </>
              ) : (
                <>
                  <span className="block text-ivory">Your final price comes within 1 business day.</span>
                  We check every size and material by hand first.
                </>
              )}
            </p>
          </li>
        </ol>
        {sent.viewUrl ? (
          <>
            <a href={sent.viewUrl} className="lux-btn mt-8 !min-h-[52px] w-full sm:w-auto">
              Open your design page
              <ArrowRight className="h-5 w-5" aria-hidden="true" />
            </a>
            <p className="mt-3 font-display text-[0.85rem] text-stone">
              {sent.receiptLimited ? "Keep this link. It is private to you." : "Keep this link. It is private to you, and it is in your email too."}
            </p>
          </>
        ) : (
          <p className="mt-6 font-display text-[0.92rem] text-ivory/75">The link to your private design page comes with your price by email.</p>
        )}
        {sent.skippedFiles && sent.skippedFiles.length > 0 && (
          <p className="mt-5 rounded-2xl border border-white/10 px-4 py-3 font-display text-[0.9rem] leading-relaxed text-ivory/80">
            {sent.skippedFiles.length === 1 ? "One plan file was" : "Some plan files were"} too big to attach ({sent.skippedFiles.join(", ")}). Please email{" "}
            {sent.skippedFiles.length === 1 ? "it" : "them"} to {withEmailLink(`${ORDERS_EMAIL}.`)}
          </p>
        )}
      </div>

      {rooms.length > 0 && (
        <section aria-labelledby="sent-rooms" className="plan-sent-rooms mt-8">
          <h3 id="sent-rooms" className="font-lux text-[1.7rem] text-ivory">
            What you sent
          </h3>
          <ul className="mt-4 grid gap-4 sm:grid-cols-2 book:!grid-cols-1">
            {rooms.map((a) => (
              <SentRoom key={a.id} area={a} photo={photos[a.id]} />
            ))}
          </ul>
          {anyPhoto && (
            <p className="mt-3 font-display text-[0.88rem] text-stone">
              Photo looks are made by Google's AI from your 3D view. {exact ? "The 3D view shows your exact materials." : CLOSE_WORDS}
              {somePending ? " A photo version may follow by email." : ""}
            </p>
          )}
        </section>
      )}

      <div className="mt-10 border-t border-white/10 pt-6 text-center">
        <button
          type="button"
          onClick={() => {
            clearFiles();
            reset();
          }}
          className="plan-link font-display text-[0.95rem] text-ivory/80"
        >
          Price another project
        </button>
      </div>
    </div>
  );
}

function SentRoom({ area, photo }: { area: Area; photo?: Photo }) {
  const spec = usePlanFlow((s) => s.spec);
  const materials = resolveMaterials(spec, area);
  const { shots } = useRoomShots(area, materials);
  const isPhoto = photo?.state === "done" && photo.url;
  const src = isPhoto ? photo!.url! : shots?.angleUrl;
  return (
    <li className="overflow-hidden rounded-2xl border border-white/10 bg-ink">
      <div className="relative aspect-[16/10] bg-[#141210]">
        {src ? (
          <img
            src={src}
            alt={isPhoto ? `Photo-like rendering of the ${area.name.toLowerCase()}` : `3D view of the ${area.name.toLowerCase()} in the materials you picked`}
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="plan-shimmer absolute inset-0 !rounded-none" aria-hidden="true" />
        )}
        <span className="absolute left-3 top-3 rounded-full bg-ink/80 px-3 py-1 font-display text-sm text-ivory">
          {isPhoto ? "Photo look" : exactColors(materials, area.kind) ? EXACT_WORDS : CLOSE_WORDS}
        </span>
      </div>
      <p className="px-4 py-3 font-display text-[0.95rem] text-ivory">{area.name}</p>
    </li>
  );
}

export default SentScreen;
