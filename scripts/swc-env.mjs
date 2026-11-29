// Finds environment settings under which @swc/core (Vite's React compiler) loads.
//
// swc's Linux package unpacks its native compiler into a cache first and checks that no
// other user could swap it. On Cloudflare Workers Builds (WORKERS_CI=1) that check fails
// for the default cache ("Failed to load native binding", every build since 2026-11-18).
// swc documents these settings (docs/native-addon-carriers.md in swc-project/swc):
//   SWC_NATIVE_BINDING_CACHE=<absolute dir> | 0 (unique temporary image)
//   SWC_NATIVE_BINDING_CACHE_SKIP_SECURITY_CHECK=1 (isolated build machines)
// Each candidate is tried in a throwaway Node process; nothing here loads swc itself.
import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import path from "node:path";

/** The settings tried in order: as-is first, then swc's documented options. */
export function swcCandidates(root = process.cwd()) {
  const cache = path.resolve(root, "node_modules/.cache/swc-native");
  return [
    {},
    { SWC_NATIVE_BINDING_CACHE_SKIP_SECURITY_CHECK: "1" },
    { SWC_NATIVE_BINDING_CACHE: cache },
    { SWC_NATIVE_BINDING_CACHE: cache, SWC_NATIVE_BINDING_CACHE_SKIP_SECURITY_CHECK: "1" },
    { SWC_NATIVE_BINDING_CACHE: "0" },
    { SWC_NATIVE_BINDING_CACHE: "0", SWC_NATIVE_BINDING_CACHE_SKIP_SECURITY_CHECK: "1" },
    { XDG_CACHE_HOME: cache, TMPDIR: cache, SWC_NATIVE_BINDING_CACHE_SKIP_SECURITY_CHECK: "1" },
  ];
}

const PROBE = `try { require("@swc/core"); console.log("ok") } catch (e) { console.log("FAIL " + e.message + [].concat(e.cause || []).map((c) => " | " + String(c && c.message || c).split("\\n")[0]).join("")) }`;

/** Try one candidate in a child process. */
export function probeSwc(env, root = process.cwd()) {
  if (env.SWC_NATIVE_BINDING_CACHE && env.SWC_NATIVE_BINDING_CACHE !== "0") mkdirSync(env.SWC_NATIVE_BINDING_CACHE, { recursive: true, mode: 0o700 });
  const r = spawnSync(process.execPath, ["-e", PROBE], { cwd: root, env: { ...process.env, ...env }, encoding: "utf8", timeout: 60_000 });
  const out = `${r.stdout || ""}${r.stderr || ""}`.trim();
  return { ok: out.startsWith("ok"), out: out.slice(0, 600) };
}

/**
 * The first candidate under which swc loads, or null. `log` gets one line per try.
 */
export function findSwcEnv(log = () => {}, root = process.cwd()) {
  for (const env of swcCandidates(root)) {
    const r = probeSwc(env, root);
    log(`${JSON.stringify(env)} -> ${r.ok ? "loads" : r.out}`);
    if (r.ok) return env;
  }
  return null;
}
