// Prints what the build machine is, which native packages npm installed, and why
// @swc/core (Vite's React compiler) does or does not load. Never fails the build.
// Added 2026-11-28: Cloudflare Workers Builds fails with "Failed to load native binding"
// since 2026-11-18 while the same commits build on GitHub Actions.
import { createRequire } from "node:module";
import { existsSync, readdirSync } from "node:fs";

const require = createRequire(import.meta.url);
const say = (...a) => console.log("[build-doctor]", ...a);

try {
  const report = typeof process.report?.getReport === "function" ? process.report.getReport() : null;
  say(`node ${process.version} ${process.platform}-${process.arch} glibc=${report?.header?.glibcVersionRuntime || "none"}`);
  say(`npm_config_omit=${process.env.npm_config_omit || ""} npm_config_optional=${process.env.npm_config_optional || ""} CI=${process.env.CI || ""} WORKERS_CI=${process.env.WORKERS_CI || ""}`);
  for (const scope of ["@swc", "@rollup", "@esbuild"]) {
    const dir = `node_modules/${scope}`;
    const names = existsSync(dir) ? readdirSync(dir).filter((n) => /linux|darwin|win32|wasm/.test(n)) : [];
    say(`${scope}: ${names.join(", ") || "(none)"}`);
  }
  try {
    require("@swc/core");
    say("@swc/core loads");
  } catch (e) {
    say("@swc/core FAILS:", e?.message);
    for (const c of [].concat(e?.cause || [])) say("  cause:", String(c?.message || c).split("\n")[0]);
  }
} catch (e) {
  say("could not check:", e?.message);
}
