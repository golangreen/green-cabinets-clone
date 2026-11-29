// Prints what the build machine is, which native packages npm installed, and which swc
// cache settings let @swc/core (Vite's React compiler) load. Never fails the build.
// Added 2026-11-28 for Cloudflare Workers Builds ("Failed to load native binding" since
// 2026-11-18 while the same commits build on GitHub Actions). See scripts/swc-env.mjs.
import { existsSync, readdirSync, statSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { findSwcEnv } from "./swc-env.mjs";

const say = (...a) => console.log("[build-doctor]", ...a);

try {
  const report = typeof process.report?.getReport === "function" ? process.report.getReport() : null;
  say(`node ${process.version} ${process.platform}-${process.arch} glibc=${report?.header?.glibcVersionRuntime || "none"} uid=${process.getuid?.()}`);
  say(`CI=${process.env.CI || ""} WORKERS_CI=${process.env.WORKERS_CI || ""} HOME=${process.env.HOME || ""} XDG_CACHE_HOME=${process.env.XDG_CACHE_HOME || ""} TMPDIR=${process.env.TMPDIR || ""}`);
  for (const scope of ["@swc", "@rollup", "@esbuild"]) {
    const dir = `node_modules/${scope}`;
    const names = existsSync(dir) ? readdirSync(dir).filter((n) => /linux|darwin|win32|wasm/.test(n)) : [];
    say(`${scope}: ${names.join(", ") || "(none)"}`);
  }
  if (process.platform === "linux") {
    for (const d of ["/", "/opt", "/opt/buildhome", "/opt/buildhome/.cache", "/tmp"]) {
      try {
        const s = statSync(d);
        say(`${d} mode=${(s.mode & 0o7777).toString(8)} uid=${s.uid}`);
      } catch {
        say(`${d} missing`);
      }
    }
    try {
      const mounts = execFileSync("sh", ["-c", "grep -E ' (/|/tmp|/opt[^ ]*) ' /proc/mounts || true"], { encoding: "utf8" });
      for (const line of mounts.trim().split("\n").filter(Boolean)) say(`mount ${line.split(" ").slice(1, 4).join(" ")}`);
    } catch {
      /* ignore */
    }
  }
  const env = findSwcEnv((line) => say(`swc ${line}`));
  say(env ? `swc loads with ${JSON.stringify(env)}` : "swc loads with NO candidate");
} catch (e) {
  say("could not check:", e?.message);
}
