// Step 5: the quote. Name, email, borough, send. The design goes along by itself.
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { AlertCircle, Check } from "lucide-react";
import { Link } from "react-router-dom";
import { cn } from "@/lib/utils";
import { useSpamGuard } from "@/lib/spamGuard";
import { finishOf, tileOf } from "@/lib/vanity/catalog";
import { boroughOf } from "@/lib/vanity/delivery";
import { dollars, priceOf } from "@/lib/vanity/price";
import { checks } from "@/lib/vanity/sheet";
import { toQuery } from "@/lib/vanity/link";
import photo1 from "@/assets/gallery/bathroom-floating-wood-vanity-marble-tub.jpg";
import photo2 from "@/assets/gallery/contemporary-bathroom-wood-vanity-double-sink.webp";
import photo3 from "@/assets/gallery/modern-bathroom-floating-wood-vanity.jpeg";
import { AWAY, BOROUGHS, WHEN, awayPlace, check, deliveryWords, didYouMean, useContact, wantsFor, type Contact, type ContactErrors } from "./contact";
import { Photo, Pills, StepTitle, toStepTop, useRadioKeys } from "./parts";
import { sendQuote } from "./send";
import type { StageHandle } from "./Stage";
import { designLink, useVanity } from "./store";
import { PriceBar, copyDesignLink } from "./VanityDesigner";
import { short } from "./words";

const INPUT = "h-[52px] w-full rounded-xl border bg-white/[0.04] px-4 font-display text-base text-ivory placeholder:text-ivory/50 focus:border-brass focus:outline-none";

function Field({ id, label, hint, error, children }: { id: string; label: string; hint?: ReactNode; error?: string; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block font-display text-[0.98rem] font-medium text-ivory">
        {label}
      </label>
      {children}
      <Problem id={`${id}-error`} text={error} />
      {hint && !error && <p className="mt-1.5 font-display text-[0.9rem] text-ivory/70">{hint}</p>}
    </div>
  );
}

function Problem({ id, text }: { id: string; text?: string }) {
  return text ? (
    <p id={id} className="mt-1.5 flex items-start gap-1.5 font-display text-[0.92rem] leading-snug text-[#EFA98C]">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      {text}
    </p>
  ) : null;
}

const offline = () => navigator.onLine === false;

type State = "idle" | "sending" | "slow" | "offline" | "failed";

