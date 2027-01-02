// Price my plans: the sell table (from the server, once) and live prices.
import { useDeferredValue, useEffect, useMemo, useState } from "react";
import type { CustomerPrice, ProjectSpec } from "@plans/types.ts";
import { withHandover, type Handover } from "@plans/area.ts";
import { customerPrice, roundPrice, type SellTable } from "@plans/sell.ts";
import { formatMoney } from "./describe";
import { getSellTable } from "@/lib/plans/api";
import { BUSINESS_REASON, withHandPricing } from "@/lib/plans/handPricing";
import { usePlanFlow } from "@/lib/plans/store";
import { goesFar } from "./contact";

let cached: SellTable | null = null;
let pending: Promise<SellTable> | null = null;

export function loadSellTable(): Promise<SellTable> {
  if (cached) return Promise.resolve(cached);
  if (!pending) {
    pending = getSellTable()
      .then((t) => {
        cached = t;
        return t;
      })
      .catch((e) => {
        pending = null;
        throw e;
      });
  }
  return pending;
}

export function useSellTable(): { table: SellTable | null; failed: boolean; retry: () => void } {
  const [table, setTable] = useState<SellTable | null>(cached);
  const [failed, setFailed] = useState(false);
  const [n, setN] = useState(0);
  useEffect(() => {
    if (table) return;
    let alive = true;
    setFailed(false);
    loadSellTable()
      .then((t) => alive && setTable(t))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [table, n]);
  return { table, failed, retry: () => setN((x) => x + 1) };
}

// The hand-pricing words live in a React-free module the iPhone app's engine shares.
export { BUSINESS_REASON, withHandPricing };

/** They told us it goes outside our boroughs (only asked on Send): a delivery there is not in any price. */
export const useFar = (): boolean => usePlanFlow((s) => goesFar(s.contact));
/** The job as it is priced for where it goes. It only changes a delivery (the engine's `bringsIt`). */
export const placed = (spec: ProjectSpec, far: boolean): ProjectSpec => (far ? { ...spec, far } : spec);

/**
 * What another choice does to the price: "Adds about $1,200", "Saves about $900", or nothing
 * when it changes little or the job is priced by hand.
 */
export function priceChange(now: ProjectSpec, then: ProjectSpec, table: SellTable | null): string | undefined {
  if (!table || !now.areas.length) return undefined;
  try {
    const a = withHandPricing(now, customerPrice(now, table));
    const b = withHandPricing(then, customerPrice(then, table));
    if (!a || !b || a.handPriced || b.handPriced) return undefined;
    const d = (b.total.mid || 0) - (a.total.mid || 0);
    if (Math.abs(d) < 50) return undefined;
    return `${d > 0 ? "Adds" : "Saves"} about ${formatMoney(roundPrice(Math.abs(d)))}`;
  } catch {
    return undefined;
  }
}

const WAYS: Handover[] = ["install", "deliver", "pickup"];

/** Installed, delivered or picked up, it costs the same: a job as small as the smallest we take. */
export function sameAllWays(spec: ProjectSpec, far: boolean, table: SellTable | null): boolean {
  if (!table || !spec.areas.length) return false;
  try {
    const [a, ...rest] = WAYS.map((how) => {
      const s = placed(withHandover(spec, how), far);
      return withHandPricing(s, customerPrice(s, table));
    });
    return !a.handPriced && rest.every((b) => !b.handPriced && b.total.low === a.total.low && b.total.high === a.total.high);
  } catch {
    return false;
  }
}

/** Live price for the spec, or null while the table loads (or with no rooms). */
export function usePrice(spec: ProjectSpec): { price: CustomerPrice | null; table: SellTable | null; failed: boolean; retry: () => void } {
  const { table, failed, retry } = useSellTable();
  const far = useFar();
  // a tap on a size shows first, its price right behind it: a big kitchen takes a moment on an older phone
  const job = useDeferredValue(spec);
  const price = useMemo(() => {
    if (!table || !job.areas.length) return null;
    try {
      return withHandPricing(job, customerPrice(placed(job, far), table));
    } catch {
      return null;
    }
  }, [job, table, far]);
  return { price, table, failed, retry };
}
