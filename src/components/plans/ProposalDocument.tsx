// Price my plans: the customer's proposal document (screen and Save as PDF).
import type { MouseEvent } from "react";
import { coversWords, handover, PICKUP_WORDS, type Handover } from "@plans/area.ts";
import type { CustomerPrice, ProjectSpec } from "@plans/types.ts";
import { hasCounter, resolveMaterials } from "@plans/catalog.ts";
import { handPricedWords } from "@plans/hand.ts";
import { paymentSchedule } from "@plans/sell.ts";
import { FileText } from "lucide-react";
import { SHOT_POSITION, areasSentence, customerExtras, customerRoomPrices, longDate, midOf, money, moneyRange, pictureFor, projectTypeWords, type PictureShape, type RoomImages } from "./ProposalFormat";
import { counterIn, includedFor, list as names } from "./describe";
import { ProposalRoom } from "./ProposalRoom";
import { AskUs, Part, type Ask } from "./ProposalParts";
import { BrandMark, CONTACT } from "./ProposalShell";
import { awayWords } from "./contact";
import { SAMPLE_CHECK } from "./ownSizes";
import { roomName } from "./words";
import type { PaymentRow, QuoteStatus, Role } from "@/lib/plans/api";

export interface ProposalModel {
  status: QuoteStatus;
  createdAt: string;
  role: Role;
  firstName?: string;
  spec: ProjectSpec;
  price: CustomerPrice;
  final?: { price: number; credit?: number; rows: PaymentRow[]; note?: string; sentAt?: string } | null;
  images: Record<string, RoomImages>;
  /** The customer's plan pages with every room we found marked. */
  planPages: Array<{ name: string; url: string }>;
  /** The names of the files they sent. */
  sentFiles?: string[];
  /** Delivery only, outside New York City: its delivery price is told after we look at the distance. */
  away?: boolean;
}

/** Small cover tiles aim lower than other pictures: vanities and closets sit low in the 3D frame. */
const TILE_POSITION = "50% 70%";

