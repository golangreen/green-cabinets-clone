// Price my plans: the customer's proposal document (screen and Save as PDF).
import type { CustomerPrice, ProjectSpec } from "@plans/types.ts";
import { hasCounter, resolveMaterials } from "@plans/catalog.ts";
import { CalendarCheck } from "lucide-react";
import { paymentSchedule } from "@plans/sell.ts";
import { SHOT_POSITION, areasSentence, copiesMark, customerExtras, customerRoomPrices, longDate, midOf, money, moneyRange, pictureFor, projectTypeWords, type PictureShape, type RoomImages } from "./ProposalFormat";
import { includedFor } from "./describe";
import { ProposalRoom } from "./ProposalRoom";
import { BrandMark, CONTACT, ContactButtons } from "./ProposalShell";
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
}

/** Small cover tiles aim lower than other pictures: vanities and closets sit low in the 3D frame. */
const TILE_POSITION = "50% 70%";

/** Shown instead of numbers when a job is priced by hand (customerPrice.handPriced). */
export const HAND_PRICED_WORDS = "We price projects this size by hand. You will hear from us within 1 business day.";

export function ProposalDocument({ model }: { model: ProposalModel }) {
  const { spec, price, final } = model;
  const isFinal = Boolean(final && final.price > 0);
  // Too big or too custom for an instant range: no numbers until the final price.
  const hand = !isFinal && Boolean(price.handPriced);
  const extras = customerExtras(spec);
  const extrasTotal = extras.reduce((s, x) => s + x.price, 0);
  // The same room prices the owner sees as "customer sees" on the review page.
  const roomPrices = customerRoomPrices(price, extrasTotal, isFinal ? final!.price : null);
  const roomPrice = (areaId: string) => roomPrices.get(areaId) || "";
  const totalMid = midOf(price.total);
  const install = spec.install !== false;
  const schedule = isFinal && final!.rows?.length ? final!.rows : paymentSchedule(model.role, isFinal ? final!.price : totalMid, install);
  const counters = spec.areas.filter((a) => hasCounter(a.kind)).map((a) => resolveMaterials(spec, a).counter);
  const anyCounter = counters.some((c) => c !== "none" && c !== "own");
  // The same list as the design step of the flow.
  const { notIncluded } = includedFor(install, !counters.length ? undefined : anyCounter ? "picked" : "none", spec.areas.map((a) => a.kind));
  const push = spec.areas.filter((a) => a.kind !== "paneling").map((a) => resolveMaterials(spec, a).hardware);
  const hardware = push.length && push.every((h) => h === "push") ? "push to open hardware" : "the handles you picked";
  const included = [
    "Design and drawings for your approval",
    "Your cabinets, built in the finish and door style you picked",
    `Hinges, drawer slides and ${hardware}`,
    ...(anyCounter ? ["Stone countertops from Raphael Stone, cut and installed"] : []),
    install ? "Delivery and installation" : "Delivery to your door",
  ];
  const heroes = spec.areas
    .map((a) => ({ name: a.name, hero: model.images[a.id]?.hero }))
    .filter((h): h is { name: string; hero: NonNullable<RoomImages["hero"]> } => Boolean(h.hero?.url));
  // Paper cover: one wide picture (the 21:9 banner capture when there is one).
  const cover = heroes[0] ? pictureFor(heroes[0].hero, "banner") : null;
  const date = longDate(isFinal ? final!.sentAt || model.createdAt : model.createdAt);
  const summary = areasSentence(spec.areas);
  const type = projectTypeWords(spec);

  return (
    <article className="mx-auto max-w-[1240px] px-4 pb-10 sm:px-6 lg:px-10 print:max-w-none print:px-0">
      {/* Cover */}
      <section className="pp-cover pp-page pt-10 sm:pt-16 print:pt-0">
        <div className="hidden items-end justify-between border-b-2 border-foreground pb-3 print:flex">
          <BrandMark size="lg" />
          <span className="pp-num text-right font-display text-[8pt] leading-relaxed text-muted-foreground">
            Custom cabinetry and millwork
            <br />
            Office {CONTACT.phoneText()} &middot; greencabinetsny.com
          </span>
        </div>

        <div className="grid gap-10 lg:grid-cols-[1.05fr_1fr] lg:items-end print:mt-6 print:block">
          <div>
            {(model.firstName || type) && (
              <p className="lux-eyebrow flex flex-wrap items-center gap-x-2.5">
                {model.firstName && <span>Prepared for {model.firstName}</span>}
                {model.firstName && type && <span aria-hidden="true">&middot;</span>}
                {type && <span data-testid="project-type">{type} project</span>}
              </p>
            )}
            <h1 className="lux-display mt-5 text-[clamp(3rem,8vw,5.6rem)] text-foreground print:mt-3 print:text-[34pt]">Your design</h1>
            <p className="lux-body mt-5 max-w-xl text-lg text-muted-foreground print:mt-2 print:text-[11pt]">
              {summary}
              {summary ? ". " : ""}
              <span className="pp-num whitespace-nowrap">{date}</span>
            </p>
          </div>

          <PriceStatus model={model} isFinal={isFinal} />
        </div>

        {/* Paper: one big picture on the cover. Screen: a few rooms at a glance (the first room's
            own picture follows right below, so a single picture is not repeated here). */}
        {cover && (
          <div className="mt-6 hidden overflow-hidden rounded-md border border-border print:block">
            <img src={cover.src} alt="" className="pp-cover-hero block aspect-[16/10] w-full object-cover" style={{ objectPosition: cover.exact ? "50% 50%" : SHOT_POSITION }} decoding="async" />
          </div>
        )}
        {heroes.length > 1 && (
          <div className={`mt-10 grid gap-3 sm:gap-4 print:hidden ${heroes.length === 2 ? "grid-cols-2" : "grid-cols-2 md:grid-cols-[1.6fr_1fr] md:grid-rows-2"}`}>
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
                  <figcaption className="absolute inset-x-0 bottom-0 flex h-1/4 items-end bg-gradient-to-t from-black/60 via-black/25 to-transparent px-3 pb-2 font-display text-[0.78rem] leading-tight tracking-wide text-white/95 sm:px-4 sm:pb-3 sm:text-[0.8rem]">
                    <span className="truncate">{h.name}</span>
                  </figcaption>
                </figure>
              );
            })}
          </div>
        )}

        <nav aria-label="Rooms in this design" className="mt-10 print:mt-4">
          <ol className="divide-y divide-border border-y border-border">
            {spec.areas.map((a, i) => (
              <li key={a.id}>
                <a href={`#room-${a.id}`} className="flex items-baseline justify-between gap-4 py-4 transition-colors hover:text-primary print:py-1.5">
                  <span className="flex min-w-0 items-baseline gap-4">
                    <span className="pp-num w-6 shrink-0 font-display text-xs text-muted-foreground">{String(i + 1).padStart(2, "0")}</span>
                    <span className="truncate font-lux text-[1.45rem] leading-tight text-foreground print:text-[12pt]">{a.name}</span>
                    {copiesMark(a) && <span className="pp-num shrink-0 font-display text-[0.9rem] text-muted-foreground print:text-[9pt]">{copiesMark(a)}</span>}
                  </span>
                  {roomPrice(a.id) && <span className="pp-num shrink-0 font-display text-[0.95rem] text-muted-foreground print:text-[9.5pt]">{roomPrice(a.id)}</span>}
                </a>
              </li>
            ))}
            {extras.map((x) => (
              <li key={x.id} className="flex items-baseline justify-between gap-4 py-4 print:py-1.5">
                <span className="flex min-w-0 items-baseline gap-4">
                  <span className="w-6 shrink-0 font-display text-xs text-muted-foreground">+</span>
                  <span className="truncate font-lux text-[1.45rem] leading-tight text-foreground print:text-[12pt]">{x.label}</span>
                </span>
                <span className="pp-num shrink-0 font-display text-[0.95rem] text-muted-foreground print:text-[9.5pt]">{money(x.price)}</span>
              </li>
            ))}
          </ol>
        </nav>
      </section>

      {/* Rooms */}
      <div className="mt-16 grid gap-16 sm:gap-20 print:mt-0 print:block">
        {spec.areas.map((a, i) => (
          <ProposalRoom
            key={a.id}
            index={i}
            area={a}
            spec={spec}
            priceLabel={isFinal ? "Price" : "Estimate"}
            price={roomPrice(a.id)}
            images={model.images[a.id] || { more: [] }}
          />
        ))}
      </div>

      {/* The customer's own plans, marked */}
      {model.planPages.length > 0 && (
        <section className="pp-page-before mt-20 border-t border-border pt-12 sm:pt-16 print:mt-0 print:border-0 print:pt-0" aria-labelledby="plans-title">
          <p className="lux-eyebrow">Your plans</p>
          <h2 id="plans-title" className="lux-display mt-3 text-[clamp(2.1rem,4.6vw,3.4rem)] text-foreground print:text-[24pt]">
            Where we found each room
          </h2>
          <p className="lux-body mt-3 max-w-2xl text-muted-foreground print:text-[9pt]">Every room we priced is marked and tagged on your own plan pages.</p>
          <div className={`mt-8 grid gap-6 print:mt-4 print:block ${model.planPages.length > 1 ? "md:grid-cols-2" : ""}`}>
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
      <section className="pp-page-before mt-20 border-t border-border pt-12 sm:pt-16 print:mt-0 print:border-0 print:pt-0" aria-labelledby="terms-title">
        <p className="lux-eyebrow">The details</p>
        <h2 id="terms-title" className="lux-display mt-3 text-[clamp(2.1rem,4.6vw,3.4rem)] text-foreground print:mt-1 print:text-[20pt]">
          {isFinal ? "Your price, step by step" : "What happens next"}
        </h2>

        <div className="mt-10 grid gap-12 lg:grid-cols-2 print:mt-4 print:grid-cols-2 print:gap-x-8 print:gap-y-5">
          <div className="pp-avoid">
            <h3 className="font-display text-[0.72rem] uppercase tracking-[0.2em] text-primary">Price summary</h3>
            <table className="pp-num mt-4 w-full font-display text-[0.95rem] print:text-[9pt]">
              <tbody className="divide-y divide-border">
                {spec.areas.map((a) => (
                  <tr key={a.id}>
                    <td className="py-2.5 pr-4 text-foreground">
                      {a.name}
                      {copiesMark(a) && <span className="ml-2 text-muted-foreground">{copiesMark(a)}</span>}
                    </td>
                    <td className="py-2.5 text-right text-muted-foreground">{roomPrice(a.id)}</td>
                  </tr>
                ))}
                {extras.map((x) => (
                  <tr key={x.id}>
                    <td className="py-2.5 pr-4 text-foreground">{x.label}</td>
                    <td className="py-2.5 text-right text-muted-foreground">{money(x.price)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-foreground/70">
                  <td className="pt-3 pr-4 font-medium text-foreground">{isFinal ? "Your price" : hand ? "Your price" : "Estimate"}</td>
                  <td className={`pt-3 text-right font-lux leading-none text-foreground ${hand ? "text-[1.2rem] print:text-[11pt]" : "text-[1.5rem] print:text-[14pt]"}`}>
                    {isFinal ? money(final!.price) : hand ? "Priced by hand" : moneyRange(price.total.low, price.total.high)}
                  </td>
                </tr>
              </tfoot>
            </table>
            {!isFinal && (
              <p className="mt-3 font-display text-[0.85rem] text-muted-foreground print:text-[8pt]">
                {hand ? HAND_PRICED_WORDS : "We check every size on your plans and send your final price within 1 business day."}
              </p>
            )}
          </div>

          <div className="pp-avoid">
            <h3 className="font-display text-[0.72rem] uppercase tracking-[0.2em] text-primary">How payment works</h3>
            <table className="pp-num mt-4 w-full font-display text-[0.95rem] print:text-[9pt]">
              <tbody className="divide-y divide-border">
                {schedule.map((r) => (
                  <tr key={r.label}>
                    <td className="py-2.5 pr-3 align-top text-foreground">
                      {r.label}
                      <span className="block text-[0.82rem] text-muted-foreground print:text-[7.5pt]">{r.when}</span>
                    </td>
                    <td className={`py-2.5 text-right align-top text-muted-foreground ${isFinal ? "pr-3" : ""}`}>{r.pct}%</td>
                    {isFinal && <td className="py-2.5 text-right align-top text-foreground">{money(r.amount)}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
            {!isFinal && <p className="mt-3 font-display text-[0.85rem] text-muted-foreground print:text-[8pt]">The amounts come with your final price.</p>}
          </div>

          <div className="pp-avoid">
            <h3 className="font-display text-[0.72rem] uppercase tracking-[0.2em] text-primary">Included</h3>
            <ul className="mt-4 grid gap-2 font-display text-[0.95rem] text-foreground/90 print:text-[9pt]">
              {included.map((t) => (
                <li key={t} className="flex gap-3">
                  <span aria-hidden="true" className="mt-[0.6em] h-1 w-1 shrink-0 rounded-full bg-primary" />
                  {t}
                </li>
              ))}
            </ul>
          </div>

          <div className="pp-avoid">
            <h3 className="font-display text-[0.72rem] uppercase tracking-[0.2em] text-primary">Not included</h3>
            <ul className="mt-4 grid gap-2 font-display text-[0.95rem] text-muted-foreground print:text-[9pt]">
              {notIncluded.map((t) => (
                <li key={t} className="flex gap-3">
                  <span aria-hidden="true" className="mt-[0.6em] h-px w-2 shrink-0 bg-muted-foreground" />
                  {t}
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="pp-avoid mt-12 print:mt-4">
          <h3 className="font-display text-[0.72rem] uppercase tracking-[0.2em] text-primary">Good to know</h3>
          <ul className="mt-4 grid gap-2 font-display text-[0.92rem] text-muted-foreground print:text-[8.5pt]">
            <li>Prices come from the sizes on your plans. We confirm every size when we measure, and if a size changes, the price changes with it.</li>
            <li>Renderings show the look and the materials. Your built room follows the drawings you approve.</li>
            {isFinal && <li>This price holds for 30 days.</li>}
          </ul>
        </div>

        <NextSteps isFinal={isFinal} hand={hand} install={install} />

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

/** The real next step after the price: book the measure. Brass, the page's one primary action. */
function BookMeasure() {
  return (
    <div className="pp-noprint mt-7">
      <a href={CONTACT.smsMeasure()} className="lux-btn w-full sm:w-auto">
        <CalendarCheck className="h-4 w-4" aria-hidden="true" /> Book your measure
      </a>
      <p className="mt-3 font-display text-[0.85rem] text-muted-foreground">
        Text us, or reply to our email. We bring the samples.
      </p>
    </div>
  );
}

function PriceStatus({ model, isFinal }: { model: ProposalModel; isFinal: boolean }) {
  const { price, final } = model;
  const hand = !isFinal && Boolean(price.handPriced);
  return (
    <div className="pp-avoid rounded-2xl border border-border bg-card p-6 sm:p-8 print:mt-6 print:rounded-md print:border-foreground/40 print:p-5">
      {isFinal ? (
        <>
          <p className="font-display text-[0.72rem] uppercase tracking-[0.2em] text-primary">Your price</p>
          <p className="pp-num mt-3 font-lux text-[clamp(3rem,7vw,4.4rem)] leading-none text-foreground print:text-[32pt]" data-testid="final-price">
            {money(final!.price)}
          </p>
          <p className="mt-3 font-display text-[0.92rem] text-muted-foreground print:text-[8.5pt]">
            {model.spec.install === false ? "Design, building and delivery. Installation is not included." : "Design, building, delivery and installation."}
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
          <BookMeasure />
        </>
      ) : hand ? (
        <>
          <p className="font-display text-[0.72rem] uppercase tracking-[0.2em] text-primary">Your price</p>
          <p className="mt-3 font-lux text-[clamp(2.4rem,5.4vw,3.6rem)] leading-[1.02] text-foreground print:text-[24pt]" data-testid="hand-priced">
            Priced by hand
          </p>
          <p className="mt-4 font-display text-[0.98rem] leading-relaxed text-foreground/90 print:text-[9pt]">{HAND_PRICED_WORDS}</p>
          <BookMeasure />
        </>
      ) : (
        <>
          <p className="font-display text-[0.72rem] uppercase tracking-[0.2em] text-primary">Estimate</p>
          <p className="pp-num mt-3 font-lux text-[clamp(2.4rem,5.4vw,3.6rem)] leading-[1.02] text-foreground print:text-[26pt]" data-testid="estimate-range">
            {money(price.total.low)} <span className="text-muted-foreground">to</span> {money(price.total.high)}
          </p>
          <p className="mt-4 flex items-center gap-2.5 font-display text-[0.95rem] text-foreground/90 print:text-[9pt]">
            <span aria-hidden="true" className="relative flex h-2 w-2 print:hidden">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-primary opacity-60 motion-reduce:animate-none" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-primary" />
            </span>
            Final price within 1 business day
          </p>
          <p className="mt-2 font-display text-[0.88rem] text-muted-foreground print:text-[8pt]">We look over every size on your plans first, so the price you get is one we stand behind.</p>
          <BookMeasure />
        </>
      )}
    </div>
  );
}

function NextSteps({ isFinal, hand, install = true }: { isFinal: boolean; hand: boolean; install?: boolean }) {
  const build = install ? "we build and install your cabinets." : "we build and deliver your cabinets.";
  const steps = isFinal
    ? [
        ["Look it over", "Share this page with your family or your contractor. Save it as a PDF any time."],
        ["Book your measure", "Reply to the email or text us. We measure every wall and bring the samples."],
        ["Approve and build", `You approve the final drawings, pay the deposit, and ${build}`],
      ]
    : [
        ["We check your plans", hand ? "We look over every size and send your price within 1 business day." : "We look over every size and send your final price within 1 business day."],
        ["Book your measure", "Reply to the email or text us to book a measure. We bring the samples."],
        ["Approve and build", `You approve the final drawings, and ${build}`],
      ];
  return (
    <div className="pp-avoid mt-14 rounded-2xl border border-border bg-card p-6 sm:p-10 print:mt-4 print:rounded-none print:border-0 print:border-t print:p-0 print:pt-3">
      <h3 className="font-lux text-[1.9rem] leading-tight text-foreground print:text-[13pt]">Next steps</h3>
      <ol className="mt-6 grid gap-6 sm:grid-cols-3 print:mt-2 print:grid-cols-3 print:gap-4">
        {steps.map(([t, d], i) => (
          <li key={t} className="pp-avoid">
            <p className="pp-num font-display text-xs text-primary">{String(i + 1).padStart(2, "0")}</p>
            <p className="mt-2 font-display text-[1rem] font-medium text-foreground print:text-[9.5pt]">{t}</p>
            <p className="mt-1 font-display text-[0.9rem] leading-relaxed text-muted-foreground print:text-[8pt]">{d}</p>
          </li>
        ))}
      </ol>
      <div className="pp-noprint mt-8">
        <ContactButtons />
      </div>
      <p className="mt-6 hidden font-display text-[8pt] text-muted-foreground print:mt-2 print:block">
        Text or call the office at {CONTACT.phoneText()}, or email {CONTACT.emailText()}.
      </p>
    </div>
  );
}
