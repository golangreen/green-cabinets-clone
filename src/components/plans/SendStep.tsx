// Step 5: who you are, then a calm progress dialog while everything is sent.
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Check, Loader2, Paperclip } from "lucide-react";
import { useSpamGuard } from "@/lib/spamGuard";
import { handover, PICKUP_WORDS } from "@plans/area.ts";
import type { Area, CustomerPrice, ProjectSpec } from "@plans/types.ts";
import { resolveMaterials } from "@plans/catalog.ts";
import { isHandOnly, missingPlanFiles, usePlanFiles, usePlanFlow, type ContactDraft, type Place, type Role, type Timing } from "@/lib/plans/store";
import { cn } from "@/lib/utils";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { addressProblem, awayWords, emailSuggestion, isOurZip, outsideArea, OUTSIDE_WORDS, zipOf, zipProblem } from "./contact";
import { PHOTO_AI_WORDS, PRIVACY_CONTACT_FREE, PRIVACY_WORDS, PRIVACY_WORDS_FREE, PRIVACY_WORDS_NO_AI } from "./describe";
import { FIELD, fieldEdge } from "./fields";
import { useReading } from "./reading";
import { HAND_ONLY_TITLE, PriceLine } from "./PriceLine";
import { ReAddPlans } from "./ReAddPlans";
import { useRoomShots } from "./captures";
import { SampleSizes } from "./SampleSizes";
import { usePrice } from "./price";
import { LIMIT_WORDS, PaymentNeededError, isAway, prepareDesign, sendDesign, type SendProgress, type SendStage } from "./submit";
import { usePayFlow } from "./PaySheet";
import { ActionBar, BackButton, ChoiceGroup, DIALOG, DIALOG_BODY, Note, StepHeading } from "./ui";
import { ORDERS_EMAIL, PhoneLink, roomName, withEmailLink } from "./words";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

type Box = "name" | "email" | "address" | "zip";
type Errors = Partial<Record<Box, string>>;
const BOXES: Box[] = ["name", "email", "address", "zip"];

export function validateContact(c: ContactDraft): Errors {
  const e: Errors = {};
  if (!c.name.trim()) e.name = "Please add your name.";
  if (!EMAIL_RE.test(c.email.trim())) e.email = c.email.trim() ? "That email looks off. Please check it." : "Please add your email, so we can send your price.";
  const where = c.place === "away" ? zipProblem(c.zip) : addressProblem(c.address);
  if (where) e[c.place === "away" ? "zip" : "address"] = where;
  return e;
}

export { ORDERS_EMAIL };

/** Plain words for the server's limit codes, always with a way to reach us now. */
const CODE_WORDS: Record<string, string> = {
  "too-many-tries": LIMIT_WORDS.hour,
  "busy-today": `We have had a lot of designs today. Please try again tomorrow, or email your plans to ${ORDERS_EMAIL}. Nothing is lost.`,
  "upload-refused": "Some files could not be added to your design. Please press Try again to send it fresh. Nothing is lost.",
  "no-plans": "Your plans did not reach us. Please add them again and press Try again, or tell us about at least one room. Nothing is lost.",
  "test-mode": "This is a test design, so it was not sent to us.",
};

/** Words for a send that did not go through (never codes or tech words). */
export function sendErrorWords(err: unknown): string {
  const e = err as { message?: unknown; status?: unknown; code?: unknown } | null;
  const code = e && typeof e.code === "string" ? e.code : "";
  const msg = e && typeof e.message === "string" ? e.message : "";
  // A limit the server explains itself (this internet connection, today or this hour), with our email.
  if (code === "too-many-tries" && msg.includes(ORDERS_EMAIL)) return /nothing is lost/i.test(msg) ? msg : `${msg.trim()} Nothing is lost.`;
  if (code && CODE_WORDS[code]) return CODE_WORDS[code];
  const status = e && typeof e.status === "number" ? e.status : 0;
  const plain = msg && !/not ready|undefined|TypeError|exception|\b[a-z]+_[a-z_]+\b|^error\b|\{|\}/i.test(msg);
  if (status === 429) return CODE_WORDS["too-many-tries"];
  if (plain) return msg;
  return "Something stopped us from sending. Please check your connection and try again. Nothing is lost.";
}

