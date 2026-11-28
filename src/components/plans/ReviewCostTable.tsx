// Price my plans (owner review): the private cost breakdown, line by line and in total.
// Same columns and order as the owner's hand-built internal cost sheet.
import { Fragment } from "react";
import type { CostLine, CostReport, ProjectSpec } from "@plans/types.ts";
import { DOOR_STYLES, TIER_WORDS, type FinishTier } from "@plans/catalog.ts";
import { groupLines, hoursSplit, hrs, lineName, lineQty, money, pct, type LineGroup } from "./ProposalFormat";

const num = "px-2.5 py-2 text-right whitespace-nowrap";
const $ = (v: number) => (Math.abs(v) < 0.5 ? "" : money(v));
const h = (v: number) => (Math.abs(v) < 0.05 ? "" : hrs(v));
const NO_TIER = new Set(["counter-sf", "hardware-ea", "delivery-ea", "design-hr", "vanity-float-ea", "sink-cutout-ea", "corner-ea"]);

/** The server's report also lists the owner's added items and any minimum-job top-up (in the totals, not in lines). */
export type ReviewReport = CostReport & { extras?: Array<{ id: string; label: string; price: number; cost: number }>; minimumAdded?: number };

function extraGroup(report: ReviewReport): LineGroup | null {
  const rows: CostLine[] = (report.extras || []).map((e) => ({
    areaId: "extras",
    key: "design-hr",
    qty: 1,
    tier: "",
    door: "slab",
    label: e.label,
    material: 0,
    shopHrs: 0,
    installHrs: 0,
    labor: 0,
    sub: e.cost,
    cost: e.cost,
    sell: e.price,
  }));
  if (report.minimumAdded && report.minimumAdded > 0) {
    rows.push({ areaId: "extras", key: "design-hr", qty: 1, tier: "", door: "slab", label: "Minimum job top-up", material: 0, shopHrs: 0, installHrs: 0, labor: 0, sub: 0, cost: 0, sell: report.minimumAdded });
  }
  if (!rows.length) return null;
  const sum = (k: "sub" | "cost" | "sell") => rows.reduce((s, r) => s + r[k], 0);
  return { areaId: "extras", name: "Added items", lines: rows, totals: { material: 0, shopHrs: 0, installHrs: 0, labor: 0, sub: sum("sub"), cost: sum("cost"), sell: sum("sell") } };
}

/** Finish tier, door style and handle words under a line's name ("Durable panel · Slim shaker"). */
function lineDetail(l: CostLine): string {
  const parts: string[] = [];
  if (!NO_TIER.has(l.key) && TIER_WORDS[l.tier as FinishTier]) parts.push(TIER_WORDS[l.tier as FinishTier]);
  if (/-lf$|door/.test(l.key)) parts.push(DOOR_STYLES.find((d) => d.id === l.door)?.name || l.door);
  if (l.option && l.key === "hardware-ea") parts.push(l.option.charAt(0).toUpperCase() + l.option.slice(1));
  return parts.join(" \u00b7 ");
}

