// Our costs (rates.ts) and the cost engine (engine.ts) are server only.
// No file under src/ may import them, or the hours, rates and margins would
// ship in the public bundle. Tests are the only exception (they never ship).

import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const SRC = path.resolve(__dirname, "../../..");
const SERVER_ONLY = ["rates", "engine"];

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "__tests__") continue;
      walk(full, out);
    } else if (/\.(m?[jt]sx?|vue|svelte)$/.test(entry.name) && !/\.(test|spec)\.[jt]sx?$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

/** Every module specifier a file imports, re-exports or loads dynamically. */
function specifiers(source: string): string[] {
  const out: string[] = [];
  const res = [
    /\bimport\s+(?:type\s+)?(?:[\w*{}\s,]+\s+from\s+)?["']([^"']+)["']/g,
    /\bexport\s+(?:type\s+)?[\w*{}\s,]+\s+from\s+["']([^"']+)["']/g,
    /\bimport\s*\(\s*["'`]([^"'`]+)["'`]\s*\)/g,
    /\brequire\s*\(\s*["'`]([^"'`]+)["'`]\s*\)/g,
  ];
  for (const re of res) for (const m of source.matchAll(re)) out.push(m[1]);
  return out;
}

function isServerOnly(spec: string, fromFile: string): boolean {
  let target: string;
  if (spec.startsWith("@plans/")) target = path.join("supabase/functions/_shared/plans", spec.slice("@plans/".length));
  else if (spec.startsWith(".")) target = path.relative(path.resolve(SRC, ".."), path.resolve(path.dirname(fromFile), spec));
  else target = spec;
  target = target.split(path.sep).join("/").replace(/\.(ts|js|mjs)$/, "");
  return SERVER_ONLY.some((name) => target.endsWith(`_shared/plans/${name}`) || (spec.startsWith("@plans/") && target.endsWith(`/plans/${name}`)));
}

describe("server-only pricing files stay out of the browser", () => {
  const files = walk(SRC);

  it("scans the whole src tree", () => {
    expect(files.length).toBeGreaterThan(20);
  });

  it("no file under src/ imports rates.ts or engine.ts", () => {
    const offenders: string[] = [];
    for (const file of files) {
      const source = fs.readFileSync(file, "utf8");
      for (const spec of specifiers(source)) if (isServerOnly(spec, file)) offenders.push(`${path.relative(SRC, file)} -> ${spec}`);
    }
    expect(offenders).toEqual([]);
  });

  it("the check itself catches the usual ways in", () => {
    const fake = path.join(SRC, "lib/plans/fake.ts");
    const hits = [
      `import { RATES } from "@plans/rates.ts";`,
      `import type { Rates } from "@plans/rates";`,
      `export { costReport } from "@plans/engine.ts";`,
      `const m = await import("@plans/engine.ts");`,
      `import { sellTable } from "../../../supabase/functions/_shared/plans/engine.ts";`,
    ];
    for (const src of hits) expect(specifiers(src).some((s) => isServerOnly(s, fake)), src).toBe(true);
    const fine = [`import { customerPrice } from "@plans/sell.ts";`, `import { takeoff } from "@plans/takeoff.ts";`, `import { x } from "@/lib/estimator/engine-ui";`];
    for (const src of fine) expect(specifiers(src).some((s) => isServerOnly(s, fake)), src).toBe(false);
  });
});
