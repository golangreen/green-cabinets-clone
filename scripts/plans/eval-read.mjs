#!/usr/bin/env node
// Price my plans: plan reader eval.
//
// Renders the test plan sets to JPEG (pymupdf), runs the real browser pipeline
// (src/lib/plans/readPlans.ts) against the DEPLOYED plan-read function, and
// scores the result against hand-read ground truth in ~/Downloads/plan-eval-truth/*.json
// (private: real client projects; override with PLAN_EVAL_TRUTH).
//
// Each set costs model calls: 1 for a read or a triage batch, 2 when the first answer fails.
// On Google's free plan (read_mode "free") there are about 20 a day for each model, for everyone
// together, customers too: run one set at a time (--sets). Google may read what is sent there, so
// never send a client's plan in that mode. Use our own made-up plans instead, which hold their
// own truth: PLAN_EVAL_TRUTH=scripts/plans/samples --plans <dir with them drawn by draw_plan.py>.
//
// usage:
//   node scripts/plans/eval-read.mjs --plans <dir with the pdfs> --out <scratch dir> \
//     --python <python with pymupdf> --token-file <eval token file> \
//     [--sets set-a,set-b] [--model gemini-3.1-pro-preview] \
//     [--media high|medium|low] [--thinking high|low] [--no-text] [--label name] [--rescore <result.json>]
//
// Never commit plan images or results: --out must be outside the repo.
// Scores: what stands where on every wall (arrangement.mjs; for truths with an `expect`: order,
// kinds and widths, lists read the wrong way round), areas found vs truth, kitchen total cabinet run error (peninsula included), vanity width
// error (exact = within 1/2 in), vanity mount, closet length error, cabinet code recall, and
// whether the read was partial (pages skipped or failed).

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import { scoreArrangement } from "./arrangement.mjs";
// Ground truth describes real client projects, so it lives outside the (public) repo.
const TRUTH = process.env.PLAN_EVAL_TRUTH || path.join(os.homedir(), "Downloads", "plan-eval-truth");
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "../..");

function args() {
  const a = process.argv.slice(2);
  const o = { sets: "", model: "", media: "", thinking: "", text: true, label: "", rescore: "" };
  for (let i = 0; i < a.length; i++) {
    const k = a[i];
    const v = () => a[++i];
    if (k === "--plans") o.plans = v();
    else if (k === "--out") o.out = v();
    else if (k === "--python") o.python = v();
    else if (k === "--token-file") o.tokenFile = v();
    else if (k === "--sets") o.sets = v();
    else if (k === "--model") o.model = v();
    else if (k === "--media") o.media = v();
    else if (k === "--thinking") o.thinking = v();
    else if (k === "--no-text") o.text = false;
    else if (k === "--label") o.label = v();
    else if (k === "--rescore") o.rescore = v();
    else if (k === "--endpoint") o.endpoint = v();
  }
  return o;
}

const opt = args();
if (!opt.rescore && (!opt.plans || !opt.out || !opt.python || !opt.tokenFile)) {
  console.error("need --plans, --out, --python and --token-file (see the header of this file)");
  process.exit(2);
}
if (opt.out && path.resolve(opt.out).startsWith(repo)) {
  console.error("--out must be outside the repo (plan images are private)");
  process.exit(2);
}

const ENDPOINT = opt.endpoint || "https://cqkvrqkelzdctlloobos.supabase.co/functions/v1/plan-read";

// ---------------------------------------------------------------- scoring

const kitchenRun = (k) => {
  if (!k) return 0;
  const corners = k.shape === "L" ? 1 : k.shape === "U" ? 2 : 0;
  return k.walls.reduce((s, w) => s + w, 0) - corners * 24 + (k.island?.length || 0) + (k.peninsula?.length || 0);
};
/** Shapes a read counts as: a peninsula adds a leg (one-wall + peninsula reads as an L, L + peninsula as a U). */
const shapesOf = (k) => (!k.peninsula ? [k.shape] : k.shape === "one-wall" ? ["one-wall", "L"] : k.shape === "L" ? ["L", "U"] : [k.shape]);
const sizeOf = (a) =>
  a.kind === "kitchen" ? kitchenRun(a.kitchen)
  : a.kind === "vanity" ? a.vanity?.width || 0
  : a.kind === "closet" ? (a.closet?.walls || []).reduce((s, w) => s + w, 0)
  : a.kind === "paneling" ? a.paneling?.length || 0
  : a.kind === "builtin" ? a.builtin?.length || 0
  : a.kind === "bar" ? a.bar?.length || 0
  : 0;
