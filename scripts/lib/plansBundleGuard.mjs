// Price my plans: what must never be inside the iPhone app's bundles (the engine and the 3D panel).
// Kept apart from the build script so the tests can run it without loading esbuild.
//
// The bundle is public: it ships in the app and the repo is public.

import path from "node:path";

/** Files that must never be inside the bundle: our costs and the cost engine (server only). */
export const SERVER_ONLY = [
  "supabase/functions/_shared/plans/engine.ts",
  "supabase/functions/_shared/plans/rates.ts",
  "supabase/functions/_shared/plans/rates.example.ts",
  "supabase/functions/_shared/plans/rates.types.ts",
];

/**
 * What is wrong with a finished bundle, as plain sentences (an empty list means fine).
 * `inputs` are esbuild metafile input paths (relative to the repo), `text` is the output.
 * `packages` names the npm packages the bundle may hold (the engine: none; the 3D panel: three).
 */
export function bundleProblems({ inputs, text }, { packages = [] } = {}) {
  const problems = [];
  for (const file of inputs) {
    const p = file.split(path.sep).join("/");
    if (SERVER_ONLY.some((s) => p === s || p.endsWith(`/${s}`))) problems.push(`server-only file in the bundle: ${p}`);
    if (p.includes("node_modules/") && !packages.some((name) => p.includes(`node_modules/${name}/`))) {
      problems.push(`a package is in the bundle (${packages.length ? `only ${packages.join(", ")} may be` : "the engine uses none"}): ${p}`);
    }
  }
  if (text.includes("rates.ts")) problems.push('the output mentions "rates.ts"');
  return problems;
}