/** Down to a room, without an entry in the browser history: Back leaves the page, as people expect. */
function showRoom(e: MouseEvent, id: string) {
  const el = document.getElementById(id);
  if (!el?.scrollIntoView || e.metaKey || e.ctrlKey) return;
  e.preventDefault();
  el.scrollIntoView({ behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
  el.focus({ preventScroll: true });
}

/** Where the sizes of this design come from: their plans, or what they typed. */
function sizesFrom(spec: ProjectSpec): "plans" | "typed" {
  return !spec.areas.length || spec.areas.some((a) => a.sources?.length || (typeof a.confidence === "number" && a.confidence < 1)) ? "plans" : "typed";
}

export function ProposalDocument({ model }: { model: ProposalModel }) {
  const { spec, price, final } = model;
  const isFinal = Boolean(final && final.price > 0);
  // Too big or too custom for an instant range: no numbers until the final price.
  const hand = !isFinal && Boolean(price.handPriced);
  // They sent plans and no rooms: nothing was designed or picked, so nothing here says it was.
  const plansOnly = !spec.areas.length;
  // Plans alone, no price yet: only what happens next.
  const details = !plansOnly || isFinal;
  const away = Boolean(model.away);
  const typed = sizesFrom(spec) === "typed";
  const samples = spec.areas.some((a) => a.check?.includes(SAMPLE_CHECK));
  const extras = customerExtras(spec);
  const extrasTotal = extras.reduce((s, x) => s + x.price, 0);
  // The same room prices the owner sees as "customer sees" on the review page.
  const roomPrices = customerRoomPrices(price, extrasTotal, isFinal ? final!.price : null);
  const roomPrice = (areaId: string) => roomPrices.get(areaId) || "";
  const totalMid = midOf(price.total);
  const how = handover(spec);
  const install = how === "install";
  const schedule = isFinal && final!.rows?.length ? final!.rows : paymentSchedule(model.role, isFinal ? final!.price : totalMid, how);
  const counters = spec.areas.filter((a) => hasCounter(a.kind)).map((a) => resolveMaterials(spec, a).counter);
  const anyCounter = counters.some((c) => c !== "none" && c !== "own");
  const tops = counterIn(spec);
  // The same list as the design step of the flow.
  const { notIncluded } = includedFor(how, tops, spec.areas.map((a) => a.kind), away);
  const push = spec.areas.filter((a) => a.kind !== "paneling").map((a) => resolveMaterials(spec, a).hardware);
  const hardware = push.length && push.every((h) => h === "push") ? "push to open hardware" : "the handles you picked";
  const included = [
    "Design and drawings for your approval",
    plansOnly ? "Your cabinets, built from your plans" : "Your cabinets, built in the finish and door style you picked",
    ...(plansOnly ? [] : [`Hinges, drawer slides and ${hardware}`]),
    ...(anyCounter ? [`Stone countertops from Raphael Stone, cut${install ? " and installed" : " to size"}${typeof tops === "object" ? `, for the ${names(tops.with)}` : ""}`] : []),
    ...(install ? ["Delivery and installation"] : away || how === "pickup" ? [] : ["Delivery to your door"]),
  ];
  const sizeWords = away || how === "pickup" ? "We go over every size with you before we build." : "We confirm every size when we measure.";
  const ask: Ask = !isFinal ? "question" : away || how === "pickup" ? "ahead" : "measure";
  // One room has its name and price right below: no list of one.
  const list = spec.areas.length + extras.length > 1;
  const heroes = spec.areas
    .map((a) => ({ name: roomName(a), hero: model.images[a.id]?.hero }))
    .filter((h): h is { name: string; hero: NonNullable<RoomImages["hero"]> } => Boolean(h.hero?.url));
  // Paper cover: one wide picture (the 21:9 banner capture when there is one).
  const cover = heroes[0] ? pictureFor(heroes[0].hero, "banner") : null;
  const date = longDate(isFinal ? final!.sentAt || model.createdAt : model.createdAt);
  const summary = areasSentence(spec.areas);
  const type = projectTypeWords(spec);

  return (
    <article className="pp-article mx-auto max-w-[1240px] px-4 pb-10 sm:px-6 lg:px-10 print:max-w-none print:px-0">
      {/* Cover */}
      <section className={`pp-cover pt-8 sm:pt-16 book:!grid book:!grid-cols-2 book:!items-start book:!gap-x-10 book:!pt-6 print:!block print:pt-0 ${plansOnly ? "" : "pp-page"}`}>
        <div className="hidden items-end justify-between border-b-2 border-foreground pb-3 print:flex">
          <BrandMark size="lg" />
          <span className="pp-num text-right font-display text-[8pt] leading-relaxed text-muted-foreground">
            Custom cabinetry and millwork
            <br />
            Office {CONTACT.phoneText()} &middot; greencabinetsny.com
          </span>
        </div>

        <div className="grid grid-cols-1 gap-8 sm:gap-10 lg:grid-cols-[1.05fr_1fr] lg:items-end book:!contents print:mt-6 print:!block">
          <div className="pp-cover-words">
            {(model.firstName || type) && (
              <p className="lux-eyebrow flex flex-wrap items-center gap-x-2.5">
                {model.firstName && <span>Prepared for {model.firstName}</span>}
                {model.firstName && type && <span aria-hidden="true" className="book:max-sm:hidden">&middot;</span>}
                {type && <span data-testid="project-type">{type} project</span>}
              </p>
            )}
            <h1 className="lux-display mt-5 text-[clamp(min(3rem,14vw),8vw,5.6rem)] text-foreground max-sm:mt-3 book:!mt-3 book:!text-[3rem] print:mt-3 print:text-[34pt]">{plansOnly ? "Your plans" : "Your design"}</h1>
            <p className="lux-body mt-5 max-w-xl text-lg max-sm:mt-3 book:!mt-3 text-muted-foreground print:mt-2 print:text-[11pt]">
              {summary}
              {summary ? ". " : ""}
              <span className="pp-num whitespace-nowrap">{date}</span>
            </p>
            {plansOnly && Boolean(model.sentFiles?.length) && (
              <div className="mt-6 print:mt-4">
                <p id="sent-files" className="font-display text-[0.72rem] uppercase tracking-[0.2em] text-primary">
                  What you sent
                </p>
                <ul aria-labelledby="sent-files" className="mt-3 grid gap-2">
                  {model.sentFiles!.map((n, i) => (
                    <li key={`${n}-${i}`} className="flex items-center gap-3 font-display text-[0.95rem] text-foreground [overflow-wrap:anywhere]">
                      <FileText className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" /> {n}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <PriceStatus
            model={model} isFinal={isFinal} plansOnly={plansOnly} ask={ask}
          />
        </div>

        {/* Paper: one big picture on the cover. Screen: a few rooms at a glance (the first room's
            own picture follows right below, so a single picture is not repeated here). */}
        {cover && (
          <div className="mt-6 hidden overflow-hidden rounded-md border border-border print:block">
            <img src={cover.src} alt="" className="pp-cover-hero block aspect-[16/10] w-full object-cover" style={{ objectPosition: cover.exact ? "50% 50%" : SHOT_POSITION }} decoding="async" />
          </div>
        )}
        {heroes.length > 1 && (
          <div className={`mt-10 hidden gap-3 sm:grid sm:gap-4 book:!col-span-2 book:!gap-x-10 print:!hidden ${heroes.length === 2 ? "grid-cols-2" : "grid-cols-2 md:grid-cols-[1.6fr_1fr] md:grid-rows-2 book:!grid-cols-2"}`}>
            {heroes.slice(0, 3).map((h, i) => {
              const big = heroes.length > 2 && i === 0;
              // The big tile is the room's hero shape; the small ones are tiles.
              const shape: PictureShape = big ? "hero" : "tile";
              const pic = pictureFor(h.hero, shape);
              return (
                <figure key={h.hero.url} className={`relative overflow-hidden rounded-2xl border border-border bg-foreground/[0.03] ${big ? "col-span-2 md:col-span-1 md:row-span-2" : ""}`}>
                  <img
                    src={pic.src}
                    alt={h.name}
                    className={`block h-full w-full object-cover ${big ? "aspect-[16/10] md:aspect-auto" : "aspect-[4/3]"}`}
                    style={{ objectPosition: pic.exact ? "50% 50%" : big ? SHOT_POSITION : TILE_POSITION }}
                    decoding="async"
                  />
                  {/* A short scrim (a quarter of the tile) so the caption never covers the cabinets */}
                  <figcaption className="absolute inset-x-0 bottom-0 flex h-1/4 items-end bg-gradient-to-t from-black/60 via-black/25 to-transparent px-3 pb-2 font-display text-[0.9rem] leading-tight tracking-wide text-white/95 sm:px-4 sm:pb-3">
                    <span className="truncate">{h.name}</span>
                  </figcaption>
                </figure>
              );
            })}
          </div>
        )}

        {list && (
        <nav aria-label="Rooms in this design" className="mt-8 sm:mt-10 book:!col-start-1 book:!row-start-2 book:!mt-5 print:mt-4">
          <ol className="divide-y divide-border border-y border-border">
            {spec.areas.map((a, i) => (
              <li key={a.id}>
                <a href={`#room-${a.id}`} onClick={(e) => showRoom(e, `room-${a.id}`)} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3.5 transition-colors hover:text-primary print:py-1.5">
                  <span className="flex min-w-0 items-baseline gap-3 sm:gap-4">
                    <span className="pp-num w-6 shrink-0 font-display text-xs text-muted-foreground">{String(i + 1).padStart(2, "0")}</span>
                    <span className="min-w-0 font-lux text-[1.3rem] leading-tight text-foreground [overflow-wrap:anywhere] sm:text-[1.45rem] book:!text-[1.2rem] print:text-[12pt]">{roomName(a)}</span>
                  </span>
                  {roomPrice(a.id) && <span className="pp-num ml-auto shrink-0 font-display text-[0.95rem] text-muted-foreground print:text-[9.5pt]">{roomPrice(a.id)}</span>}
                </a>
              </li>
            ))}
            {extras.map((x) => (
              <li key={x.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3.5 print:py-1.5">
                <span className="flex min-w-0 items-baseline gap-3 sm:gap-4">
                  <span className="w-6 shrink-0 font-display text-xs text-muted-foreground">+</span>
                  <span className="min-w-0 font-lux text-[1.3rem] leading-tight text-foreground [overflow-wrap:anywhere] sm:text-[1.45rem] book:!text-[1.2rem] print:text-[12pt]">{x.label}</span>
                </span>
                <span className="pp-num ml-auto shrink-0 font-display text-[0.95rem] text-muted-foreground print:text-[9.5pt]">{money(x.price)}</span>
              </li>
            ))}
          </ol>
          {!isFinal && !hand && <p className="mt-3 font-display text-[0.95rem] text-muted-foreground print:text-[8pt]">Totals are rounded.</p>}
        </nav>
        )}
      </section>

      {/* Rooms */}
      <div className={`mt-10 grid grid-cols-1 gap-12 sm:mt-16 sm:gap-20 book:!mt-10 book:!gap-10 print:mt-0 print:block ${plansOnly ? "hidden print:hidden" : ""}`}>
        {spec.areas.map((a, i) => (
          <ProposalRoom
            key={a.id}
            index={i}
            area={a}
            spec={spec}
            priceLabel={isFinal ? "Price" : "Estimate"}
            price={roomPrice(a.id)}
            images={model.images[a.id] || { more: [] }}
            sizeWords={sizeWords}
          />
        ))}
      </div>

      {/* The customer's own plans, marked */}
      {model.planPages.length > 0 && !plansOnly && (
        <section className="pp-page-before mt-14 border-t border-border pt-10 sm:mt-20 sm:pt-16 book:!mt-10 book:!pt-6 print:mt-0 print:border-0 print:pt-0" aria-labelledby="plans-title">
          <p className="lux-eyebrow">Your plans</p>
          <h2 id="plans-title" className="pp-left lux-display mt-3 text-[clamp(2.1rem,4.6vw,3.4rem)] text-foreground print:text-[24pt]">
            Where we found each room
          </h2>
          <p className="pp-left lux-body mt-3 max-w-2xl text-muted-foreground print:text-[9pt]">Every room we priced is marked and tagged on your own plan pages.</p>
          <div className={`mt-8 grid gap-6 book:!grid-cols-2 book:!gap-x-10 print:mt-4 print:block ${model.planPages.length > 1 ? "md:grid-cols-2" : ""}`}>
            {model.planPages.map((p, i) => (
              <figure key={p.url} className={`pp-avoid ${i > 0 ? "print:break-before-page print:mt-0" : ""}`}>
                <a href={p.url} target="_blank" rel="noreferrer noopener" className="block overflow-hidden rounded-xl border border-border bg-white print:rounded-none">
                  <img src={p.url} alt={`Your plan, page ${i + 1}, with the rooms marked`} className="block h-auto w-full print:mx-auto print:max-h-[8.4in] print:w-auto" loading="lazy" decoding="async" />
                </a>
                <figcaption className="pp-num mt-2 font-display text-[0.8rem] text-muted-foreground print:text-[7.5pt]">Page {i + 1}</figcaption>
              </figure>
            ))}
          </div>
        </section>
      )}

      {/* Terms */}
      <section className={`${details ? "pp-page-before" : ""} mt-14 border-t border-border pt-10 sm:mt-20 sm:pt-16 book:!mt-10 book:!pt-6 print:mt-0 print:border-0 print:pt-0`} aria-labelledby="terms-title">
        {details && (
          <>
            <p className="lux-eyebrow">The details</p>
            <h2 id="terms-title" className="pp-left lux-display mt-3 text-[clamp(2.1rem,4.6vw,3.4rem)] text-foreground print:mt-1 print:text-[20pt]">
              {isFinal ? "Your price, step by step" : "What happens next"}
            </h2>
          </>
        )}

        {details && (
          <>
        <div className="mt-8 grid sm:mt-10 sm:grid-cols-2 sm:gap-x-8 sm:gap-y-12 lg:gap-x-12 book:!mt-6 book:!grid-cols-2 book:!gap-x-10 print:mt-4 print:grid-cols-2 print:gap-x-8 print:gap-y-5">
          <Part title="Price summary">
            <table className="pp-num mt-4 w-full print:mt-2 font-display text-[0.95rem] print:text-[9pt]">
              <tbody className="divide-y divide-border">
                {spec.areas.map((a) => (
                  <tr key={a.id}>
                    <td className="py-2.5 print:py-1 pr-4 text-foreground">
                      {roomName(a)}
                    </td>
                    <td className="py-2.5 print:py-1 text-right text-muted-foreground">{roomPrice(a.id)}</td>
                  </tr>
                ))}
                {extras.map((x) => (
                  <tr key={x.id}>
                    <td className="py-2.5 print:py-1 pr-4 text-foreground">{x.label}</td>
                    <td className="py-2.5 print:py-1 text-right text-muted-foreground">{money(x.price)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-foreground/70">
                  <td className="pt-3 pr-4 font-medium text-foreground">{isFinal ? "Your price" : hand ? "Your price" : "Estimate"}</td>
                  <td className={`pt-3 text-right font-lux leading-none text-foreground ${hand ? "text-[1.2rem] print:text-[11pt]" : "text-[1.5rem] sm:max-lg:whitespace-nowrap sm:max-lg:text-[1.25rem] print:text-[14pt]"}`}>
                    {isFinal ? money(final!.price) : hand ? "Priced by hand" : moneyRange(price.total.low, price.total.high)}
                  </td>
                </tr>
              </tfoot>
            </table>
            {!isFinal && (
              <p className="mt-3 font-display text-[0.95rem] text-muted-foreground print:text-[8pt]">
                {hand ? handPricedWords(spec) : `${list ? "Totals are rounded. " : ""}We check every size and send your final price within 1 business day.`}
              </p>
            )}
          </Part>

          <Part title="How payment works">
            <table className="pp-num mt-4 w-full print:mt-2 font-display text-[0.95rem] print:text-[9pt]">
              <tbody className="divide-y divide-border">
                {schedule.map((r) => (
                  <tr key={r.label}>
                    <td className="py-2.5 print:py-1 pr-3 align-top text-foreground">
                      {r.label}
                      <span className="block text-[0.88rem] text-muted-foreground print:text-[7.5pt]">{r.when}</span>
                    </td>
                    <td className={`py-2.5 print:py-1 text-right align-top text-muted-foreground ${isFinal ? "pr-3" : ""}`}>{r.pct}%</td>
                    {isFinal && <td className="py-2.5 print:py-1 text-right align-top text-foreground">{money(r.amount)}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
            {!isFinal && <p className="mt-3 font-display text-[0.95rem] text-muted-foreground print:text-[8pt]">The amounts come with your final price.</p>}
          </Part>

          <Part title="Included">
            <ul className="mt-4 grid gap-2 font-display text-[0.95rem] text-foreground/90 print:text-[9pt]">
              {included.map((t) => (
                <li key={t} className="flex gap-3">
                  <span aria-hidden="true" className="mt-[0.6em] h-1 w-1 shrink-0 rounded-full bg-primary" />
                  {t}
                </li>
              ))}
            </ul>
          </Part>

          <Part title="Not included">
            <ul className="mt-4 grid gap-2 font-display text-[0.95rem] text-muted-foreground print:text-[9pt]">
              {notIncluded.map((t) => (
                <li key={t} className="flex gap-3">
                  <span aria-hidden="true" className="mt-[0.6em] h-px w-2 shrink-0 bg-muted-foreground" />
                  {t}
                </li>
              ))}
            </ul>
          </Part>
        </div>

        <Part title="Good to know" className="max-sm:!border-t-0 sm:mt-12 book:max-sm:max-w-[calc(50%-20px)] print:mt-4">
          <ul className="mt-4 grid gap-2 book:sm:!grid-cols-2 book:!gap-x-10 font-display text-[0.95rem] text-muted-foreground print:text-[8.5pt]">
            <li>
              Prices come from the sizes {!typed ? "on your plans" : samples ? "on this page" : "you gave us"}. {sizeWords} If a size changes, the price changes with it.
            </li>
            {away && <li>{awayWords(spec.areas.map((a) => a.kind))}</li>}
            {how === "pickup" && <li>{PICKUP_WORDS}</li>}
            <li>Renderings show the look and the materials. Your built room follows the drawings you approve.</li>
            {isFinal && <li>This price holds for 30 days.</li>}
          </ul>
        </Part>
          </>
        )}

        <NextSteps isFinal={isFinal} hand={hand} how={how} away={away} typed={typed} ask={details ? ask : null} titleId={details ? undefined : "terms-title"} />

        {isFinal && (
          <div className="pp-avoid mt-14 hidden print:mt-6 print:block">
            <h3 className="font-display text-[0.72rem] uppercase tracking-[0.2em] text-primary">Acceptance</h3>
            <p className="mt-3 text-[9pt] text-foreground">
              Accepted at <span className="pp-num font-medium">{money(final!.price)}</span>, on the payment schedule above.
            </p>
            <div className="mt-10 grid grid-cols-2 gap-10 text-[8pt] text-muted-foreground">
              <div className="border-t border-foreground pt-1.5">Client, signature and date</div>
              <div className="border-t border-foreground pt-1.5">Green Cabinets NY, signature and date</div>
            </div>
          </div>
        )}
      </section>
    </article>
  );
}

function PriceStatus({ model, isFinal, plansOnly, ask }: { model: ProposalModel; isFinal: boolean; plansOnly: boolean; ask: Ask }) {
  const { price, final } = model;
  const hand = !isFinal && Boolean(price.handPriced);
  return (
    <div className="pp-avoid rounded-2xl border border-border bg-card p-6 sm:p-8 book:!col-start-2 book:!row-span-2 book:!row-start-1 book:!p-5 print:mt-6 print:rounded-md print:border-foreground/40 print:p-5">
      {isFinal ? (
        <>
          <p className="font-display text-[0.72rem] uppercase tracking-[0.2em] text-primary">Your price</p>
          <p className="pp-num mt-3 font-lux text-[clamp(3rem,7vw,4.4rem)] leading-none text-foreground book:!text-[3rem] print:text-[32pt]" data-testid="final-price">
            {money(final!.price)}
          </p>
          <p className="mt-3 font-display text-[0.92rem] text-muted-foreground print:text-[8.5pt]">
            {model.away
              ? `Design and building. Not included: installation, and delivery outside New York City. We tell you the delivery price before you pay anything.`
              : `${coversWords(handover(model.spec))}.${{ install: "", deliver: " Installation is not included.", pickup: " Delivery and installation are not included." }[handover(model.spec)]}`}
          </p>
          {(final!.credit || 0) > 0 && (
            <p className="pp-num mt-2 font-display text-[0.95rem] text-foreground print:text-[9pt]" data-testid="design-credit">
              Your {money(final!.credit!)} design fee comes off: you pay {money(final!.price - final!.credit!)}.
            </p>
          )}
          {final!.note && (
            <blockquote className="mt-6 border-l-2 border-primary pl-4 font-lux text-[1.2rem] italic leading-snug text-foreground/90 print:text-[11pt]">
              <p className="whitespace-pre-line">{final!.note}</p>
              <footer className="mt-2 font-display text-[0.78rem] not-italic tracking-wide text-muted-foreground">Green Cabinets</footer>
            </blockquote>
          )}
          <AskUs ask={ask} className="mt-7" />
        </>
      ) : hand ? (
        <>
          <p className="font-display text-[0.72rem] uppercase tracking-[0.2em] text-primary">Your price</p>
          <p className="mt-3 font-lux text-[clamp(2.1rem,5.4vw,3.6rem)] leading-[1.02] text-foreground book:!text-[clamp(1.55rem,4vw,2.1rem)] print:text-[24pt]" data-testid="hand-priced">
            {plansOnly ? "We have your plans" : "Priced by hand"}
          </p>
          <p className="mt-4 font-display text-[0.98rem] leading-relaxed text-foreground/90 print:text-[9pt]">{handPricedWords(model.spec)}</p>
          {model.away && <AwayNote />}
          <AskUs ask={ask} className="mt-7" />
        </>
      ) : (
        <>
          <p className="font-display text-[0.72rem] uppercase tracking-[0.2em] text-primary">Estimate</p>
          <p className="pp-num mt-3 font-lux text-[clamp(2.1rem,5.4vw,3.6rem)] leading-[1.02] text-foreground book:!text-[clamp(1.55rem,4vw,2.1rem)] print:text-[26pt]" data-testid="estimate-range">
            {money(price.total.low)} <span className="text-muted-foreground">to</span> {money(price.total.high)}
          </p>
          <p className="mt-4 flex items-center gap-2.5 font-display text-[0.95rem] text-foreground/90 print:text-[9pt]">
            <span aria-hidden="true" className="relative flex h-2 w-2 print:hidden">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-primary opacity-60 motion-reduce:animate-none" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-primary" />
            </span>
            Final price within 1 business day
          </p>
          <p className="mt-2 font-display text-[0.95rem] text-muted-foreground print:text-[8pt]">We look over every size first, so the price you get is one we stand behind.</p>
          {model.away && <AwayNote />}
          <AskUs ask={ask} className="mt-7" />
        </>
      )}
    </div>
  );
}

/** Under the price, before the final one. */
const AwayNote = () => (
  <p className="mt-3 font-display text-[0.95rem] text-foreground/90 print:text-[8pt]">
    Delivery only, outside New York City. We look at the distance and tell you the delivery price before you pay anything.
  </p>
);

function NextSteps({ isFinal, hand, how, away, typed, ask, titleId }: { isFinal: boolean; hand: boolean; how: Handover; away: boolean; typed: boolean; ask: Ask | null; titleId?: string }) {
  // On a page with nothing but these steps they are the section itself.
  const Title = titleId ? "h2" : "h3";
  const build = how === "install" ? "we build and install your cabinets." : "we build and deliver your cabinets.";
  const look: [string, string] = isFinal
    ? ["Look it over", "Share this page with your family or your contractor. Save it as a PDF any time."]
    : [typed ? "We check your sizes" : "We check your plans", `We look over every size and send your ${hand ? "" : "final "}price within 1 business day.`];
  const steps: Array<[string, string]> = away
    ? [
        look,
        ["We tell you the delivery price", "We look at the distance first. You pay nothing before you know it."],
        ["Approve and build", "You approve the final drawings and every size, and we build your cabinets and deliver them."],
      ]
    : how === "pickup"
      ? [
          look,
          ["Approve and build", "You approve the final drawings and every size, and we build your cabinets."],
          ["Pick it up", "In Brooklyn, by appointment. We tell you when it is ready and where to come."],
        ]
    : [
        look,
        isFinal
          ? ["Book your measure", "Call, text or email us. We measure every wall and bring the samples."]
          : ["Then we measure", "Once you have your price, we come to measure every wall and bring the samples."],
        ["Approve and build", isFinal ? `You approve the final drawings, pay the deposit, and ${build}` : `You approve the final drawings, and ${build}`],
      ];
  return (
    <div className="pp-avoid mt-10 rounded-2xl border border-border bg-card p-6 sm:mt-14 sm:p-10 book:!mt-8 book:!grid book:!grid-cols-2 book:!gap-x-10 book:!px-5 book:!py-6 print:mt-4 print:block print:rounded-none print:border-0 print:border-t print:p-0 print:pt-3">
      <Title id={titleId} className="font-lux text-[1.9rem] leading-tight text-foreground book:col-start-1 book:row-start-1 print:text-[13pt]">
        {titleId ? "What happens next" : "Next steps"}
      </Title>
      <ol className="mt-6 grid gap-6 sm:grid-cols-3 book:!col-start-2 book:!row-span-2 book:!row-start-1 book:!mt-0 book:!grid-cols-1 print:mt-2 print:grid-cols-3 print:gap-4">
        {steps.map(([t, d], i) => (
          <li key={t} className="pp-avoid">
            <p className="pp-num font-display text-sm text-primary">{String(i + 1).padStart(2, "0")}</p>
            <p className="mt-2 font-display text-[1rem] font-medium text-foreground book:!mt-0.5 print:text-[9.5pt]">{t}</p>
            <p className="mt-1 font-display text-[0.95rem] leading-relaxed text-muted-foreground print:text-[8pt]">{d}</p>
          </li>
        ))}
      </ol>
      {ask && <AskUs ask={ask} className="mt-8 book:!col-start-1 book:!row-start-2 book:!mt-5" />}
      <p className="mt-6 hidden font-display text-[8pt] text-muted-foreground print:mt-2 print:block">
        Text or call the office at {CONTACT.phoneText()}, or email {CONTACT.emailText()}.
      </p>
    </div>
  );
}