/** Any way to reach the person saved on this device (a shared computer shows "Not you?"). */
export function hasSavedDetails(c: ContactDraft): boolean {
  return Boolean(c.name.trim() || c.email.trim() || c.phone.trim() || c.address.trim() || c.zip.trim() || c.notes.trim());
}

export function SendStep({ focus }: { focus: boolean }) {
  const contact = usePlanFlow((s) => s.contact);
  const setContact = usePlanFlow((s) => s.setContact);
  const spec = usePlanFlow((s) => s.spec);
  const goTo = usePlanFlow((s) => s.goTo);
  const setSent = usePlanFlow((s) => s.setSent);
  const startedAt = usePlanFlow((s) => s.startedAt);
  const notes = usePlanFlow((s) => s.planFiles);
  const files = usePlanFiles((s) => s.files);
  const restored = usePlanFiles((s) => s.restored);
  const handOnly = isHandOnly({ spec });
  // Say that Google's AI read the plans only when their pages really went there.
  const freeNow = useReading((s) => s.free);
  const readerSaw = usePlanFlow((s) => s.readerSaw);
  const readBefore = spec.source?.read === "ai" || spec.source?.read === "partial";
  const seen = readerSaw || (readBefore ? (freeNow ? "free" : "paid") : "");
  const missing = restored ? missingPlanFiles(notes, files) : [];
  const { price, failed: priceFailed, retry } = usePrice(spec);
  // The wait counts from when the person started the flow (or loaded the page), so
  // someone whose details were remembered can press Send right away.
  const { getGuard, honeypotProps } = useSpamGuard({ since: startedAt, fromPageLoad: true });
  // A red line shows for the boxes the person left (or sent) with a problem, and only while the
  // problem is still there: fixing a box clears its line at once.
  const wrong = validateContact(contact);
  const [asked, setAsked] = useState<Partial<Record<Box, boolean>>>({});
  const errors: Errors = Object.fromEntries(BOXES.filter((k) => asked[k] && wrong[k]).map((k) => [k, wrong[k]]));
  const tried = useRef(false);
  const leaving = useRef<number>();
  const justLeft = useRef(new Set<Box>());
  useEffect(() => () => window.clearTimeout(leaving.current), []);
  /** A moment after leaving a box, so a new line never moves the button a finger is on. */
  const left = (k: Box) => {
    window.clearTimeout(leaving.current);
    // Two quick Tabs leave two boxes: both are looked at.
    justLeft.current.add(k);
    leaving.current = window.setTimeout(() => {
      const c = usePlanFlow.getState().contact;
      const problems = validateContact(c);
      const boxes = [...justLeft.current];
      justLeft.current.clear();
      if (boxes.includes("email")) setEmailLeft(true);
      const bad = boxes.filter((b) => problems[b] && (c[b].trim() || tried.current));
      if (bad.length) setAsked((now) => ({ ...now, ...Object.fromEntries(bad.map((b) => [b, true])) }));
    }, 250);
  };
  const type = (k: Box, v: string) => {
    setContact({ [k]: v });
    // They are fixing it: calm until they leave the box again.
    justLeft.current.delete(k);
    setAsked((a) => (a[k] ? { ...a, [k]: false } : a));
  };
  const [progress, setProgress] = useState<SendProgress | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const roleId = useId();
  const timingId = useId();
  const clearContact = usePlanFlow((s) => s.clearContact);
  // Details remembered from an earlier visit: "Not you?" clears them (shared computers).
  const [remembered, setRemembered] = useState(() => hasSavedDetails(contact));
  const photosToo = spec.areas.length > 0;
  // "Did you mean bob@gmail.com?" shows once they leave the field; "No, it is right" keeps what they typed.
  const [emailLeft, setEmailLeft] = useState(false);
  const [emailSure, setEmailSure] = useState("");
  const emailAsked = useRef("");
  const betterEmail = contact.email.trim() === emailSure ? null : emailSuggestion(contact.email);
  const setPlace = usePlanFlow((s) => s.setPlace);
  const placeId = useId();
  const away = contact.place === "away";
  // What the city card says while "somewhere else" is picked: what they had before.
  const cityInstall = usePlanFlow((s) => s.cityInstall);
  /** A place they kept after we asked ("No, keep it as it is"). */
  const [placeSure, setPlaceSure] = useState("");
  const pickup = handover(spec) === "pickup";
  const outside = !away && !pickup && outsideArea(contact.address);
  const ourZip = away && isOurZip(contact.zip);
  const moveTo = (place: Place, patch: Partial<ContactDraft>) => {
    setPlace(place);
    setContact(patch);
    // The button just pressed is gone: focus goes on to the box it filled in.
    window.setTimeout(() => formRef.current?.querySelector<HTMLInputElement>(`[name="${place === "away" ? "zip" : "address"}"]`)?.focus({ preventScroll: true }), 0);
  };

  // Make the pictures and drawings while the person types, so Send mostly just uploads.
  useEffect(() => {
    if (!spec.areas.length && !files.length) return;
    let idle: number | undefined;
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
    const t = window.setTimeout(() => {
      const start = () => void prepareDesign(spec).catch(() => undefined);
      if (w.requestIdleCallback) idle = w.requestIdleCallback(start, { timeout: 2000 });
      else start();
    }, 1200);
    return () => {
      window.clearTimeout(t);
      if (idle !== undefined) w.cancelIdleCallback?.(idle);
    };
  }, [spec, files.length]);

  const submit = async () => {
    window.clearTimeout(leaving.current);
    tried.current = true;
    const e = validateContact(contact);
    setAsked({ name: true, email: true, address: true, zip: true });
    if (Object.keys(e).length) {
      const first = BOXES.find((k) => e[k]);
      formRef.current?.querySelector<HTMLInputElement>(`[name="${first}"]`)?.focus();
      return;
    }
    if (betterEmail && emailAsked.current !== contact.email) {
      // Ask once: a price sent to a mistyped email never arrives. Sending again keeps it as typed.
      emailAsked.current = contact.email;
      setEmailLeft(true);
      window.setTimeout(() => formRef.current?.querySelector<HTMLElement>("[data-email-fix]")?.focus(), 0);
      return;
    }
    if (handOnly && !usePlanFiles.getState().files.length) {
      setSendError("Please add your plans first, so we can price them.");
      setProgress({ stage: "views", fraction: 0 });
      return;
    }
    setSendError(null);
    setProgress({ stage: "views", fraction: 0.01 });
    try {
      const r = await sendDesign(spec, contact, getGuard(), setProgress);
      setSent({
        id: r.id,
        viewUrl: r.viewUrl,
        email: contact.email.trim(),
        firstName: contact.name.trim().split(/\s+/)[0] || "",
        at: Date.now(),
        areas: spec.areas.map((a) => ({ id: a.id, name: a.name })),
        viewToken: r.viewToken,
        handOnly,
        files: files.map((f) => f.name),
        away: isAway(spec, contact),
        pickup,
        receiptLimited: r.receiptLimited,
        receiptReason: r.receiptReason,
        skippedFiles: r.skippedFiles,
      });
      setProgress(null);
    } catch (err) {
      // A second design: it is saved with us and waits for payment (the sheet asks).
      if (err instanceof PaymentNeededError) {
        setProgress(null);
        usePayFlow.getState().open({
          id: err.id,
          viewToken: err.viewToken,
          design: err.design,
          monthly: err.monthly,
          email: contact.email.trim(),
          firstName: contact.name.trim().split(/\s+/)[0] || "",
          areas: spec.areas.map((a) => ({ id: a.id, name: a.name })),
          handOnly,
          files: files.map((f) => f.name),
          away: isAway(spec, contact),
          pickup,
          skippedFiles: err.skippedFiles,
          at: Date.now(),
        });
        return;
      }
      setSendError(sendErrorWords(err));
    }
  };

  return (
    <div className="plan-pages">
      <div className="plan-left plan-stay">
        <StepHeading
          focus={focus}
          title="Where do we send your price?"
          lede={handOnly ? "We look at your plans by hand and reply within 1 business day." : "We check every size by hand and reply within 1 business day."}
          className="!mb-5"
        />

        <ReAddPlans
          missing={missing}
          className="mb-6"
          why={handOnly ? "This page reloaded and your plans were not kept on this device. We need them to price your project." : undefined}
        />
        {files.length > 0 && !missing.length && !handOnly && (
          <p className="mb-6 flex items-start gap-3 rounded-2xl border border-white/10 bg-ink px-4 py-3 font-display text-[0.95rem] text-ivory/85">
            <Paperclip className="mt-0.5 h-5 w-5 shrink-0 text-brass" aria-hidden="true" />
            <span className="min-w-0">
              <span className="block text-ivory">{files.length === 1 ? "Your plan is attached" : "Your plans are attached"}</span>
              <span className="block text-[0.85rem] text-stone [overflow-wrap:anywhere]">{fileNames(files.map((f) => f.name))}</span>
            </span>
          </p>
        )}
        {handOnly ? (
          <div className="mb-6 rounded-2xl border border-white/10 bg-ink px-4 py-4 sm:px-5">
            <p className="font-display text-[1rem] text-ivory">{HAND_ONLY_TITLE}</p>
            <p className="mt-1 font-display text-[0.95rem] leading-relaxed text-ivory/75">
              We look at your plans ourselves and send your price. {files.length === 1 ? "Your plan comes" : "Your plans come"} with this request.
            </p>
            {files.length > 0 && (
              <p className="mt-3 flex items-start gap-3 font-display text-[0.95rem] text-ivory/85">
                <Paperclip className="mt-0.5 h-5 w-5 shrink-0 text-brass" aria-hidden="true" />
                <span className="min-w-0 [overflow-wrap:anywhere]">{fileNames(files.map((f) => f.name))}</span>
              </p>
            )}
          </div>
        ) : (
          spec.areas.length > 0 && <Summary areas={spec.areas} price={price} failed={priceFailed} retry={retry} />
        )}
      </div>

      <form
        ref={formRef}
        id="plan-send-form"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
        className="space-y-6"
      >
        <input {...honeypotProps} />
        <SampleSizes />
        {remembered && hasSavedDetails(contact) && (
          <p className="-mb-2 font-display text-[0.88rem] text-stone">
            We kept your details from last time.{" "}
            <button
              type="button"
              onClick={() => {
                clearContact();
                setRemembered(false);
                setAsked({});
                formRef.current?.querySelector<HTMLInputElement>('[name="name"]')?.focus();
              }}
              className="plan-link text-ivory/85"
            >
              Not you? Clear my details
            </button>
          </p>
        )}
        <Field label="Your name" name="name" error={errors.name}>
          {(p) => <input {...p} type="text" autoComplete="name" value={contact.name} onBlur={() => left("name")} onChange={(e) => type("name", e.target.value)} />}
        </Field>
        <Field label="Email" name="email" error={errors.email} hint={handOnly ? "Your price comes here." : "Your price and design come here."}>
          {(p) => (
            <input
              {...p}
              type="email"
              inputMode="email"
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
              value={contact.email}
              onFocus={() => {
                justLeft.current.delete("email");
                setEmailLeft(false);
              }}
              onBlur={() => left("email")}
              onChange={(e) => type("email", e.target.value)}
            />
          )}
        </Field>
        {betterEmail && emailLeft && !wrong.email && (
          <Note role="status" className="!mt-3">
            <p>
              Did you mean <span className="[overflow-wrap:anywhere]">{betterEmail}</span>?
            </p>
            <div className="mt-3 flex flex-wrap gap-3">
              <button type="button" data-email-fix onClick={() => setContact({ email: betterEmail })} className="lux-btn-ghost !border-brass/70 !px-5">
                Yes, use this
              </button>
              <button type="button" onClick={() => setEmailSure(contact.email.trim())} className="lux-btn-ghost !px-5">
                No, mine is right
              </button>
            </div>
          </Note>
        )}
        <Field label="Phone" name="phone" optional hint="So we can still reach you if the email bounces.">
          {(p) => <input {...p} type="tel" inputMode="tel" autoComplete="tel" value={contact.phone} onChange={(e) => setContact({ phone: e.target.value })} />}
        </Field>
        {pickup ? (
          <Note>{PICKUP_WORDS}</Note>
        ) : (
          <div>
            <p id={placeId} className="mb-2 font-display text-[0.95rem] text-ivory">
              Where do the cabinets go?
            </p>
            <ChoiceGroup<Place>
              labelledBy={placeId}
              value={contact.place}
              onChange={(place) => {
                setPlace(place);
                // What was typed already comes along.
                if (place === "away" && !contact.zip) setContact({ zip: zipOf(contact.address) ?? "" });
              }}
              options={[
                { value: "city", title: (away ? cityInstall : spec.install !== false) === false ? "In New York City, delivery only" : "In New York City, we install it", hint: "Brooklyn, Manhattan, Queens or Staten Island" },
                { value: "away", title: "Somewhere else in the USA, delivery only", hint: "You have your own installer" },
              ]}
            />
          </div>
        )}
        {away ? (
          <>
            <Field label="ZIP code" name="zip" error={errors.zip} hint="5 numbers, where the cabinets go.">
              {(p) => (
                <input
                  {...p}
                  type="text"
                  inputMode="numeric"
                  autoComplete="postal-code"
                  maxLength={5}
                  value={contact.zip}
                  onBlur={() => left("zip")}
                  onChange={(e) => type("zip", e.target.value.replace(/\D/g, "").slice(0, 5))}
                />
              )}
            </Field>
            {!ourZip ? (
              <Note className="!mt-3">{awayWords(spec.areas.map((a) => a.kind))}</Note>
            ) : (
              placeSure !== contact.zip && (
                <Note role="status" className="!mt-3">
                  <p>{contact.zip} is in our area. We can measure and install there.</p>
                  <div className="mt-3 flex flex-wrap gap-3">
                    <button type="button" onClick={() => moveTo("city", { address: contact.address.trim() || contact.zip })} className="lux-btn-ghost !border-brass/70 !px-5">
                      Yes, install it for me
                    </button>
                    <button type="button" onClick={() => setPlaceSure(contact.zip)} className="lux-btn-ghost !px-5">
                      No, delivery only
                    </button>
                  </div>
                </Note>
              )
            )}
          </>
        ) : (
          <>
            <Field label="Address or ZIP code" name="address" error={errors.address} hint={pickup ? "Where the cabinets will go." : "Where the cabinets go."}>
              {(p) => <input {...p} type="text" autoComplete="street-address" value={contact.address} onBlur={() => left("address")} onChange={(e) => type("address", e.target.value)} />}
            </Field>
            {outside && placeSure !== contact.address && (
              <Note role="status" className="!mt-3">
                <p>{OUTSIDE_WORDS}</p>
                <div className="mt-3 flex flex-wrap gap-3">
                  <button type="button" onClick={() => moveTo("away", { zip: zipOf(contact.address) ?? "" })} className="lux-btn-ghost !border-brass/70 !px-5">
                    Yes, delivery only
                  </button>
                  <button type="button" onClick={() => setPlaceSure(contact.address)} className="lux-btn-ghost !px-5">
                    No, keep it as it is
                  </button>
                </div>
              </Note>
            )}
          </>
        )}

        <div>
          <p id={roleId} className="mb-2 font-display text-[0.95rem] text-ivory">
            I am a <span className="text-stone">(optional)</span>
          </p>
          <ChoiceGroup<Role>
            labelledBy={roleId}
            value={contact.role || undefined}
            onChange={(role) => setContact({ role })}
            className="plan-fit [--fit:max(12rem,30%)] book:!grid-cols-1"
            options={[
              { value: "homeowner", title: "Homeowner" },
              { value: "designer", title: "Designer or architect" },
              { value: "contractor", title: "Contractor or developer" },
            ]}
          />
        </div>

        <div>
          <p id={timingId} className="mb-2 font-display text-[0.95rem] text-ivory">
            When would you like to start? <span className="text-stone">(optional)</span>
          </p>
          <ChoiceGroup<Timing>
            labelledBy={timingId}
            value={contact.timing || undefined}
            onChange={(timing) => setContact({ timing })}
            className="plan-fit [--fit:max(14rem,40%)]"
            options={[
              { value: "asap", title: "As soon as possible" },
              { value: "1-3", title: "In 1 to 3 months" },
              { value: "3-6", title: "In 3 to 6 months" },
              { value: "pricing", title: "Just pricing for now" },
            ]}
          />
        </div>

        <Field label="Anything else we should know?" name="notes" optional>
          {(p) => (
            <textarea
              {...p}
              rows={4}
              value={contact.notes}
              onChange={(e) => setContact({ notes: e.target.value })}
              className={cn(p.className, "!h-auto py-3 leading-relaxed")}
              placeholder="Appliances you have, a finish you love, a date to plan around"
            />
          )}
        </Field>

        <p className="font-display text-sm leading-relaxed text-stone">
          Free, no obligation. {!seen ? PRIVACY_WORDS_NO_AI : seen === "free" ? `${PRIVACY_WORDS_FREE} ${PRIVACY_CONTACT_FREE}` : PRIVACY_WORDS} {photosToo ? `${PHOTO_AI_WORDS} ` : ""}See our{" "}
          <a href="/privacy" className="text-ivory/80 underline underline-offset-4">
            privacy policy
          </a>
          .
        </p>
      </form>

      <ActionBar>
        <BackButton onClick={() => goTo(handOnly ? "check" : "design")} />
        <PriceLine price={price} failed={priceFailed} retry={retry} handOnly={handOnly} className="plan-bar-price hidden flex-1 px-1 sm:block" />
        <button
          type="submit"
          form="plan-send-form"
          disabled={(Boolean(progress) && !sendError) || (handOnly && !files.length)}
          className="plan-next lux-btn !min-h-[52px] flex-1 !px-5 disabled:opacity-40 sm:flex-none sm:min-w-[260px]"
        >
          {handOnly ? "Send my plans" : "Send my design"}
        </button>
      </ActionBar>

      <SendingDialog
        progress={progress}
        stages={sendStages(spec, handOnly)}
        title={handOnly ? "Sending your plans" : "Sending your design"}
        error={sendError}
        onRetry={() => void submit()}
        onClose={() => {
          setProgress(null);
          setSendError(null);
        }}
      />
    </div>
  );
}