export default function QuoteStep({ stage, onPrice, onChange }: { stage: RefObject<StageHandle>; onPrice: () => void; onChange: () => void }) {
  const design = useVanity((s) => s.design);
  const sent = useVanity((s) => s.sent);
  const setSent = useVanity((s) => s.setSent);
  const contact = useContact((s) => s.contact);
  const setContact = useContact((s) => s.setContact);
  const [errors, setErrors] = useState<ContactErrors>({});
  const [state, setState] = useState<State>("idle");
  const [fails, setFails] = useState(0);
  const [words, setWords] = useState("");
  const [copied, setCopied] = useState(true);
  const [picture, setPicture] = useState<{ blob: Blob; url: string } | null>(null);
  const { getGuard, honeypotProps } = useSpamGuard({ fromPageLoad: true });
  const shot = useRef<Promise<Blob | null> | null>(null);
  // The bar comes back a moment after the last field is left, never under the finger that left it.
  const [typing, setTyping] = useState(false);
  const back = useRef(0);
  useEffect(() => () => window.clearTimeout(back.current), []);
  // this step loads a moment later than the others: the reader still starts at its title
  useEffect(() => document.querySelector<HTMLElement>(".vd-body h2")?.focus({ preventScroll: true }), []);
  // back online: the "you are offline" line goes away by itself
  useEffect(() => {
    const online = () => setState((s) => (s === "offline" ? "idle" : s));
    window.addEventListener("online", online);
    return () => window.removeEventListener("online", online);
  }, []);
  const busy = state === "sending" || state === "slow";
  const price = priceOf(design);
  const f = finishOf(design.finish);
  const notes = checks(design);
  // the way out when sending fails twice still brings the design along
  const mail = `mailto:orders@greencabinetsny.com?subject=${encodeURIComponent("My vanity design")}&body=${encodeURIComponent(`${short(design).join("\n")}\n\n${designLink(design)}\n\n`)}`;

  // one picture of the design as it is now, for the card here and for the emails
  const key = toQuery(design);
  useEffect(() => {
    let gone = false;
    let url = "";
    const p = (shot.current = stage.current?.picture(1440, 960) ?? Promise.resolve(null));
    p.then((blob) => {
      if (gone || !blob) return;
      url = URL.createObjectURL(blob);
      setPicture({ blob, url });
    });
    return () => {
      gone = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [key, stage]);

  const first = (e: ContactErrors) => (["name", "email", "phone", "borough", "zip"] as const).find((k) => e[k]);
  const edit = (p: Partial<Contact>) => {
    setContact(p);
    const k = Object.keys(p)[0] as keyof ContactErrors;
    if (errors[k]) setErrors({ ...errors, [k]: undefined });
  };
  const leave = (k: keyof ContactErrors) => () => {
    // a wrong email is said as soon as the field is left, an empty one only when sending
    if (contact[k].trim()) setErrors({ ...errors, [k]: check(contact)[k] });
  };
  const jump = (id: string) => (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    document.getElementById(id)?.focus();
  };

  const send = async () => {
    if (busy) return;
    const e = check(contact);
    setErrors(e);
    const bad = first(e);
    if (bad) {
      const el = document.getElementById(bad === "borough" ? "vd-borough-0" : `vd-${bad}`);
      el?.focus({ preventScroll: true });
      el?.scrollIntoView({ block: "center", behavior: "smooth" });
      return;
    }
    if (offline()) return setState("offline");
    setState("sending");
    const slow = window.setTimeout(() => setState("slow"), 8000);
    try {
      setCopied(await sendQuote({ design, contact, picture: (await shot.current) ?? null, guard: getGuard() }));
      setSent(true);
      setState("idle");
      setFails(0);
      toStepTop();
    } catch (err) {
      setWords((err as Error).name === "Error" ? (err as Error).message : "");
      setState(offline() ? "offline" : "failed");
      setFails((n) => n + 1);
    } finally {
      window.clearTimeout(slow);
    }
  };

  const borough = useRadioKeys([...BOROUGHS, AWAY] as string[], contact.borough, (b) => edit({ borough: b }));
  const away = contact.borough === AWAY;
  const wants = wantsFor(design, away);
  const place = awayPlace(contact);
  const delivery = place && deliveryWords(design, place);
  const near = away ? boroughOf(contact.zip.trim()) : null;

  if (sent) return <Thanks contact={contact} copied={copied} picture={picture?.url} onChange={onChange} />;

  const described = (k: keyof ContactErrors) => ({ "aria-invalid": errors[k] ? true : undefined, "aria-describedby": errors[k] ? `vd-${k}-error` : undefined });
  const typo = didYouMean(contact.email);
  return (
    <form
      noValidate
      className="flex flex-1 flex-col"
      onFocus={(e) => {
        window.clearTimeout(back.current);
        if (/^(INPUT|TEXTAREA)$/.test((e.target as HTMLElement).tagName)) setTyping(true);
        else back.current = window.setTimeout(() => setTyping(false), 350);
      }}
      onBlur={() => {
        window.clearTimeout(back.current);
        back.current = window.setTimeout(() => setTyping(false), 350);
      }}
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      <div className="vd-body">
        <div className="plan-step mx-auto max-w-[720px] px-4 pb-8 pt-5 md:px-6 lg:px-8 lg:pt-8">
          <StepTitle keep title="Get your quote" hint="Free. Nothing to pay now. We reply within 1 business day." />
          <div className="flex gap-4 rounded-2xl border border-white/12 p-3">
            <div className="relative w-[38%] max-w-[190px] shrink-0 self-start overflow-hidden rounded-xl bg-[#CFC8BC]">
              {picture ? <img src={picture.url} alt="Your vanity" className="aspect-[3/2] w-full object-cover" /> : <Photo src={f && tileOf(f)} hex={f?.hex ?? "#C9B79C"} className="aspect-[3/2] w-full" />}
            </div>
            <div className="min-w-0 flex-1 font-display">
              <ul className="space-y-0.5 text-[0.92rem] leading-snug text-ivory/85">
                {short(design).map((v) => (
                  <li key={v}>{v}</li>
                ))}
              </ul>
              <button type="button" onClick={onChange} className="plan-press min-h-[44px] text-[0.95rem] text-brass underline underline-offset-4">
                Change
              </button>
            </div>
          </div>

          {notes.length > 0 && (
            <div className="mt-4 rounded-2xl bg-white/[0.04] px-4 py-3 font-display text-[0.92rem] leading-snug text-ivory/85">
              <p className="mb-1 font-medium text-ivory">Good to know</p>
              <ul className="list-disc space-y-1 pl-5">
                {notes.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="mt-5">
            <div className="grid grid-cols-3 gap-2">
              {[photo1, photo2, photo3].map((src) => (
                <img key={src} src={src} alt="A bathroom vanity from our work" decoding="async" className="aspect-[3/2] w-full rounded-xl object-cover" />
              ))}
            </div>
            <p className="mt-2.5 font-display text-[0.92rem] leading-snug text-ivory/80">{away ? "Our work. We check every size with you before we build. Insured. Since 2009." : "Our work. We measure first and bring real samples. Insured. Since 2009. 4 to 6 weeks from approved drawings to install."}</p>
          </div>

          <div className="mt-6 space-y-5">
            <Field id="vd-name" label="Your name" error={errors.name}>
              <input id="vd-name" name="name" autoComplete="name" enterKeyHint="next" maxLength={100} value={contact.name} onChange={(e) => edit({ name: e.target.value })} onKeyDown={jump("vd-email")} {...described("name")} className={cn(INPUT, errors.name ? "border-[#EFA98C]" : "border-white/20")} />
            </Field>
            <Field
              id="vd-email"
              label="Email"
              error={errors.email}
              hint={
                typo ? (
                  <button type="button" className="plan-press min-h-[44px] text-left text-brass underline underline-offset-4" onClick={() => edit({ email: typo })}>
                    Did you mean {typo}?
                  </button>
                ) : (
                  "We send your design here now, and your full quote within 1 business day."
                )
              }
            >
              <input id="vd-email" name="email" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" enterKeyHint="next" maxLength={255} value={contact.email} onChange={(e) => edit({ email: e.target.value })} onBlur={leave("email")} onKeyDown={jump("vd-phone")} {...described("email")} className={cn(INPUT, errors.email ? "border-[#EFA98C]" : "border-white/20")} />
            </Field>
            <Field id="vd-phone" label="Phone (optional)" error={errors.phone} hint={away ? "Only if you want us to call about your vanity." : "We text you to set the measure visit."}>
              <input id="vd-phone" name="tel" type="tel" inputMode="tel" autoComplete="tel" enterKeyHint="done" maxLength={30} value={contact.phone} onChange={(e) => edit({ phone: e.target.value })} onBlur={leave("phone")} onKeyDown={jump("vd-borough-0")} {...described("phone")} className={cn(INPUT, errors.phone ? "border-[#EFA98C]" : "border-white/20")} />
            </Field>
            <div>
              <p id="vd-where" className="mb-2 font-display text-[0.98rem] font-medium text-ivory">
                Where is the bathroom?
              </p>
              <div role="radiogroup" aria-labelledby="vd-where" {...described("borough")} className="grid grid-cols-2 gap-2">
                {BOROUGHS.map((b, i) => (
                  <button key={b} id={`vd-borough-${i}`} type="button" {...borough(i)} className={cn("plan-press min-h-[52px] rounded-xl border-2 px-3 font-display text-[0.98rem]", contact.borough === b ? "border-brass bg-[#1F1C19] text-ivory" : "border-white/15 text-ivory/90 hover:border-white/35")}>
                    {b}
                  </button>
                ))}
                <button
                  id={`vd-borough-${BOROUGHS.length}`}
                  type="button"
                  {...borough(BOROUGHS.length)}
                  className={cn("plan-press col-span-2 min-h-[60px] rounded-xl border-2 px-3 py-2 font-display text-[0.98rem] leading-tight", away ? "border-brass bg-[#1F1C19] text-ivory" : "border-white/15 text-ivory/90 hover:border-white/35")}
                >
                  {AWAY}
                  <span className="mt-0.5 block text-[0.88rem] text-ivory/70">We deliver it. Your own installer puts it in.</span>
                </button>
              </div>
              <Problem id="vd-borough-error" text={errors.borough} />
              {away && (
                <div className="mt-4">
                  <Field
                    id="vd-zip"
                    label="Your ZIP code"
                    error={errors.zip}
                    hint={
                      near ? (
                        <button type="button" className="plan-press min-h-[44px] text-left text-brass underline underline-offset-4" onClick={() => edit({ borough: near })}>
                          That is in {near}. We install there. Change it?
                        </button>
                      ) : delivery ? (
                        <span role="status" className="text-[1rem] text-ivory">
                          Delivery to {place.name}: <span className="plan-figures font-medium">{delivery.words}</span>.
                          {delivery.price !== null && (
                            <span className="block">
                              With your {design.piece === "cabinet" ? "mirror cabinet" : design.piece === "set" ? "vanity and mirror" : "vanity"}: <span className="plan-figures font-medium">{dollars(price.total + delivery.price)}</span>.
                            </span>
                          )}
                        </span>
                      ) : (
                        "You see the delivery price here."
                      )
                    }
                  >
                    <input id="vd-zip" name="zip" inputMode="numeric" autoComplete="postal-code" enterKeyHint="done" maxLength={5} value={contact.zip} onChange={(e) => edit({ zip: e.target.value.replace(/\D/g, "") })} onBlur={leave("zip")} {...described("zip")} className={cn(INPUT, "max-w-[11rem]", errors.zip ? "border-[#EFA98C]" : "border-white/20")} />
                  </Field>
                </div>
              )}
            </div>
            {wants.length > 0 && (
              <div>
                <p id="vd-wants" className="mb-2 font-display text-[0.98rem] font-medium text-ivory">
                  Also price these for me
                </p>
                <div role="group" aria-labelledby="vd-wants" className="grid grid-cols-2 gap-2">
                  {wants.map((w) => {
                    const on = contact.wants.includes(w.id);
                    return (
                      <button
                        key={w.id}
                        type="button"
                        role="checkbox"
                        aria-checked={on}
                        onClick={() => edit({ wants: on ? contact.wants.filter((x) => x !== w.id) : [...contact.wants, w.id] })}
                        className={cn("plan-press flex min-h-[52px] items-center gap-2.5 rounded-xl border-2 px-3 text-left font-display text-[0.95rem] leading-tight", on ? "border-brass bg-[#1F1C19] text-ivory" : "border-white/15 text-ivory/90 hover:border-white/35")}
                      >
                        <span aria-hidden="true" className={cn("flex h-6 w-6 shrink-0 items-center justify-center rounded-md border-2", on ? "border-brass bg-brass text-ink" : "border-white/35")}>
                          {on && <Check className="h-4 w-4" strokeWidth={3} />}
                        </span>
                        {w.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            <Pills label="When do you need it? (optional)" value={contact.when} options={WHEN.map((w) => ({ value: w, name: w }))} onPick={(when) => edit({ when: when as Contact["when"] })} />
            <Field id="vd-notes" label="Anything else? (optional)">
              <textarea id="vd-notes" name="notes" rows={3} maxLength={2000} value={contact.notes} onChange={(e) => edit({ notes: e.target.value })} className="w-full rounded-xl border border-white/20 bg-white/[0.04] px-4 py-3 font-display text-base leading-snug text-ivory focus:border-brass focus:outline-none" />
            </Field>
            <input {...honeypotProps} />
          </div>

        </div>
      </div>

      <div className="vd-bar border-t border-white/10 bg-[#161412]" data-typing={typing || undefined}>
        <div role="status">
          {(state === "offline" || state === "failed" || state === "slow") && (
            <p className="mx-auto max-w-[720px] px-4 pt-3 font-display text-[0.95rem] leading-snug text-ivory md:px-6 lg:px-8">
              {state === "slow" && "Still sending. Please keep this page open."}
              {state === "offline" && "You are offline. Your design is saved here. Tap Send when you are back online."}
              {state === "failed" && (words || "It did not send. Nothing is lost. Please try again.")}
              {state === "failed" && fails > 1 && !words.includes("orders@") && (
                <>
                  {" "}
                  Or email us at{" "}
                  <a className="text-brass underline underline-offset-4" href={mail}>
                    orders@greencabinetsny.com
                  </a>
                </>
              )}
            </p>
          )}
        </div>
        <PriceBar total={dollars(price.total)} onPrice={onPrice}>
          <button type="submit" aria-disabled={busy} className={cn("lux-btn !min-h-[52px] !px-6 max-[359px]:!px-4", busy && "opacity-70")}>
            {busy ? "Sending..." : state === "failed" ? "Try again" : "Send my design"}
          </button>
        </PriceBar>
      </div>
    </form>
  );
}

function Thanks({ contact, copied, picture, onChange }: { contact: Contact; copied: boolean; picture?: string; onChange: () => void }) {
  const setSent = useVanity((s) => s.setSent);
  const steps = [
    copied ? (
      <>
        A copy is on its way to <span className="font-medium text-ivory [overflow-wrap:anywhere]">{contact.email.trim()}</span>
      </>
    ) : (
      "We got your design, with the picture and the sizes."
    ),
    "We check your size and price the rest.",
    "You get your full quote within 1 business day.",
  ];
  return (
    <div className="vd-body">
      <div className="plan-step mx-auto max-w-[720px] px-4 pb-10 pt-6 md:px-6 lg:px-8 lg:pt-10">
        <StepTitle title={`Thank you, ${contact.name.trim().split(/\s+/)[0]}.`} hint="We have your design." />
        {picture && <img src={picture} alt="Your vanity" className="aspect-[3/2] w-full rounded-2xl object-cover" />}
        <ol className="mt-6 space-y-3.5">
          {steps.map((s, i) => (
            <li key={i} className="flex gap-3.5 font-display text-[1rem] leading-snug text-ivory/85">
              <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-brass/70 text-brass">
                {i + 1}
              </span>
              <span className="pt-1">{s}</span>
            </li>
          ))}
        </ol>
        <p className="mt-5 font-display text-[0.95rem] leading-snug text-ivory/85">
          {copied ? "Have a photo of your bathroom? Reply to the email with it. It helps us price the rest. No email? Look in your spam folder." : "Have a photo of your bathroom? Send it to orders@greencabinetsny.com. It helps us price the rest."}
        </p>
        <p className="mt-2 font-display text-[0.95rem] text-ivory/85">
          Questions? Call the office:{" "}
          <a href="tel:+17188045488" className="inline-flex min-h-[44px] items-center whitespace-nowrap text-brass underline underline-offset-4">
            (718) 804-5488
          </a>
        </p>
        <div className="mt-7 grid gap-3">
          <button type="button" className="lux-btn w-full" onClick={() => void copyDesignLink()}>
            Copy my design link
          </button>
          <button
            type="button"
            className="lux-btn-ghost w-full"
            onClick={() => {
              setSent(false);
              onChange();
            }}
          >
            Change my design
          </button>
          <Link to="/gallery?category=vanities" className="flex min-h-[48px] items-center justify-center font-display text-[0.98rem] text-ivory/85 underline underline-offset-4">
            See our work
          </Link>
        </div>
      </div>
    </div>
  );
}
