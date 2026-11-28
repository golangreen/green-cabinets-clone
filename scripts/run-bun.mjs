// Runs each TypeScript script with bun, always the same pinned copy from npm, so this Mac,
// GitHub Actions and Cloudflare Workers Builds run the build the same way. (Cloudflare's
// build image ships its own bun; builds that used it failed from 2026-11-18 on while the
// same commits built fine on GitHub Actions with npm's bun.)
import { execFileSync } from "node:child_process";

const BUN = "bun@1.4.5";
for (const script of process.argv.slice(2)) execFileSync("npx", ["--yes", BUN, "run", script], { stdio: "inherit" });
