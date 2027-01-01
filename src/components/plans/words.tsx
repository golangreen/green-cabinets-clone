// Small pieces of text with something to tap in them.
import type { ReactNode } from "react";
import type { Area } from "@plans/types.ts";
import ObfuscatedPhone from "@/components/privacy/ObfuscatedPhone";

export const ORDERS_EMAIL = "orders@greencabinetsny.com";

/** The email address in a message as a link people can tap. */
export function withEmailLink(text: string): ReactNode {
  const i = text.indexOf(ORDERS_EMAIL);
  if (i < 0) return text;
  return (
    <>
      {text.slice(0, i)}
      <a href={`mailto:${ORDERS_EMAIL}`} className="-my-2.5 inline-block py-2.5 text-ivory underline decoration-white/40 underline-offset-4 [overflow-wrap:anywhere]">
        {ORDERS_EMAIL}
      </a>
      {text.slice(i + ORDERS_EMAIL.length)}
    </>
  );
}

/** Our phone number, to tap. */
export const PhoneLink = ({ className, type }: { className?: string; type?: "tel" | "sms" }) => <ObfuscatedPhone encoded="NzE4ODA0NTQ4OA==" className={className} type={type} />;

/** A number stays on the line of its unit: "3 ft" never ends up as "3" and "ft". */
export const hold = (text: string): string => text.replace(/(\d) (ft|in|sq)\b/g, "$1\u00a0$2").replace(/ft (\d)/g, "ft\u00a0$1");

/** "Bathroom vanity × 2": the room's name wherever it is listed, with how many of it there are. */
export function roomName(area: Pick<Area, "name">): string {
  const n = Math.round(Number((area as { count?: number }).count) || 1);
  return n > 1 ? `${area.name}\u00a0×\u00a0${n}` : area.name;
}

/** Help from a person, on every step. */
export function CallLine() {
  return (
    <p className="mt-4 text-center font-display text-[0.95rem] text-ivory/75">
      Need help? Call <PhoneLink className="plan-link text-ivory" />
    </p>
  );
}