export default SendStep;

// ------------------------------------------------------------ what is being sent

/** "a.pdf, b.jpg", or "a.pdf, b.pdf and 3 more". */
const fileNames = (names: string[]) => (names.length <= 3 ? names.join(", ") : `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`);

/** The first room in 3D, the rooms and the price: what this request is about. */
function Summary({ areas, price, failed, retry }: { areas: Area[]; price: CustomerPrice | null; failed: boolean; retry: () => void }) {
  const spec = usePlanFlow((s) => s.spec);
  const { shots, failed: noPicture } = useRoomShots(areas[0], resolveMaterials(spec, areas[0]));
  const names = areas.map(roomName);
  return (
    <section aria-label="What you are sending" className="plan-summary mb-6 flex flex-wrap items-center gap-4 rounded-2xl border border-white/10 bg-ink p-3 sm:p-4">
      {!noPicture && (
        <div className="aspect-[4/3] w-[112px] shrink-0 overflow-hidden rounded-xl bg-[#141210] min-[390px]:w-[128px] sm:w-[176px]">
          {shots ? (
            <img src={shots.angleUrl} alt={`3D view of the ${areas[0].name.toLowerCase()}`} className="h-full w-full object-cover" />
          ) : (
            <div className="plan-shimmer h-full w-full" aria-hidden="true" />
          )}
        </div>
      )}
      <div className="min-w-0 flex-1 basis-[6.8rem]">
        <p className="break-words font-display text-[1rem] leading-snug text-ivory">
          {names.length > 3 ? `${names.slice(0, 2).join(", ")} and ${names.length - 2} more` : names.join(", ")}
        </p>
        <PriceLine price={price} failed={failed} retry={retry} className="mt-1" />
        {price?.handPriced && <p className="mt-1 font-display text-sm leading-snug text-ivory/75">{price.handPriced.reason}</p>}
      </div>
    </section>
  );
}

