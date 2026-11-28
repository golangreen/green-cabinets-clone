# Price my plans: build notes for every builder

Read first: `docs/superpowers/specs/2026-11-27-price-my-plans-design.md` (what and why).
Then: `supabase/functions/_shared/plans/types.ts`, `layout.ts`, `catalog.ts` and `src/lib/plans/finishLookup.ts` (done, tested; build on them, do not change their exported shapes without a very good reason; if you must add a field, add it, never rename or remove).

## Working together in one tree

- Repo: `~/Projects/green-cabinets-clone`, branch `price-my-plans`. Several builders work at the same time.
- Only create or edit the files your brief lists. Do not touch another builder's files.
- Never run git commit, checkout, stash, reset, rebase, or push. The lead commits.
- Do not run `npm install` unless your brief says so.
- Tests: `npx vitest run <your test paths> < /dev/null` (always redirect stdin). Test files go in `src/**/__tests__/*.test.ts(x)` (vitest only collects `src/**`).
- Typecheck: `npx tsc -p tsconfig.app.json --noEmit 2>&1 | grep -E "<your paths>"` and fix only yours.
- Imports: shared plan code via `@plans/<file>.ts` (alias to `supabase/functions/_shared/plans`). Inside `_shared/plans` use relative imports WITH the `.ts` extension, no npm, no Deno APIs, no `@/` alias (Deno must run it).
- `rates.ts` and `engine.ts` are SERVER ONLY. No file under `src/` may import them (a test enforces this).
- Disk is tight (about 15 GB free). Do not download big things; clean temp files.

## Backend facts

- Supabase project ref `cqkvrqkelzdctlloobos`, CLI logged in and linked. URL `https://cqkvrqkelzdctlloobos.supabase.co`.
- Deploy a function: `supabase functions deploy <name> --project-ref cqkvrqkelzdctlloobos --no-verify-jwt` (also add `[functions.<name>] verify_jwt = false` to `supabase/config.toml`).
- SQL: `supabase db query --linked "<sql>"`.
- Tables (already live, see `supabase/migrations/20261127120000_plan_quotes.sql`): `plan_quotes`, `plan_events`; private bucket `plan-quotes`.
- Secrets that exist: `GEMINI_API_KEY`, `RESEND_API_KEY` (+ Supabase defaults). Never print, log, or handle key values.
- Gemini models on the key (verified): text/vision `gemini-pro-latest`, `gemini-3.1-pro-preview`, `gemini-3.8-flash`, `gemini-3.5-flash`; images `gemini-3-pro-image`, `gemini-3.1-flash-image`, `gemini-nano-banana-2.1`. "gemini-3.8-pro" does NOT exist.
- Native Gemini REST: `POST https://generativelanguage.googleapis.com/v1beta/models/<model>:generateContent` with header `x-goog-api-key`.
- The browser calls functions at `${SUPABASE_URL}/functions/v1/<name>` with headers `apikey` and `Authorization: Bearer <anon key>`; see `src/integrations/supabase/client.ts` for the URL and key the site already ships.

## Product rules (from the owner)

- Copy is plain, warm, and short. A 4 year old and an 80 year old should both get it. Never "TFL", "decor", "linear feet", "SKU" in customer text ("ft of cabinets", "panel", "finish").
- NO em dashes anywhere (code comments are fine to keep plain too). Use commas, colons, periods.
- Business voice: "we", "us", "Green Cabinets". Never a person's name in customer copy. Never say where or how the work is done (no "our shop", "in-house", "Brooklyn workshop"). "Designed in Bushwick" is fine.
- Suppliers: lead with Tafisa, Shinnoki, Egger. Raphael Stone is countertops only.
- Green Cabinets is the company, not a color: never default to or hero a green kitchen.
- Site look: dark luxury (theme-lux on <html>): charcoal backgrounds, light text, brass accent `#C6A15B` (`text-primary`, `bg-primary`), serif display headings. Use the existing shadcn components in `src/components/ui`.
- Customer plans are private. Test plan sets live outside the repo (private scratch and ~/Downloads/plan-eval-truth for ground truth). Never commit them or upload them anywhere except our own functions.
- The only email address that may appear in code is `orders@greencabinetsny.com`. Extra owner recipients come from the `PLAN_QUOTE_NOTIFY` secret (comma separated) if set.

