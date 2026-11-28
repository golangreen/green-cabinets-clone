/**
 * Keyless spam protection fallback.
 *
 * Used when no reCAPTCHA site key is configured: a hidden honeypot field plus
 * a minimum dwell time. Both are verified server-side in the edge function.
 * When a real reCAPTCHA key is configured, the token takes precedence.
 */
import { useCallback, useRef } from "react";

export const MIN_DWELL_MS = 3000;

export interface SpamGuard {
  hp: string;
  elapsedMs: number;
}

export interface SpamGuardOptions {
  /**
   * Count the dwell time from this moment (ms since epoch) when it is earlier
   * than the form's mount. For forms at the end of a longer flow: a person who
   * spent minutes on earlier steps (and whose details were remembered) can press
   * Send at once. Ignored when missing, in the future or not a number.
   */
  since?: number | null;
  /** Count from page load instead of from when the form mounted. */
  fromPageLoad?: boolean;
}

/** When this page loaded (ms since epoch), or null where the browser cannot say. */
export function pageLoadedAt(): number | null {
  try {
    if (typeof performance !== "undefined" && typeof performance.timeOrigin === "number" && performance.timeOrigin > 0) return performance.timeOrigin;
  } catch {
    /* ignore */
  }
  return null;
}

/** The moment the dwell time counts from (exported for tests). */
export function dwellStart(mountedAt: number, opts: SpamGuardOptions = {}, now = Date.now()): number {
  let start = mountedAt;
  const since = opts.since;
  if (typeof since === "number" && Number.isFinite(since) && since > 0 && since <= now) start = Math.min(start, since);
  if (opts.fromPageLoad) {
    const loaded = pageLoadedAt();
    if (loaded != null && loaded <= now) start = Math.min(start, loaded);
  }
  return start;
}

export function useSpamGuard(opts: SpamGuardOptions = {}) {
  const mountedAt = useRef<number>(Date.now());
  const hpRef = useRef<HTMLInputElement>(null);
  const optsRef = useRef(opts);
  optsRef.current = opts;

  const getGuard = useCallback((): SpamGuard => {
    const now = Date.now();
    return {
      hp: hpRef.current?.value ?? "",
      elapsedMs: now - dwellStart(mountedAt.current, optsRef.current, now),
    };
  }, []);

  const reset = useCallback(() => {
    mountedAt.current = Date.now();
    if (hpRef.current) hpRef.current.value = "";
  }, []);

  // Spread onto a hidden <input>. Off-screen (not display:none) so bots fill it.
  const honeypotProps = {
    ref: hpRef,
    type: "text",
    name: "company_website",
    tabIndex: -1,
    autoComplete: "off",
    "aria-hidden": true as const,
    className:
      "absolute left-[-9999px] top-0 h-px w-px opacity-0 pointer-events-none",
  };

  return { getGuard, reset, honeypotProps };
}