// ------------------------------------------------------------ field

type FieldProps = { id: string; name: string; className: string; "aria-invalid"?: boolean; "aria-describedby"?: string };

function Field({
  label,
  name,
  error,
  hint,
  optional,
  children,
}: {
  label: string;
  name: string;
  error?: string;
  hint?: string;
  optional?: boolean;
  children: (p: FieldProps) => ReactNode;
}) {
  const id = useId();
  const describe = [error ? `${id}-err` : "", hint ? `${id}-hint` : ""].filter(Boolean).join(" ") || undefined;
  return (
    <div>
      <label htmlFor={id} className="mb-2 block font-display text-[0.95rem] text-ivory">
        {label} {optional && <span className="text-stone">(optional)</span>}
      </label>
      {children({
        id,
        name,
        "aria-invalid": error ? true : undefined,
        "aria-describedby": describe,
        className: cn(FIELD, "w-full text-[1rem]", fieldEdge(Boolean(error))),
      })}
      {hint && !error && (
        <p id={`${id}-hint`} className="mt-1.5 font-display text-sm text-stone">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-err`} className="mt-1.5 font-display text-[0.95rem] text-[#E9AE93]">
          {error}
        </p>
      )}
    </div>
  );
}

// ------------------------------------------------------------ sending

const STAGES: Array<{ id: SendStage; label: string }> = [
  { id: "views", label: "Saving your 3D views" },
  { id: "drawings", label: "Drawing your plans" },
  { id: "pages", label: "Marking your plan pages" },
  { id: "upload", label: "Sending everything to us" },
  { id: "finish", label: "Letting us know" },
];

/** Only what really happens for this request: no pictures to save without rooms, no pages to mark without plans. */
export function sendStages(spec: Pick<ProjectSpec, "areas">, handOnly: boolean): typeof STAGES {
  const marks = spec.areas.some((a) => a.sources?.length) && usePlanFiles.getState().pages.length > 0;
  return STAGES.filter((s) => (s.id === "views" || s.id === "drawings" ? !handOnly && spec.areas.length > 0 : s.id === "pages" ? marks : true));
}

function SendingDialog({
  progress,
  stages,
  title,
  error,
  onRetry,
  onClose,
}: {
  progress: SendProgress | null;
  stages: typeof STAGES;
  title: string;
  error: string | null;
  onRetry: () => void;
  onClose: () => void;
}) {
  const open = Boolean(progress) || Boolean(error);
  const order = (id: SendStage) => STAGES.findIndex((s) => s.id === id);
  // A step that does not show (nothing to do in it) counts as the one after it.
  const at = progress ? stages.findIndex((s) => order(s.id) >= order(progress.stage)) : -1;
  const pct = Math.round((progress?.fraction || 0) * 100);
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        // Only closable when it stopped with an error.
        if (!o && error) onClose();
      }}
    >
      <DialogContent
        className={cn(DIALOG, "w-[calc(100%-2rem)] max-w-md [&>button:last-child]:!hidden")}
        onEscapeKeyDown={(e) => !error && e.preventDefault()}
        onPointerDownOutside={(e) => !error && e.preventDefault()}
        onInteractOutside={(e) => !error && e.preventDefault()}
      >
        <div className={DIALOG_BODY}>
          <DialogTitle className="font-lux text-[1.9rem] font-medium leading-tight text-ivory">{error ? "We could not finish sending" : title}</DialogTitle>
          <DialogDescription className="mt-2 font-display text-[0.95rem] text-ivory/75">
            {error ? withEmailLink(/nothing is lost/i.test(error) ? error : `${error} Nothing is lost.`) : "Please keep this page open. It takes less than a minute."}
          </DialogDescription>
          {error && (
            <p className="mt-1 font-display text-[0.95rem] text-ivory/75">
              Or call us: <PhoneLink className="plan-link text-ivory" />
            </p>
          )}

          {!error && (
            <>
              <div
                role="progressbar"
                aria-label={title}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={pct}
                className="plan-progress mt-6 h-2 overflow-hidden rounded-full bg-white/10"
              >
                <div className="h-full rounded-full bg-brass" style={{ width: `${Math.max(3, pct)}%` }} />
              </div>
              <ol className="mt-5 space-y-3" aria-live="polite">
                {stages.map((s, i) => (
                  <li key={s.id} className={cn("flex items-center gap-3 font-display text-[0.95rem]", i <= at ? "text-ivory" : "text-ivory/35")}>
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center">
                      {i < at ? (
                        <Check className="h-4 w-4 text-brass" aria-hidden="true" />
                      ) : i === at ? (
                        <Loader2 className="h-4 w-4 animate-spin text-brass motion-reduce:animate-none" aria-hidden="true" />
                      ) : (
                        <span className="h-1.5 w-1.5 rounded-full bg-white/30" aria-hidden="true" />
                      )}
                    </span>
                    <span>
                      {s.label}
                      {i === at && progress?.detail && s.id === "upload" ? <span className="text-stone">, {progress.detail.toLowerCase()}</span> : null}
                      {i < at && <span className="sr-only"> (done)</span>}
                    </span>
                  </li>
                ))}
              </ol>
            </>
          )}

          {error && (
            <div className="mt-7 flex flex-col gap-3 sm:flex-row">
              <button type="button" onClick={onRetry} className="lux-btn !min-h-[52px] flex-1">
                Try again
              </button>
              <button type="button" onClick={onClose} className="lux-btn-ghost !min-h-[52px] flex-1">
                Close
              </button>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