## Module contracts (who writes what)

Engine (pricing builder):
- `@plans/codes.ts`: `parseCabinetCode(code: string): CabinetCode | null`.
- `@plans/takeoff.ts`: `takeoff(spec: ProjectSpec): Line[]` (uses `layoutArea`; uses `kitchen.cabinets` when present).
- `@plans/sell.ts` (browser-safe): `type SellTable = { version: string; units: Record<string, number>; rangeLow: number; rangeHigh: number; minimum: number }`, `unitKey(line: Line): string`, `customerPrice(spec: ProjectSpec, table: SellTable): CustomerPrice`, `roundPrice(v: number): number`, `paymentSchedule(role: "homeowner" | "designer" | "contractor", total: number): Array<{ label: string; pct: number; amount: number; when: string }>`.
- `@plans/rates.ts` (server only): `interface Rates`, `RATES`.
- `@plans/engine.ts` (server only): `costReport(spec: ProjectSpec, rates?: Rates): CostReport`, `sellTable(rates?: Rates): SellTable`. `costReport(...).customer` must equal `customerPrice(spec, sellTable(rates))` exactly.

Plan reader:
- `supabase/functions/plan-read/index.ts`: POST `{ action: "triage", pages: [{ index, image (base64 JPEG, no data: prefix), width, height }] }` returns `{ pages: PlanPage[] }`; POST `{ action: "read", pages: [...], context?: string }` returns `PlanRead`.
- `src/lib/plans/pdf.ts`: `loadPlanFiles(files: File[], onProgress?): Promise<PlanPageImage[]>` where `PlanPageImage = { index: number; fileName: string; pageNo: number; width: number; height: number; getImage(longSide: number, type?: "image/jpeg" | "image/png"): Promise<{ blob: Blob; base64: string; width: number; height: number }> }`.
- `src/lib/plans/readPlans.ts`: `readPlans(pages: PlanPageImage[], onProgress?: (p: { stage: "triage" | "reading" | "done"; message: string; fraction: number }) => void): Promise<PlanRead>`.

3D:
- `src/lib/plans/render3d/index.ts`: `createPlanScene(container: HTMLElement, opts?: { interactive?: boolean; background?: string }): PlanScene` with `show(layout: AreaLayout, materials: Materials): Promise<void>` (resolves when textures are loaded), `setView(view: "angle" | "front" | "top"): void`, `capture(opts: { width: number; height: number; view?: "angle" | "front" | "top" }): Promise<Blob>`, `resize(): void`, `dispose(): void`.
- Worker route `/swatch?u=<url>&w=<px>` in `worker/index.ts` (allow-listed supplier hosts only, cached). `swatchUrl()` in finishLookup.ts already points at it.

Drawings:
- `src/lib/plans/drawings/index.ts`: `planSvg(layout: AreaLayout, opts?: { theme?: "light" | "dark"; width?: number }): string`, `elevationSvg(layout: AreaLayout, runIndex: number, opts?: { theme?: "light" | "dark"; materials?: Materials; width?: number }): string`, `markPage(image: CanvasImageSource & { width: number; height: number }, marks: Array<{ tag: string; kind: AreaKind; box: [number, number, number, number] }>, opts?: { maxSide?: number }): HTMLCanvasElement`, `cropArea(image, box, opts?: { pad?: number; maxSide?: number }): HTMLCanvasElement`, `formatFtIn(inches: number): string`, `plainLength(inches: number): string`, `svgToPng(svg: string, width: number): Promise<Blob>`.

Backend:
- `supabase/functions/plan-quote/index.ts`: POST actions `table`, `create`, `finalize`, `get`, `review`, `reprice`, `send-final`, `status` (details in that builder's brief).
- `supabase/functions/plan-render/index.ts`: AI photo renderings after submit.
- `src/lib/plans/api.ts`: typed browser client for both + `uploadFile(signedUrl, blob)`.

Screens:
- `/price-my-plans` customer flow (customer flow builder).
- `/price-my-plans/p/:id?k=` proposal page and `/price-my-plans/review/:id?k=` owner review page (proposal and review builder).
