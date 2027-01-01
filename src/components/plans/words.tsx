// Small pieces of text with something to tap in them.
import type { ReactNode } from "react";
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

/** Help from a person, on every step. */
export function CallLine() {
  return (
    <p className="mt-4 text-center font-display text-[0.95rem] text-ivory/75">
      Need help? Call <ObfuscatedPhone encoded="NzE4ODA0NTQ4OA==" className="plan-link text-ivory" />
    </p>
  );
}