const truthSize = (t) => t.run ?? t.width ?? t.length ?? 0;
const onPage = (a, page) => page === undefined || (a.sources || []).some((s) => s.page === page);
const canon = (c) => String(c).toUpperCase().replace(/["'\s]/g, "");

function relErr(pred, truth, alts = []) {
  const opts = [truth, ...alts].filter((v) => v > 0);
  return Math.min(...opts.map((t) => Math.abs(pred - t) / t));
}

export function score(truth, read) {
  const areas = read.areas || [];
  const used = new Set();
  const rows = [];
  // Required first, then optional; nearest size on the right page wins.
  const order = [...truth.areas].sort((a, b) => (a.optional ? 1 : 0) - (b.optional ? 1 : 0));
  for (const t of order) {
    const kinds = [t.kind, ...(t.alsoKinds || [])];
    const cands = areas
      .map((a, i) => ({ a, i }))
      .filter(({ a, i }) => !used.has(i) && kinds.includes(a.kind))
      .map(({ a, i }) => ({ a, i, page: onPage(a, t.page) ? 0 : 1, err: truthSize(t) ? relErr(sizeOf(a), truthSize(t), t.runAlt) : 0 }))
      .sort((x, y) => x.page - y.page || x.err - y.err);
    const hit = cands[0];
    const row = { truth: t.name, kind: t.kind, optional: !!t.optional, found: !!hit, want: truthSize(t) };
    if (hit) {
      used.add(hit.i);
      row.got = hit.a.name;
      row.size = Math.round(sizeOf(hit.a) * 100) / 100;
      row.err = Math.round(hit.err * 1000) / 10; // percent
      row.conf = hit.a.confidence;
      if (hit.a.check) row.check = hit.a.check;
      if (t.kind === "vanity" && hit.a.vanity) {
        row.exact = Math.abs(hit.a.vanity.width - t.width) <= 0.5;
        row.sinksOk = !t.sinks || t.sinks.includes(hit.a.vanity.sinks);
        row.mountOk = !t.mount || t.mount === hit.a.vanity.mount;
        row.depth = hit.a.vanity.depth;
      }
      if (t.kind === "kitchen" && hit.a.kitchen) {
        const k = hit.a.kitchen;
        row.shape = k.peninsula ? `${k.shape}+peninsula` : k.shape;
        row.walls = k.walls;
        row.island = k.island ? k.island.length : null;
        if (k.peninsula) row.peninsula = k.peninsula.length;
        // a file about one kitchen has its `expect` at the top
        const expect = t.expect || (truth.areas.filter((x) => x.kind === "kitchen").length === 1 && truth.expect);
        if (expect) row.arrangement = scoreArrangement(expect, k);
        row.shapeOk = !t.shape || shapesOf(k).some((x) => t.shape.includes(x));
        if (t.peninsula !== undefined) row.peninsulaOk = !!t.peninsula === !!k.peninsula;
        if (t.uppers !== undefined) row.uppersOk = t.uppers === k.uppers;
        if (t.upperHeight) row.upperHeightOk = t.upperHeight === k.upperHeight;
        if (t.island !== undefined) row.islandOk = !!t.island === !!k.island;
        if (t.codes) {
          const got = (k.cabinets || []).flatMap((c) => Array.from({ length: c.qty || 1 }, () => ({ code: canon(c.code), kind: c.kind, width: c.width })));
          const want = [...t.codes.base, ...t.codes.tall, ...t.codes.wall].map(canon);
          const pool = got.map((g) => g.code);
          let hits = 0;
          for (const w of want) {
            const j = pool.findIndex((g) => g === w || g.startsWith(w) || w.startsWith(g));
            if (j >= 0) {
              hits++;
              pool.splice(j, 1);
            }
          }
          const sum = (kind) => got.filter((g) => g.kind === kind).reduce((s, g) => s + (g.width || 0), 0);
          row.codes = {
            recall: Math.round((hits / want.length) * 100),
            listed: got.length,
            base: `${sum("base")} vs ${t.codes.baseWidth}`,
            tall: `${sum("tall")} vs ${t.codes.tallWidth}`,
            wall: `${sum("wall")} vs ${t.codes.wallWidth}`,
          };
        }
      }
    }
    rows.push(row);
  }
  const req = rows.filter((r) => !r.optional);
  const extras = areas.filter((_, i) => !used.has(i)).map((a) => `${a.kind}: ${a.name} (${Math.round(sizeOf(a))})`);
  const kit = rows.filter((r) => r.kind === "kitchen" && r.found);
  const van = rows.filter((r) => r.kind === "vanity" && r.found && !r.optional);
  const tol = (r) => truth.areas.find((t) => t.name === r.truth)?.tolerance ?? 0.1;
  const mounts = van.filter((r) => r.mountOk !== undefined);
  return {
    set: truth.set,
    outcome: read.source?.read || "ai",
    ...(read.skippedPages?.length ? { skippedPages: read.skippedPages } : {}),
    ...(read.failedPages?.length ? { failedPages: read.failedPages, failedCode: read.failedCode } : {}),
    found: `${req.filter((r) => r.found).length}/${req.length}`,
    sizedOk: `${req.filter((r) => r.found && (r.kind === "vanity" ? r.exact : r.err / 100 <= tol(r))).length}/${req.length}`,
    ...(kit.some((r) => r.arrangement) ? { arranged: `${kit.filter((r) => r.arrangement?.right).length}/${kit.filter((r) => r.arrangement).length}` } : {}),
    kitchenRunErr: kit.length ? kit.map((r) => `${r.err}%`).join(", ") : "-",
    vanityExact: van.length ? `${van.filter((r) => r.exact).length}/${van.length}` : "-",
    vanityMount: mounts.length ? `${mounts.filter((r) => r.mountOk).length}/${mounts.length}` : "-",
    extras,
    rows,
  };
}

// ---------------------------------------------------------------- running

function renderPages(pdf, dir, longSide, pages, box) {
  const outp = execFileSync(opt.python, ["-I", path.join(here, "render_pages.py"), pdf, dir, String(longSide), pages ? pages.join(",") : "", ...(box ? [box.join(",")] : [])], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  return outp.trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
}

function pageCount(pdf, dir) {
  // render_pages writes text.json for every page on first use; render page 0 to create it.
  renderPages(pdf, dir, 400, [0]);
  return JSON.parse(readFileSync(path.join(dir, "text.json"), "utf8")).length;
}

/** PlanPageImage objects backed by pymupdf renders (same contract as src/lib/plans/pdf.ts). */
function planPages(pdf, dir, useText) {
  const n = pageCount(pdf, dir);
  const sheets = renderPages(pdf, dir, 400);
  const draw = (i, longSide, box) => {
    const [meta] = renderPages(pdf, dir, longSide, [i], box);
    return { blob: null, base64: readFileSync(meta.file).toString("base64"), width: meta.width, height: meta.height };
  };
  const texts = JSON.parse(readFileSync(path.join(dir, "text.json"), "utf8"));
  return Array.from({ length: n }, (_, i) => ({
    index: i,
    fileName: path.basename(pdf),
    pageNo: i + 1,
    width: 0,
    height: 0,
    getImage: async (longSide) => draw(i, longSide),
    // close-ups of big sheets only, as in the browser
    ...(sheets[i].long > 1440 ? { getPart: async (box, longSide) => draw(i, longSide, box) } : {}),
    ...(useText ? { getText: async () => texts[i] || "" } : {}),
  }));
}

async function run() {
  if (opt.rescore) {
    const res = JSON.parse(readFileSync(opt.rescore, "utf8"));
    const truth = JSON.parse(readFileSync(path.join(TRUTH, `${res.set}.json`), "utf8"));
    console.log(JSON.stringify(score(truth, res.read), null, 1));
    return;
  }
  const { readPlans } = await import(path.join(repo, "src/lib/plans/readPlans.ts"));
  const token = readFileSync(opt.tokenFile, "utf8").trim();
  const truths = readdirSync(TRUTH)
    .filter((f) => f.endsWith(".json"))
    .map((f) => JSON.parse(readFileSync(path.join(TRUTH, f), "utf8")))
    .filter((t) => !opt.sets || opt.sets.split(",").includes(t.set));
  mkdirSync(opt.out, { recursive: true });
  const summary = [];
  let stopAfter = false;
  for (const truth of truths) {
    if (stopAfter) {
      console.warn(`skip ${truth.set}: the reader is busy or limited, try again after the quota resets`);
      continue;
    }
    const pdf = path.isAbsolute(truth.file) ? truth.file : path.join(opt.plans, truth.file);
    if (!existsSync(pdf)) {
      console.warn(`skip ${truth.set}: ${pdf} not found`);
      continue;
    }
    const dir = path.join(opt.out, "pages", truth.set);
    mkdirSync(dir, { recursive: true });
    const pages = planPages(pdf, dir, opt.text);
    const debug = [];
    // Wrap fetch to keep the function's _debug (tokens, time) that readPlans drops.
    const wrapped = async (url, init) => {
      const t0 = Date.now();
      let res;
      let text;
      try {
        res = await fetch(url, init);
        text = await res.text();
      } catch (e) {
        debug.push({ action: JSON.parse(init.body).action, ms: Date.now() - t0, error: `client: ${e.name || e.message}` });
        throw e;
      }
      try {
        const j = JSON.parse(text);
        const body = JSON.parse(init.body);
        debug.push({ action: body.action, pages: body.pages?.length, status: res.status, ms: Date.now() - t0, ...(j._debug || {}), error: j.error, code: j.code });
      } catch {
        debug.push({ status: res.status, ms: Date.now() - t0, error: "bad json" });
      }
      return new Response(text, { status: res.status, headers: res.headers });
    };
    const extra = {};
    if (opt.model) extra.model = opt.model;
    const options = {};
    if (opt.media) options.media = opt.media;
    if (opt.thinking) options.thinking = opt.thinking;
    if (!opt.text) options.text = false;
    if (Object.keys(options).length) extra.options = options;
    const t0 = Date.now();
    let read;
    let error;
    try {
      read = await readPlans(pages, (p) => process.stderr.write(`\r${truth.set}: ${p.message.padEnd(60)}`), {
        endpoint: ENDPOINT,
        headers: { "x-plan-eval": token },
        extra,
        fetch: wrapped,
      });
    } catch (e) {
      error = e.code ? `${e.code}: ${e.message}` : e.message;
      // Out of quota: every later set would fail the same way and still spend a call each.
      if (e.code === "busy" || e.code === "limit") stopAfter = true;
    }
    process.stderr.write("\n");
    const ms = Date.now() - t0;
    const result = { set: truth.set, label: opt.label, model: opt.model || "default", options, ms, debug, error, read };
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    writeFileSync(path.join(opt.out, `${truth.set}-${opt.label || opt.model || "default"}-${stamp}.json`), JSON.stringify(result, null, 1));
    const s = read ? score(truth, read) : { set: truth.set, error };
    const usage = debug.reduce((u, d) => ({ prompt: u.prompt + (d.usage?.prompt || 0), output: u.output + (d.usage?.output || 0) + (d.usage?.thoughts || 0) }), { prompt: 0, output: 0 });
    summary.push({ ...s, seconds: Math.round(ms / 1000), tokens: usage, calls: debug.map((d) => `${d.action}:${d.pages}p ${Math.round(d.ms / 1000)}s${d.error ? ` ERR ${d.code || ""} ${d.error}` : ""}`) });
    console.log(JSON.stringify(summary[summary.length - 1], null, 1));
  }
  writeFileSync(path.join(opt.out, `summary-${opt.label || opt.model || "default"}-${Date.now()}.json`), JSON.stringify(summary, null, 1));
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
