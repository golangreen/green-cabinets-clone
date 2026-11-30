// Price my plans: the sell table (from the server, once) and live prices.
import { useEffect, useMemo, useState } from "react";
import type { CustomerPrice, ProjectSpec } from "@plans/types.ts";
import { customerPrice, type SellTable } from "@plans/sell.ts";
import { getSellTable } from "@/lib/plans/api";
import { BUSINESS_REASON, withHandPricing } from "@/lib/plans/handPricing";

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

/** Live price for the spec, or null while the table loads (or with no rooms). */
export function usePrice(spec: ProjectSpec): { price: CustomerPrice | null; failed: boolean; retry: () => void } {
  const { table, failed, retry } = useSellTable();
  const price = useMemo(() => {
    if (!table || !spec.areas.length) return null;
    try {
      return withHandPricing(spec, customerPrice(spec, table));
    } catch {
      return null;
    }
  }, [spec, table]);
  return { price, failed, retry };
}
