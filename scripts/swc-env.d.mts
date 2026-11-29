// Types for scripts/swc-env.mjs (imported by vite.config.ts).
export function swcCandidates(root?: string): Array<Record<string, string>>;
export function probeSwc(env: Record<string, string>, root?: string): { ok: boolean; out: string };
export function findSwcEnv(log?: (line: string) => void, root?: string): Record<string, string> | null;