export function ReviewCostTable({ report, spec, finalPrice }: { report: ReviewReport; spec: ProjectSpec; finalPrice?: number }) {
  const extra = extraGroup(report);
  const groups = [...groupLines(report.lines, spec), ...(extra ? [extra] : [])];
  const t = report.totals;
  const cols = ["Qty", "Material", "Shop hrs", "Install hrs", "Labor", "Stone, subs", "Cost", "Sell"];
  const hours = hoursSplit(t.shopHrs, t.installHrs);
  return (
    <section aria-labelledby="cost-title" className="pp-report pp-avoid-none">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 id="cost-title" className="lux-display text-[2.2rem] text-foreground print:text-[15pt]">
          Cost report
        </h2>
        <p className="pp-num font-display text-sm text-muted-foreground print:text-[7.5pt]">
          Labor {money(report.rates.labor)}/hr &middot; overhead {pct(report.rates.overhead)} &middot; contingency {pct(report.rates.contingency)} &middot; profit {pct(report.rates.profit)}
        </p>
      </div>

      <MoneyFlow report={report} finalPrice={finalPrice} />

      <h3 className="mt-10 font-display text-[0.72rem] uppercase tracking-[0.2em] text-primary print:mt-5">Line by line</h3>
      <div className="mt-3 overflow-x-auto rounded-2xl border border-border print:overflow-visible print:rounded-none">
        <table className="pp-num w-full min-w-[880px] border-collapse font-display text-[0.86rem] print:min-w-0">
          <thead>
            <tr className="bg-foreground/[0.05] text-left text-[0.68rem] uppercase tracking-[0.14em] text-muted-foreground print:bg-muted">
              <th className="px-3 py-2.5 font-medium">Item</th>
              {cols.map((c) => (
                <th key={c} className={`${num} font-medium`}>
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => (
              <Fragment key={g.areaId}>
                <tr className="border-t border-border bg-foreground/[0.025] print:bg-muted/60">
                  <td colSpan={9} className="px-3 py-2 font-medium text-foreground">
                    {g.name}
                  </td>
                </tr>
                {g.lines.map((l, i) => (
                  <tr key={`${l.key}-${i}`} className="border-t border-border/60 text-foreground/90">
                    <td className="px-3 py-2">
                      {g.areaId === "extras" ? l.label : lineName(l.label)}
                      {g.areaId !== "extras" && lineDetail(l) && <span className="block text-[0.74rem] text-muted-foreground print:text-[7pt]">{lineDetail(l)}</span>}
                    </td>
                    <td className={num}>{g.areaId === "extras" ? "" : lineQty(l.qty, l.key)}</td>
                    <td className={num}>{$(l.material)}</td>
                    <td className={num}>{h(l.shopHrs)}</td>
                    <td className={num}>{h(l.installHrs)}</td>
                    <td className={num}>{$(l.labor)}</td>
                    <td className={num}>{$(l.sub)}</td>
                    <td className={num}>{$(l.cost)}</td>
                    <td className={`${num} text-foreground`}>{money(l.sell)}</td>
                  </tr>
                ))}
                <tr className="border-t border-border text-foreground">
                  <td className="px-3 py-2 text-muted-foreground">Subtotal</td>
                  <td className={num} />
                  <td className={num}>{$(g.totals.material)}</td>
                  <td className={num}>{h(g.totals.shopHrs)}</td>
                  <td className={num}>{h(g.totals.installHrs)}</td>
                  <td className={num}>{$(g.totals.labor)}</td>
                  <td className={num}>{$(g.totals.sub)}</td>
                  <td className={num}>{money(g.totals.cost)}</td>
                  <td className={`${num} font-medium`}>{money(g.totals.sell)}</td>
                </tr>
              </Fragment>
            ))}
          </tbody>
          {/* A body row, not tfoot: printed tables repeat a tfoot on every page */}
          <tbody>
            <tr className="border-t-2 border-foreground/60 bg-foreground/[0.05] font-medium text-foreground print:bg-muted">
              <td className="px-3 py-2.5">Total</td>
              <td className={num} />
              <td className={num}>{money(t.material)}</td>
              <td className={num}>{hours.shop}</td>
              <td className={num}>{hours.install}</td>
              <td className={num}>{money(t.labor)}</td>
              <td className={num}>{money(t.sub)}</td>
              <td className={num}>{money(t.direct)}</td>
              <td className={num}>{money(t.sell)}</td>
            </tr>
          </tbody>
        </table>
      </div>

    </section>
  );
}

/** Where the money goes: direct costs, then overhead, contingency, floor, profit, sell. */
export function MoneyFlow({ report, finalPrice }: { report: ReviewReport; finalPrice?: number }) {
  const t = report.totals;
  const r = report.rates;
  const sell = t.sell || 1;
  const hours = hoursSplit(t.shopHrs, t.installHrs);
  const rows: Array<{ label: string; value: number; strong?: boolean; note?: string }> = [
    { label: "Material", value: t.material },
    { label: `Shop labor, ${hours.shop} hrs at ${money(r.labor)}`, value: t.shopHrs * r.labor },
    { label: `Install labor, ${hours.install} hrs at ${money(r.labor)}`, value: t.installHrs * r.labor },
    { label: report.extras?.length ? "Stone and added items (outsourced)" : "Stone, cut and installed (outsourced)", value: t.sub },
    { label: "Direct cost", value: t.direct, strong: true },
    { label: `Overhead ${pct(r.overhead)}`, value: t.overhead },
    { label: `Contingency ${pct(r.contingency)}`, value: t.contingency },
    { label: "Floor, zero profit", value: t.floor, strong: true, note: "Do not go below it." },
    { label: `Profit, ${pct(r.profit)} on top of the floor`, value: t.profit },
    { label: "Computed sell", value: t.sell, strong: true },
  ];
  return (
    <div className="pp-avoid mt-5 grid gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] print:mt-3 print:grid-cols-[1.3fr_1fr]">
      <div className="overflow-hidden rounded-2xl border border-border print:rounded-none">
        <table className="pp-num w-full border-collapse font-display text-[0.9rem]">
          <thead>
            <tr className="bg-foreground/[0.05] text-left text-[0.68rem] uppercase tracking-[0.14em] text-muted-foreground print:bg-muted">
              <th className="px-3 py-2.5 font-medium">Where the money goes</th>
              <th className={`${num} font-medium`}>Amount</th>
              <th className={`${num} font-medium`}>Of sell</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label} className={`border-t border-border/70 ${row.strong ? "bg-foreground/[0.025] font-medium text-foreground print:bg-muted/60" : "text-foreground/85"}`}>
                <td className="px-3 py-2">
                  {row.label}
                  {row.note && <span className="ml-2 text-[0.78rem] font-normal text-muted-foreground print:text-[7pt]">{row.note}</span>}
                </td>
                <td className={num}>{money(row.value)}</td>
                <td className={`${num} text-muted-foreground`}>{pct(row.value / sell)}</td>
              </tr>
            ))}
            <tr className="border-t-2 border-foreground/60 font-medium text-foreground">
              <td className="px-3 py-2.5">Margin (profit / sell)</td>
              <td className={num} />
              <td className={num}>{pct(t.margin, 1)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div className="grid content-start gap-3 font-display text-[0.9rem] text-muted-foreground print:text-[8pt]">
        <p>
          <span className="text-foreground">{hours.total} hours</span> in total: {hours.shop} building and {hours.install} installing.
        </p>
        <p>
          A 5% discount ({money(t.sell * 0.05)}) still leaves <span className="text-foreground">{money(t.profit + t.contingency - t.sell * 0.05)}</span> of profit and contingency.
        </p>
        {finalPrice !== undefined && finalPrice > 0 && (
          <p>
            At the final price of <span className="text-foreground">{money(finalPrice)}</span>: profit {money(finalPrice - t.floor)}, margin {pct((finalPrice - t.floor) / finalPrice, 1)}.
          </p>
        )}
      </div>
    </div>
  );
}
