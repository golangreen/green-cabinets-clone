// Step 5: who you are, then a calm progress dialog while everything is sent.
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, Check, Loader2, Paperclip } from "lucide-react";
import { useSpamGuard } from "@/lib/spamGuard";
import { isHandOnly, missingPlanFiles, usePlanFiles, usePlanFlow, type ContactDraft, type Role, type Timing } from "@/lib/plans/store";
import { cn } from "@/lib/utils";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { PHOTO_AI_WORDS, PRIVACY_WORDS, PRIVACY_WORDS_NO_AI } from "./describe";
import { useReading } from "./reading";
import { HAND_ONLY_TITLE, HAND_PRICED_TITLE, PriceLine } from "./PriceLine";
import { ReAddPlans } from "./ReAddPlans";
import { usePrice } from "./price";
import { LIMIT_WORDS, PaymentNeededError, prepareDesign, sendDesign, type SendProgress, type SendStage } from "./submit";
import { usePayFlow } from "./PaySheet";
import { ActionBar, ChoiceGroup, StepHeading } from "./ui";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

type Errors = Partial<Record<"name" | "email" | "address", string>>;

export function validateContact(c: ContactDraft): Errors {
  const e: Errors = {};
  if (!c.name.trim()) e.name = "Please add your name.";
  if (!EMAIL_RE.test(c.email.trim())) e.email = c.email.trim() ? "That email looks off. Please check it." : "Please add your email, so we can send your price.";
  if (!c.address.trim()) e.address = "Please add the address or the ZIP code.";
  return e;
}

export const ORDERS_EMAIL = "orders@greencabinetsny.com";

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
  return Boolean(c.name.trim() || c.email.trim() || c.phone.trim() || c.address.trim() || c.notes.trim());
}

/** The email address in a message as a link people can tap. */
function withEmailLink(text: string): ReactNode {
  const i = text.indexOf(ORDERS_EMAIL);
  if (i < 0) return text;
  return (
    <>
      {text.slice(0, i)}
      <a href={`mailto:${ORDERS_EMAIL}`} className="lux-link text-ivory [overflow-wrap:anywhere]">
        {ORDERS_EMAIL}
      </a>
      {text.slice(i + ORDERS_EMAIL.length)}
    </>
  );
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
  const readerOn = useReading((s) => s.readerOn);
  // Google's AI read these plans (or would): say so. Typed rooms with the reader off: it never did.
  const aiRead = spec.source?.read === "ai" || spec.source?.read === "partial" || (readerOn && spec.source?.read !== "typed");
  const missing = restored ? missingPlanFiles(notes, files) : [];
  const { price, failed: priceFailed, retry } = usePrice(spec);
  // The wait counts from when the person started the flow (or loaded the page), so
  // someone whose details were remembered can press Send right away.
  const { getGuard, honeypotProps } = useSpamGuard({ since: startedAt, fromPageLoad: true });
  const [errors, setErrors] = useState<Errors>({});
  const [progress, setProgress] = useState<SendProgress | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const roleId = useId();
  const timingId = useId();
  const clearContact = usePlanFlow((s) => s.clearContact);
  // Details remembered from an earlier visit: "Not you?" clears them (shared computers).
  const [remembered, setRemembered] = useState(() => hasSavedDetails(contact));
  const photosToo = spec.areas.length > 0;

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
    const e = validateContact(contact);
    setErrors(e);
    if (Object.keys(e).length) {
      const first = (["name", "email", "address"] as const).find((k) => e[k]);
      formRef.current?.querySelector<HTMLInputElement>(`[name="${first}"]`)?.focus();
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
          skippedFiles: err.skippedFiles,
          at: Date.now(),
        });
        return;
      }
      setSendError(sendErrorWords(err));
    }
  };

  return (
    <div>
      <StepHeading
        focus={focus}
        title={handOnly ? "Send your plans to Green Cabinets" : "Send to Green Cabinets"}
        lede={
          handOnly
            ? "Tell us where to send your price. We look at your plans by hand and reply within 1 business day."
            : "Tell us where to send your price. We check every size by hand and reply within 1 business day."
        }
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
            <span className="block text-[0.85rem] text-stone [overflow-wrap:anywhere]">
              {files.length <= 3 ? files.map((f) => f.name).join(", ") : `${files.slice(0, 2).map((f) => f.name).join(", ")} and ${files.length - 2} more`}
            </span>
          </span>
        </p>
      )}
      {(handOnly || price?.handPriced) && (
        <div className="mb-6 rounded-2xl border border-white/10 bg-ink px-4 py-4 sm:px-5">
          <p className="font-display text-[1rem] text-ivory">{handOnly ? HAND_ONLY_TITLE : HAND_PRICED_TITLE}</p>
          <p className="mt-1 font-display text-[0.92rem] leading-relaxed text-ivory/75">
            {handOnly
              ? `We look at your plans ourselves and send your price. ${files.length === 1 ? "Your plan comes" : "Your plans come"} with this request.`
              : `${price?.handPriced?.reason || ""} Your final price comes within 1 business day.`.trim()}
          </p>
        </div>
      )}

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
        {remembered && hasSavedDetails(contact) && (
          <p className="-mb-2 font-display text-[0.88rem] text-stone">
            We kept your details from last time.{" "}
            <button
              type="button"
              onClick={() => {
                clearContact();
                setRemembered(false);
                setErrors({});
                formRef.current?.querySelector<HTMLInputElement>('[name="name"]')?.focus();
              }}
              className="lux-link inline-flex min-h-[44px] items-center text-ivory/85"
            >
              Not you? Clear my details
            </button>
          </p>
        )}
        <Field label="Your name" name="name" error={errors.name}>
          {(p) => <input {...p} type="text" autoComplete="name" value={contact.name} onChange={(e) => setContact({ name: e.target.value })} />}
        </Field>
        <Field label="Email" name="email" error={errors.email} hint="Your price and design come here.">
          {(p) => (
            <input
              {...p}
              type="email"
              inputMode="email"
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
              value={contact.email}
              onChange={(e) => setContact({ email: e.target.value })}
            />
          )}
        </Field>
        <Field label="Phone" name="phone" optional hint="For a quick text or call if a size needs checking.">
          {(p) => <input {...p} type="tel" inputMode="tel" autoComplete="tel" value={contact.phone} onChange={(e) => setContact({ phone: e.target.value })} />}
        </Field>
        <Field label="Address or ZIP code" name="address" error={errors.address} hint="Where the cabinets go.">
          {(p) => <input {...p} type="text" autoComplete="street-address" value={contact.address} onChange={(e) => setContact({ address: e.target.value })} />}
        </Field>

        <div>
          <p id={roleId} className="mb-2 font-display text-[0.95rem] text-ivory">
            I am a
          </p>
          <ChoiceGroup<Role>
            labelledBy={roleId}
            value={contact.role}
            onChange={(role) => setContact({ role })}
            className="grid-cols-1 sm:grid-cols-3"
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
            className="grid-cols-1 sm:grid-cols-2"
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

        <p className="font-display text-[0.85rem] leading-relaxed text-stone">
          Free, no obligation. {aiRead ? PRIVACY_WORDS : PRIVACY_WORDS_NO_AI} {photosToo ? `${PHOTO_AI_WORDS} ` : ""}See our{" "}
          <a href="/privacy" className="lux-link text-ivory/80">
            privacy policy
          </a>
          .
        </p>

      </form>

      <ActionBar>
        <button type="button" onClick={() => goTo(handOnly ? "check" : "design")} className="lux-btn-ghost !min-h-[52px] !px-5">
          <ArrowLeft className="h-5 w-5" aria-hidden="true" />
          Back
        </button>
        <PriceLine price={price} failed={priceFailed} retry={retry} handOnly={handOnly} className="hidden flex-1 px-1 sm:block" />
        <span className="flex-1 sm:hidden" />
        <button
          type="submit"
          form="plan-send-form"
          disabled={(Boolean(progress) && !sendError) || (handOnly && !files.length)}
          className="lux-btn !min-h-[52px] !px-5 disabled:opacity-40 sm:min-w-[260px]"
        >
          Send to Green Cabinets
        </button>
      </ActionBar>

      <SendingDialog
        progress={progress}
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
        className: cn(
          "h-12 w-full rounded-xl border bg-white/[0.04] px-4 font-display text-[1rem] text-ivory placeholder:text-ivory/30 focus:outline-none focus-visible:outline-2 focus-visible:outline-brass",
          error ? "border-[#E39B7B]" : "border-white/15",
        ),
      })}
      {hint && !error && (
        <p id={`${id}-hint`} className="mt-1.5 font-display text-[0.82rem] text-stone">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-err`} className="mt-1.5 font-display text-[0.85rem] text-[#E9AE93]">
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

function SendingDialog({ progress, error, onRetry, onClose }: { progress: SendProgress | null; error: string | null; onRetry: () => void; onClose: () => void }) {
  const open = Boolean(progress) || Boolean(error);
  const at = progress ? STAGES.findIndex((s) => s.id === progress.stage) : -1;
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
        className="w-[calc(100%-2rem)] max-w-md gap-0 rounded-3xl border-white/10 bg-ink-2 p-6 text-ivory sm:p-8 [&>button:last-child]:hidden"
        onEscapeKeyDown={(e) => !error && e.preventDefault()}
        onPointerDownOutside={(e) => !error && e.preventDefault()}
        onInteractOutside={(e) => !error && e.preventDefault()}
      >
        <DialogTitle className="font-lux text-[1.9rem] font-medium leading-tight text-ivory">{error ? "We could not finish sending" : "Sending your design"}</DialogTitle>
        <DialogDescription className="mt-2 font-display text-[0.95rem] text-ivory/75">
          {error ? withEmailLink(error) : "Please keep this page open. It takes less than a minute."}
        </DialogDescription>

        {!error && (
          <>
            <div
              role="progressbar"
              aria-label="Sending your design"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={pct}
              className="plan-progress mt-6 h-2 overflow-hidden rounded-full bg-white/10"
            >
              <div className="h-full rounded-full bg-brass" style={{ width: `${Math.max(3, pct)}%` }} />
            </div>
            <ol className="mt-5 space-y-3" aria-live="polite">
              {STAGES.map((s, i) => (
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
      </DialogContent>
    </Dialog>
  );
}
