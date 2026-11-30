# App: website tabs back, Price my plans as its own tab. Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Green Cabinets iPhone app gets build 14's website tabs back (Home, Our work, Materials, Contact) and a new native "Price my plans" tab that does what greencabinetsny.com/price-my-plans does, at the same price to the cent. The app's old builder is removed.

**Architecture:**
- **Screens:** native SwiftUI.
- **Engine:** the website's shared TypeScript (layout, takeoff, sell, drawings, finish catalog, read merging) is bundled with esbuild and runs in JavaScriptCore. It is exposed as one JSON-in/JSON-out function.
- **3D panel:** the website's three.js renderer runs in a canvas-only WKWebView. It is loaded from the app bundle through a custom URL scheme, and the same scheme proxies /swatch.
- **Native work:** PDFs, network, reading orchestration, drafts and sending are Swift.

**Tech Stack:**
- Web: TypeScript, esbuild (already in node_modules), vitest.
- iOS: Swift 6 / SwiftUI, iOS 17+.
- Apple frameworks: JavaScriptCore, WebKit, PDFKit, ImageIO, VisionKit, SafariServices.
- Server: Supabase edge functions (Deno).

**Spec:** docs/superpowers/specs/2026-11-30-app-price-my-plans-tab-design.md. Read it first; this plan argues from it.

## Global Constraints

- **Repo** `~/Projects/green-cabinets-clone`:
  - Work on branch `app-price-my-plans`; merge to main at the end (Task 15).
  - The GitHub repo is PUBLIC. Never commit, print or bundle `supabase/functions/_shared/plans/rates.ts` or any number from it.
  - Nothing under `src/` may import `engine.ts` or `rates.ts` (guard.test.ts).
- **iOS project:** `ios-native/GreenCabinets.xcodeproj`.
  - `GreenCabinets/` is a synchronized folder, so new Swift and resource files need no pbxproj edits.
  - Resources in it are copied flat into the bundle, so file names must be unique.
- iOS 17 minimum; SwiftUI; dark only; theme from `Theme/Theme.swift` and `Theme/Components.swift` (Brand, Space, Motion, SectionHeader, ActionRow, `.page()`).
- **Copy rules:**
  - No em dashes anywhere.
  - Plain words for a client aged 4 to 80.
  - One brass (primary) button per screen, for the next step.
  - Every gesture also has a visible button.
  - One name per thing: the tab and builder are always "Price my plans".
  - Never "Add to quote" or "Add to my kitchen".
- Never put 646-549-3955 in the app. Text us uses +1 718-804-5488, as today.
- **Supabase:** functions base `https://cqkvrqkelzdctlloobos.supabase.co/functions/v1/`. Publishable key and headers as in `Model/Sender.swift` (`apikey`, `Authorization: Bearer`). Send no Origin header.
- **Limits** (from the web, keep identical):
  - 12 plan files, 150 MB each.
  - Triage batches of 40 pages at 768 px; reads of up to 8 pages at 2200 px with text up to 6000 chars; at most 3 reads.
  - JPEG 0.85, 16 MP cap.
  - Uploads: 25 MB a file, 40 files, 120 MB per design.
  - Send limits: 6 an hour, 10 a day.
- **Engine updates:** the engine ships inside the app build and is never downloaded. Any engine call that throws shows "We'll confirm the price by email" for that room and never blocks sending.
- **Consent line, exact text:** "Google's AI reads your plans to find the rooms and sizes. Nothing else is shared."
- **Version:** stays 1.1; `CURRENT_PROJECT_VERSION` becomes 16.
- **Builds and simulators:**
  - Build with the default `xcodebuild` (Xcode 27.2).
  - The Mac is shared and heavily loaded. Boot only one simulator at a time and shut it down after.
  - Poll for screenshots; never use a fixed sleep. Check `df -h /System/Volumes/Data` before archiving (needs 8 GB free).
- **Owner approval:** nothing goes to App Review and no store screenshots change without the owner's OK. TestFlight is allowed.

## Review Focus

1. **3D process killed:** the WebKit content process is killed for memory while on Materials or Design (common on iPhone with big textures). The 3D panel must reload by itself and show the same room and view again, never stay blank. The test is in Task 8.
2. **Huge PDF:** a 150 MB, 120-page PDF must not run the app out of memory. Pages are rendered one at a time inside `autoreleasepool`, and nothing keeps more than one full-size page image in memory. The test is in Task 5.
3. **Killed mid-send:** the app is killed or backgrounded during Send. On relaunch the draft is intact on the Send step with the contact details filled in; nothing is lost and nothing crashes. The test is in Task 9.
4. **Offline price:** with no network when the price is first needed, the price bar uses a cached sell table of any age. With no cache at all it says "The price needs an internet connection", never $0. The test is in Task 4.
5. **Largest text size:** at the largest Dynamic Type size, every room editor field and picker stays usable: labels wrap, nothing truncates, steppers stay tappable. The check is in Task 11.

---

## File Structure

**Web repo (TypeScript):**
- `src/lib/plans/areas.ts` (new). Pure area helpers moved out of store.ts:
  - `newAreaId`, `makeArea`, `completeArea`
  - `specFromRead`: the pure part of store.ts `loadRead`
  - store.ts re-exports and calls them.
- `src/lib/plans/native/engine.ts` (new). The app's engine API: `GCPlans.call(name, json) -> json`.
- `src/lib/plans/native/panel.ts` and `panel.html` (new). The 3D and raster page: `window.gcPanel`.
- `scripts/build-ios-plans.mjs` (new), plus npm script `build:ios-plans`. Writes three files to `ios-native/GreenCabinets/Resources/Plans/`:
  - `plans-engine.js`
  - `plans-panel.html`
  - `plans-panel.js`
- `src/lib/plans/__tests__/nativeEngine.test.ts` (new). The contract and the parity test.
- **Server:**
  - `supabase/migrations/20261130120000_plan_channel.sql`
  - `supabase/functions/_shared/plans-server/validate.ts`
  - `supabase/functions/_shared/plans-server/pay.ts`
  - `supabase/functions/plan-quote/index.ts`

**iOS, UI-free core** (`ios-native/GreenCabinets/Plans/Core/`). Also compiled for macOS by the check harness, so it imports only Foundation, JavaScriptCore, CoreGraphics, ImageIO, PDFKit, UniformTypeIdentifiers and Observation; no UIKit or SwiftUI.
- `PlanTypes.swift`: Codable mirror of types.ts, plus `JSONValue`.
- `PlansEngine.swift`: the JSContext host.
- `PlansAPI.swift`: plan-read, plan-quote, plan-render, uploads, sell table cache.
- `PlanFiles.swift`: the plan file store, PDF and image pages.
- `PlanReader.swift`: reading orchestration (mirrors readPlans.ts).
- `PlanFlow.swift`: `@Observable` flow state, step rules and draft persistence.
- `PlanSender.swift`: create, upload and finalize orchestration behind a `DesignPictures` protocol.

**iOS UI** (`ios-native/GreenCabinets/Plans/UI/`):
- `PriceMyPlansView.swift`, `StepBar.swift`, `PriceBar.swift`
- `PlansStepView.swift`, `CheckStepView.swift`, `AreaEditorView.swift`, `AddRoomSheet.swift`
- `MaterialsStepView.swift`, `FinishPickers.swift`
- `DesignStepView.swift`, `SendStepView.swift`, `SentView.swift`
- `PlanPanel.swift`: WKWebView host, scheme handler and bridge; it implements `DesignPictures`.

**iOS harness:** `ios-native/PlansCheck/main.swift` and `ios-native/scripts/plans-check.sh`. These sit outside the synced folder; the script compiles `Plans/Core/*.swift` with PlansCheck for macOS and runs it.

**Website app restore:**
- Files changed by build 15 go back to commit `bb57fde7` (build 14), then get edited.
- The old builder files are deleted (Task 10).

---

### Task 1: Pure area helpers out of the store

**Files:**
- Create: `src/lib/plans/areas.ts`
- Modify: `src/lib/plans/store.ts:148-198` and the `loadRead` setter at about 302-330
- Test: `src/lib/plans/__tests__/areas.test.ts`

**Interfaces:**
- Produces:
  - `newAreaId(): string`
  - `makeArea(kind: AreaKind, existing?: Area[]): Area`
  - `completeArea(a: Area): Area`
  - `specFromRead(spec: ProjectSpec, read: PlanRead, opts: { append?: boolean; totalPages?: number }): ProjectSpec`. This is the exact spec result of today's `loadRead`: areas, projectType and source. The setter keeps only its non-spec state (readStatus, reached and so on).

- [ ] **Step 1: Write the failing tests.**
  - `areas.ts` exports the four functions.
  - `makeArea("vanity")` → `vanity` equals `{ width: 36, depth: 21, sinks: 1, mount: "floating" }`.
  - `specFromRead` on the fixture used in store.test.ts gives the same `spec` that `usePlanFlow.getState().loadRead` produces.
  - The source text of areas.ts contains neither `zustand` nor `react`.
- [ ] **Step 2: Run them and confirm they fail.** Run `npx vitest run src/lib/plans/__tests__/areas.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Move the code.** Move the bodies from store.ts into areas.ts unchanged. store.ts re-exports them and `loadRead` calls `specFromRead`.
- [ ] **Step 4: Run the plans suites and confirm they pass.** Run `npx vitest run src/lib/plans src/components/plans src/pages/plans`. Expected: all pass, including store.test.ts unchanged.
- [ ] **Step 5: Commit.** `git commit -m "Price my plans: pure area helpers in areas.ts (shared with the iPhone app)"`

### Task 2: The engine bundle and parity test

**Files:**
- Create: `src/lib/plans/native/engine.ts`, `scripts/build-ios-plans.mjs`, `src/lib/plans/__tests__/nativeEngine.test.ts`
- Modify: `package.json` (script `build:ios-plans`), `src/lib/plans/readPlans.ts` (export `contextFrom`)
- Generated, committed: `ios-native/GreenCabinets/Resources/Plans/plans-engine.js`

**Interfaces:**
- Produces a global `GCPlans`, with `GCPlans.call(name: string, argsJson: string): string`. It always returns JSON: either `{"ok": <result>}` or `{"error": "<message>"}`, and it never throws across the bridge.

| name | args | result (source function) |
|---|---|---|
| `version` | `{}` | `{ commit, built }` (esbuild `define`) |
| `makeArea` | `{ kind, existing }` | `Area` |
| `completeArea` | `{ area }` | `Area` |
| `specFromRead` | `{ spec, read, append?, totalPages? }` | `ProjectSpec` |
| `layout` | `{ area }` | `AreaLayout` (layoutArea) |
| `price` | `{ spec, table }` | `CustomerPrice \| null` (`withHandPricing(spec, customerPrice(spec, table))`; move `withHandPricing` from price.ts into a React-free module if needed) |
| `schedule` | `{ role, total, install }` | paymentSchedule rows |
| `drawings` | `{ area }` | `[{ title, svg, width, height }]`: the plan first, then one elevation per run, in the same order and titles as DesignStep |
| `catalog` | `{}` | `{ doors, hardware, leadFinishes, finishTabs:[{id,label,blurb,items}], leadCounters, counters, paints }` (FinishInfo objects; tabs and blurbs as in MaterialPickers.tsx) |
| `finish` | `{ id }` | `FinishInfo \| null` |
| `words` | `{ install }` | `{ areas: AREA_WORDS, doors: DOOR_WORDS, hardware: HARDWARE_WORDS, included, notIncluded, privacy, photoAI, readerOff, busy, timing: TIMING_WORDS }` |
| `describe` | `{ area }` | `{ summary: areaSummary, check: checkWords }` |
| `checks` | `{ checks }` | customerChecks |
| `planReads` | `{ pages, perRead, maxReads }` | `{ groups, skipped }` |
| `normRead` | `{ res, indexes, model }` | `PlanRead` |
| `combineReads` | `{ reads, triaged? }` | `PlanRead` |
| `context` | `{ areas }` | `string` (contextFrom) |

- The build is esbuild IIFE with `--global-name=GCPlans`, `--platform=neutral`, `--minify`, target es2020, and `--define:process.env.NODE_ENV='"production"'`. Aliases are `@plans` → `supabase/functions/_shared/plans` and `@` → `src`.
- **Build guard:** the build fails if the output contains the string `rates.ts`, or if esbuild's metafile lists `engine.ts` or `rates.ts` as an input.

- [ ] **Step 1: Write the failing tests** in nativeEngine.test.ts.
  - **(a) Contract:** each name in the table returns `{ok}` for a valid fixture. An unknown name returns `{error}`.
  - **(b) Parity:**
    - Run `node scripts/build-ios-plans.mjs --engine-only --out <tmpdir>`.
    - Load the bundle in `node:vm` (fresh context, no `process`).
    - For each spec in the existing judge fixtures (`src/lib/plans/__tests__` kitchen, vanity, closet, paneling, builtin and bar fixtures, plus the 100-kitchen sweep seed), `JSON.parse(call("price", …)).ok` deep-equals `withHandPricing(spec, customerPrice(spec, table))`.
    - The table is built from `rates.example.ts` through the test's existing example-table helper.
  - **(c) Guard:** the metafile inputs exclude engine.ts and rates.ts.
- [ ] **Step 2: Run them and confirm they fail.** Run `npx vitest run src/lib/plans/__tests__/nativeEngine.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** engine.ts, the build script and the package.json script.
- [ ] **Step 4: Run and confirm everything passes.**
  - The test passes.
  - Then `npm run build:ios-plans` writes plans-engine.js, under 400 KB.
  - On macOS, `jsc` runs a smoke script that prints a price for `makeArea("kitchen")`. The script path is `/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc`.
- [ ] **Step 5: Run the full web tests.** Run `npm test`. Expected: green, with the same count as before plus the new tests.
- [ ] **Step 6: Commit** the source and the generated plans-engine.js. `git commit -m "Price my plans: engine bundle for the iPhone app, priced to the cent like the website"`

### Task 3: Designs from the app stay free (server)

**Files:**
- Create: `supabase/migrations/20261130120000_plan_channel.sql`. It runs `alter table plan_quotes add column if not exists channel text not null default 'web' check (channel in ('web','app'));`
- Modify:
  - `validate.ts:176`: `createSchema` gains `channel: z.enum(["web","app"]).default("web")`.
  - `plan-quote/index.ts`, insert at about line 256: it writes `channel`.
  - `pay.ts:69`: `gate`'s first line becomes `if (row.channel === "app") return { needed: false, member: false };`.
- Test: `src/lib/plans/__tests__/paywall.test.ts` and `validate.test.ts`

**Interfaces:**
- Produces: `create` accepts `channel: "app"`; finalize never asks app designs for payment.

- [ ] **Step 1: Write the failing tests.**
  - `createSchema.parse({...valid, channel: "app"}).channel === "app"`.
  - A missing channel gives `"web"`.
  - `gate({...row, channel: "app"})` gives `{needed:false}` even with Stripe on. Use the existing payOn stub pattern in paywall.test.ts.
- [ ] **Step 2: Run them and confirm they fail.** Run `npx vitest run src/lib/plans/__tests__/paywall.test.ts src/lib/plans/__tests__/validate.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the three edits and the migration.
- [ ] **Step 4: Run the tests and confirm they pass.**
- [ ] **Step 5: Apply and deploy.**
  - Apply the migration with `supabase db query --linked -f supabase/migrations/20261130120000_plan_channel.sql`.
  - Then `supabase functions deploy plan-quote`. Functions go before any site deploy.
  - Check the live `{"action":"table"}` call still returns 200.
- [ ] **Step 6: Commit.** `git commit -m "Price my plans: designs sent from the app are never asked to pay"`

### Task 4: Swift core: types, engine host, API client, check harness

**Files:**
- Create: `Plans/Core/PlanTypes.swift`, `Plans/Core/PlansEngine.swift`, `Plans/Core/PlansAPI.swift`, `ios-native/PlansCheck/main.swift`, `ios-native/scripts/plans-check.sh`

**Interfaces:**
- **PlanTypes.swift:**
  - Codable structs matching types.ts field names exactly: `ProjectSpec`, `Area`, `AreaKind`, `KitchenSpec`, `VanitySpec`, `ClosetSpec`, `PanelingSpec`, `BuiltinSpec`, `BarSpec`, `Materials`, `CabinetCode`, `SourceBox`, `CustomerPrice`, `PriceRange`, `AreaLayout` (areaId, kind, runs: [Run(index, length)], checks: [NkbaCheck]; other keys ignored), `PlanPage`, `PlanRead`, `FinishInfo`, `Catalog`, `Drawing`.
  - Every optional in types.ts is optional here, so a round trip through Swift never drops a field the reader set (cabinets, sources, confidence, check, notes, count).
  - `enum JSONValue: Codable, Equatable` for opaque JSON (the sell table, raw read responses).
- **PlansEngine.swift:**
  - `final class PlansEngine`, with `init(scriptURL: URL) throws` and `static let shared` (loads `plans-engine.js` from `Bundle.main`).
  - `func call<A: Encodable, R: Decodable>(_ name: String, _ args: A) throws(PlansEngineError) -> R`.
  - `enum PlansEngineError: Error { case script(String), decode(String) }`.
  - Main-thread use only; one JSContext.
- **PlansAPI.swift:**
  - `struct PlansAPI { var session: URLSession = .shared; var base: URL; var key: String }`.
  - Async throwing methods:
    - `readerOn() -> Bool` (status; any failure → false)
    - `triage(_ pages: [PageImage]) -> JSONValue`
    - `read(_ pages: [PageImage], context: String?) -> JSONValue`
    - `sellTable() -> JSONValue`: GET or POST `table`. Cached in Caches/plans-sell-table.json, refreshed when older than 24 h. On a network error it uses the cache of any age, and throws `.noTable` when there is none.
    - `create(_ input: CreateInput) -> CreateResult`
    - `upload(_ data: Data, to: URL, contentType: String)`: PUT; 409 counts as success.
    - `finalize(id:viewToken:) -> FinalizeOutcome`: `.done(emailed)` or `.paymentNeeded`.
    - `renderPhoto(id:viewToken:areaId:view:) -> RenderResult`
  - `struct PageImage: Encodable { index, image (base64, no data: prefix), width, height, text? }`.
  - `CreateInput` carries `channel: "app"` and `guard: { hp: "", elapsedMs }`.
  - `struct PlanError: Error { code: String; words: String; status: Int }`. The codes are as in readPlans.ts/api.ts: off, busy, limit, too-big, invalid, timeout, failed, offline, stopped, empty, too-many-tries, busy-today, upload-refused, expired.
  - Error bodies can be `{error,status,code}` inside a 200 after leading whitespace; parse them exactly like `callOnce` in readPlans.ts.
- **Harness:**
  - `plans-check.sh [--live]` runs `swiftc -parse-as-library Plans/Core/*.swift PlansCheck/main.swift -o $TMPDIR/plans-check` and then runs it with the path to plans-engine.js.
  - It prints `PASS n` or the first failure, and exits non-zero on failure.

- [ ] **Step 1: Write failing checks** in PlansCheck/main.swift.
  - `engine.call("version")` has a non-empty commit.
  - `makeArea(kitchen)` decodes to an `Area` with `kitchen.walls` non-empty.
  - **Round trip:** a reader-shaped Area with `cabinets`, `sources`, `confidence`, `check` and `count` encodes back to JSON equal to the input.
  - `price` on a kitchen plus a vanity with the fixture table (saved to `PlansCheck/fixtures/table.json` from the example rates, never live rates) equals the expected JSON produced by the Node parity test (exported by Task 2's test to `PlansCheck/fixtures/price-expected.json`).
  - **Error parsing:** `PlansAPI` parses `"   {\"error\":\"busy\",\"status\":503,\"code\":\"busy\"}"` with status 200 into `PlanError(code:"busy")`.
  - **Offline table, with a stub URLProtocol that fails every request:**
    - with a 3-day-old cache file → it returns the cache
    - with no cache → it throws `.noTable` (Review Focus 4)
  - **`--live` only:** `readerOn()` returns a Bool, and `sellTable()` has more than 100 units.
- [ ] **Step 2: Run them and confirm they fail.** Run `ios-native/scripts/plans-check.sh`. Expected: compile failure, because the types are not defined yet.
- [ ] **Step 3: Implement** the three core files and the harness script.
- [ ] **Step 4: Run and confirm they pass.** `plans-check.sh` → PASS; `plans-check.sh --live` → PASS.
- [ ] **Step 5: Build the app.** Run `xcodebuild -project ios-native/GreenCabinets.xcodeproj -scheme GreenCabinets -destination 'generic/platform=iOS Simulator' build`. Expected: BUILD SUCCEEDED.
- [ ] **Step 6: Commit.** `git commit -m "App: Price my plans core (types, engine host, API client) with a macOS check harness"`

### Task 5: Plan files: import, PDF pages, page text

**Files:**
- Create: `Plans/Core/PlanFiles.swift`
- Test: PlansCheck

**Interfaces:**
- Produces:
  - `struct PlanFile: Codable, Identifiable { id: String; name: String; type: String /* application/pdf, image/jpeg, image/png */; size: Int; pageCount: Int }`
  - `struct PlanPageRef: Codable, Hashable { fileID: String; page: Int /* 0-based within file */; index: Int /* 0-based across the set */; fileName: String }`
  - `final class PlanFileStore`, with `init(directory: URL)` (the draft folder in Application Support) and these members:
    - `files: [PlanFile]`
    - `add(url: URL) throws(PlanError) -> PlanFile`
    - `add(jpegPages: [Data], name: String) throws(PlanError) -> PlanFile` (document scan and camera)
    - `remove(id:)`
    - `pages() -> [PlanPageRef]`
    - `jpeg(_ p: PlanPageRef, longSide: Int, quality: Double = 0.85) throws -> (data: Data, width: Int, height: Int)`
    - `text(_ p: PlanPageRef, max: Int) -> String?`
    - `thumb(_ p: PlanPageRef) -> Data`
    - `original(id:) -> URL`
- **Rules:**
  - HEIC and HEIF are converted to JPEG on add.
  - Anything other than PDF, JPEG, PNG, HEIC or HEIF → `PlanError(code:"invalid")`.
  - More than 12 files or more than 150 MB → `PlanError(code:"too-big", words: <the web's words>)`.
  - Rendering uses PDFKit `PDFPage.thumbnail`-free drawing into a CGContext at the target scale, capped at 16 MP.
  - Each render runs in `autoreleasepool`.
  - `pages()` never renders anything.

- [ ] **Step 1: Write failing checks.**
  - Generate a 3-page PDF with CoreGraphics text "Kitchen 12 ft". Then:
    - `pageCount == 3`
    - `pages().count == 3`
    - `jpeg(page 2, longSide: 768).width` or `.height` is 768
    - `text(page 0, max: 6000)` contains "Kitchen"
  - A 13th file throws `too-big`.
  - A `.txt` file throws `invalid`.
  - **Review Focus 2:** generate a 120-page PDF with a full-bleed image on each page, call `jpeg(longSide: 2200)` on every page in a loop, and assert the process's resident memory (`task_info` `phys_footprint`) grows by less than 300 MB.
- [ ] **Step 2: Run them and confirm they fail.**
- [ ] **Step 3: Implement** PlanFiles.swift.
- [ ] **Step 4: Run and confirm PASS.**
- [ ] **Step 5: Commit.** `git commit -m "App: plan files (PDF pages and text, photos, scans) for Price my plans"`

### Task 6: Reading orchestration

**Files:**
- Create: `Plans/Core/PlanReader.swift`
- Test: PlansCheck (with a fake API)

**Interfaces:**
- Consumes: `PlansAPI.triage/read`, `PlanFileStore.jpeg/text/pages`, and the engine's `planReads`, `normRead`, `combineReads` and `context`.
- Produces:
  - `protocol PlanReadAPI { func triage(_: [PageImage]) async throws -> JSONValue; func read(_: [PageImage], context: String?) async throws -> JSONValue }`. `PlansAPI` conforms.
  - `struct ReadProgress { stage: String /* triage|reading|done */; message: String; fraction: Double }`
  - `func readPlans(store: PlanFileStore, api: PlanReadAPI, engine: PlansEngine, progress: @MainActor (ReadProgress) -> Void) async throws(PlanError) -> PlanRead`
- **Behavior:** this is a line-for-line port of readPlans.ts `readPlans` (lines 310-463):
  - Triage only above 8 pages.
  - The same messages and fractions.
  - The same STOP_CODES, `lost` and `giveUp` rules.
  - Task cancellation maps to code `stopped`.
  - When everything fails, `source = {pages, files, read:"failed"}` is attached to the error.

- [ ] **Step 1: Write failing checks** with a fake `PlanReadAPI`.
  - **(a) 3 pages:** no triage call, one read call with 3 images, and the result's areas come from `normRead`.
  - **(b) 50 pages:** 2 triage calls (40 + 10), then reads only for the groups `planReads` returns.
  - **(c) Busy:** the first read throws `busy` and it stops; the thrown error has code `busy` and `source.read == "failed"`.
  - **(d) Cancel:** cancelling the Task gives code `stopped`.
- [ ] **Step 2: Run them and confirm they fail.**
- [ ] **Step 3: Implement** PlanReader.swift.
- [ ] **Step 4: Run and confirm PASS.**
- [ ] **Step 5: Commit.** `git commit -m "App: reading plans, the same steps and rules as the website"`

### Task 7: Flow state, step rules, draft

**Files:**
- Create: `Plans/Core/PlanFlow.swift`
- Test: PlansCheck

**Interfaces:**
- Produces:
  - `enum FlowStep: String, Codable, CaseIterable { case plans, check, materials, design, send }`. "sent" is `sent != nil`.
  - `@Observable @MainActor final class PlanFlow`, with:
    - state: `step`, `reached: Int`, `spec: ProjectSpec`, `contact: ContactDraft`, `readStatus`, `readError: PlanError?`, `consentAI: Bool`, `activeAreaID: String?`, `sent: SentInfo?`, `files: PlanFileStore`
    - step rules: `canReach(_:)`, `canJump(_:)`, `isHandOnly`, ported from store.ts:199-219
    - room actions: `addArea(_ kind: AreaKind)`, `updateArea(_ area: Area)`, `removeArea(id:)`, `loadRead(_ read: PlanRead, totalPages: Int)` (through engine `specFromRead`)
    - materials: `setMaterials(_ patch:)`, `setAreaMaterials(id:_:)`, `setInstall(_:)`, `setProjectType(_:)`
    - plan source: `setPlanSource(read:pages:)`, `sendPlansAsTheyAre()`
    - lifecycle: `startOver()`, `save()`, `static func restore(directory:) -> PlanFlow`
  - `struct ContactDraft: Codable { name, email, phone, address, role: Role /* homeowner|designer|contractor */, timing, notes }`
  - `struct SentInfo: Codable { id, viewToken, customerPrice: CustomerPrice, emailed: Bool }`
- **Storage:**
  - The draft is saved as `draft.json` with the plan files in `Application Support/PriceMyPlans/`.
  - It is saved on every change, debounced 0.5 s, and also on `scenePhase` background.
  - There is no expiry. `startOver()` keeps name, email, phone and role, like the web's `reset`.

- [ ] **Step 1: Write failing checks.**
  - **Step rules, the same truth table as store.test.ts:** `canReach(.materials)` is false with no areas. `isHandOnly` is true only when there are no areas and `source.read == "failed"`.
  - `addArea(.closet)` uses the engine's `makeArea` and names a second closet "Closet 2".
  - **Review Focus 3:**
    - Set the step to `.send` and fill the contact, then `save()`.
    - `restore()` into a new instance gives `.send` and the same contact and spec.
    - A truncated draft.json restores to a fresh flow without crashing.
- [ ] **Step 2: Run them and confirm they fail.**
- [ ] **Step 3: Implement** PlanFlow.swift.
- [ ] **Step 4: Run and confirm PASS.**
- [ ] **Step 5: Commit.** `git commit -m "App: Price my plans flow state and saved draft"`

### Task 8: 3D panel page and native host

**Files:**
- Create:
  - `src/lib/plans/native/panel.ts` and `src/lib/plans/native/panel.html`
  - `Plans/UI/PlanPanel.swift`
  - Generated: `Resources/Plans/plans-panel.html` and `plans-panel.js`
- Modify: `scripts/build-ios-plans.mjs` (panel bundle)

**Interfaces:**
- **Panel page:**
  - `window.gcPanel = { show(areaJson, materialsJson): Promise<void>, setView("angle"|"front"|"top"), capture({width,height,view}): Promise<string /*base64 PNG*/>, svgToPng(svg, width): Promise<string>, markPage(jpegBase64, marks, opts): Promise<string>, cropArea(jpegBase64, box, opts): Promise<string> }`
  - Backed by createPlanScene with `{interactive: true}` and the existing drawings/index.ts `svgToPng` and markup.ts `markPage`/`cropArea`.
  - It posts `{type:"ready"}` and `{type:"error", message}` to `webkit.messageHandlers.gc`.
  - The CSS has no text, scrollbars, selection, callouts or zoom.
- **Native host:**
  - `@MainActor final class PlanPanel: NSObject, DesignPictures`, with `static let shared` and `let webView: WKWebView`.
  - The page loads from `gcplans://app/plans-panel.html` through a `WKURLSchemeHandler`:
    - `gcplans://app/<file>` serves bundle resources.
    - `gcplans://app/swatch?...` fetches `https://greencabinetsny.com/swatch?...` with URLSession and caches it in Caches/swatches.
  - Same origin, so no CORS. `swatchUrl` stays unchanged and returns the relative `/swatch`.
  - Methods:
    - `func show(_ area: Area, _ materials: Materials) async throws`
    - `func setView(_ v: String)`
    - `func capture(width: Int, height: Int, view: String) async throws -> Data`
    - `func png(svg: String, width: Int) async throws -> Data`
    - `func markPage(...)` and `cropArea(...)`, mirroring markup.ts options
  - A SwiftUI wrapper, `PlanPanelView: UIViewRepresentable`, reparents the shared webView.
  - This task creates `Plans/Core/DesignPictures.swift` with the `DesignPictures` protocol and `NamedFile`, exactly as listed in Task 9's Interfaces. PlanPanel implements the protocol; Task 9 consumes it.
- **Recovery (Review Focus 1):**
  - `webViewWebContentProcessDidTerminate` reloads the page.
  - After `ready`, it re-runs the last `show` and `setView`.
  - Calls made while reloading wait for `ready`, with a 15 s timeout before they throw.

- [ ] **Step 1: Write the failing vitest** `panel.test.ts`.
  - With jsdom: `panel.ts` registers `window.gcPanel` with all six methods.
  - The build writes `plans-panel.html`, which references `plans-panel.js`.
- [ ] **Step 2: Run it and confirm it fails.**
- [ ] **Step 3: Implement** panel.ts, panel.html, the build step and PlanPanel.swift.
- [ ] **Step 4: Run the vitest and confirm PASS.** Run `npm run build:ios-plans`.
- [ ] **Step 5: Debug-only simulator check.**
  - Add launch arg `-panelCheck`, which opens a screen with a kitchen, Shinnoki finish and brass handles.
  - **Expected:** the screenshot shows the kitchen with the wood texture, not flat color.
  - **Recovery check:** then the debug-only arg `-killPanel` calls `webView.perform(Selector("_killWebContentProcess"))` after 3 s. Within 15 s the screenshot shows the kitchen again.
  - The selector is compiled only in DEBUG.
- [ ] **Step 6: Commit.** `git commit -m "App: 3D panel using the website's renderer, textures through the app, recovers if WebKit restarts"`

### Task 9: Sending

**Files:**
- Create: `Plans/Core/PlanSender.swift`
- Test: PlansCheck (fake API and fake pictures)

**Interfaces:**
- Consumes: `PlansAPI.create/upload/finalize`, `PlanFlow`, engine `drawings`, and `DesignPictures`/`NamedFile` from `Plans/Core/DesignPictures.swift` (created in Task 8). They are repeated here for reference:
  - `protocol DesignPictures { func roomPictures(_ spec: ProjectSpec) async throws -> [NamedFile]; func drawingPictures(_ spec: ProjectSpec) async throws -> [NamedFile]; func markedPages(_ areas: [Area], store: PlanFileStore) async throws -> [NamedFile] }`
  - `struct NamedFile { name: String; kind: String /* plan|marked|render3d|drawing */; type: String; data: Data }`. The names are exactly as on the web:
    - render3d: `<areaId>-angle.png` and `<areaId>-front.png`
    - drawing: `<areaId>-plan.png` and `<areaId>-wall-N.png`
    - marked: `page-N-*.jpg`
    - plan: the plan originals
- Produces:
  - `enum SendStage: String { case views, drawings, pages, upload, finish }`
  - `func sendDesign(flow: PlanFlow, api: PlansAPI, pictures: DesignPictures, progress: @MainActor (SendStage, Double) -> Void) async throws(PlanError) -> SentInfo`
- **Behavior:**
  - The order is: pictures → `create`, which lists files and gets signed URLs → PUT each file, 3 at a time, with 3 tries and 409 as done → `finalize`.
  - If finalize says payment is needed, it throws `PlanError(code:"payment")` with the design id and viewToken kept on the flow.
  - Files over 25 MB are dropped from the list, and so is anything past 40 files or 120 MB in total.
  - The local send log enforces 6 sends an hour and 10 a day with the web's `LIMIT_WORDS` before calling the server.
  - On success it sets `flow.sent` and saves.

- [ ] **Step 1: Write failing checks.**
  - With fakes, a 2-room spec uploads 4 render3d files, at least 3 drawing files and the plan originals, then finalizes once.
  - A 409 on one PUT still finishes.
  - A finalize reply of `{ok:false,payment:{needed:true}}` throws code `payment`.
  - The 7th send in an hour throws `too-many-tries` without calling create.
- [ ] **Step 2: Run them and confirm they fail.**
- [ ] **Step 3: Implement** PlanSender.swift.
- [ ] **Step 4: Run and confirm PASS.**
- [ ] **Step 5: Commit.** `git commit -m "App: sending a design, same files and steps as the website"`

### Task 10: Website tabs back, old builder out

**Files:**
- Restore from `bb57fde7`:
  - `App/GreenCabinetsApp.swift`, `App/QuickActions.swift`, `App/Shortcuts.swift`
  - `Model/AppModel.swift`, `Native/ToolActions.swift`
  - `Screens/Home/HomeView.swift`
  - `Screens/Quote/QuoteView.swift`, which becomes `Screens/Contact/ContactView.swift` with struct `ContactView`
  - `Screens/Materials/MaterialsView.swift`, `Screens/Materials/ColorMatchView.swift`
  - `Screens/Work/PhotoDetail.swift`, `Theme/Components.swift`
  - Keep build 14's `QuickActions` AppDelegate orientation code and SceneDelegate geometry refresh, which arrived in bb57fde7 itself.
- Delete:
  - `Screens/Kitchen/` (MyKitchenView, SendView)
  - `Screens/Plan/PlanView.swift` if restored, `ScanResultView.swift`, `KitchenSizesView.swift`
  - `Room3DView.swift`, `LayoutNodes.swift`, `Drawings.swift`, `DesignBoardView.swift`
  - `Model/KitchenLayout.swift`
  - `Native/RoomCapture.swift` and `Model/Room.swift`, unless a remaining file still needs them. If so, cut them to what is needed.
- Modify: Info.plist (camera text without the room scan; quick actions), `project.pbxproj` (build 16)

**Interfaces:**
- Produces:
  - `enum AppTab { case home, work, plans, materials, contact }`
  - `AppModel.openPlans()` selects the plans tab.
  - `AppModel.flow: PlanFlow`, restored at launch.

**Content rules:**
- **Tabs, in order:**
  1. Home (house)
  2. Our work (photo.on.rectangle.angled)
  3. Price my plans (doc.text.magnifyingglass), with a placeholder `PriceMyPlansView` until Task 11
  4. Materials (square.stack.3d.up)
  5. Contact (paperplane)
- No badge on Contact.
- **Home:** remove StartHere, `tools` and DrawingReveal. The hero buttons are "Price my plans" (primary, `openPlans()`) and "See our work".
- **Materials:** "Cabinets in AR" is offered as "See it in my room". The pick button says "Save this color" / "Saved" and has no "quote" words.
- **Contact:**
  - Remove the room scan lines, scanID, lengths, the jump to Plan, the design board link and "Scan a drawing".
  - It lists "Your saved colors (sent with your message)" and AR pictures with an x.
  - Keep build 15's supplier-code stripping regex `\s*\([^)]*\)$` for displayed picks; the request still sends the full line.
  - Keep build 15's Send-intro inset fix pattern: no custom `listRowInsets` on the intro.
- **Quick actions:** text, measure, match, plans ("Price my plans", symbol doc.text.magnifyingglass). Measure opens `openPlans()` then the Check step's measure, or the Plans step when there are no rooms yet.
- **Siri:** "Price my plans in \(.applicationName)".
- **Debug args:** `-tab home|work|plans|materials|contact`; drop `-open sample|sizes`, `-typed` and `-quick board`; keep `-seed` (pictures and picks only).

- [ ] **Step 1: Restore and delete** the files listed above. Make the build compile with the placeholder tab.
- [ ] **Step 2: Build.** Run the Task 4 Step 5 build. Expected: BUILD SUCCEEDED, with no references left to removed types (`grep -rn "KitchenLayout\|ScanResultView\|DesignBoard\|openKitchen\|planPath" ios-native/GreenCabinets` prints nothing).
- [ ] **Step 3: Simulator check.**
  - Use one iPhone 18 Pro simulator with `-tab` for each tab, and Home with `-scroll 0.4`.
  - Look at each screenshot: Home has no tool tiles; Contact has no plan or scan rows.
- [ ] **Step 4: Commit.** `git commit -m "App: website tabs back as in build 14; old in-app builder removed; Contact replaces Quote"`

### Task 11: Plans and Check steps (tab shell, step bar, room editors)

**Files:**
- Create: `Plans/UI/PriceMyPlansView.swift`, `StepBar.swift`, `PriceBar.swift`, `PlansStepView.swift`, `CheckStepView.swift`, `AreaEditorView.swift`, `AddRoomSheet.swift`

**Interfaces:**
- Consumes: `PlanFlow`, `PlanFileStore`, `readPlans`, `PlansEngine` (`describe`, `words`, `layout`, `price`), `PlansAPI.readerOn/sellTable`, `Tools.openMeasure(unit:done:)` (lengths in meters → inches, ×39.3701, rounded to ⅛), and VisionKit through `Tools`.
- Produces: `PriceMyPlansView()` as the tab root. A step bar uses `canJump`. `PriceBar(flow:)` shows the price range, or "We'll confirm the price by email" on engine error, or the offline words from Review Focus 4.

**Content rules:**
- **Plans step:**
  - Buttons: "Add plans" (fileImporter: pdf, jpeg, png, heic) and "Scan paper plans" (VisionKit).
  - Then "Take a photo"; "Read my plans" is primary when files exist and the reader is on.
  - "Type my sizes instead" opens AddRoomSheet.
  - "Send as they are" shows only when files exist.
  - **Reader off:** show `words.readerOff`, hide "Read my plans", and make "Type my sizes" primary.
  - **Consent:** the first "Read my plans" tap shows the consent line (exact text in Global Constraints) with "Read my plans" and "Not now"; it sets `consentAI`.
- **Check step:**
  - **While reading:** a progress bar with the message, page thumbnails and Cancel. After 20 s, "Type your sizes while we read".
  - **Error states:** use the web's words (`readErrorWords` equivalents from engine `words`).
  - **Found rooms:** one card per area with its summary (`describe`), a crop thumbnail from `sources[0]` (PlanPanel `cropArea`), the `check` words, Edit and Remove. Then "Add a room" and the Home or business choice (required).
  - **Room editors, the same fields and limits as AreaEditor.tsx for each of the six kinds:**
    - Lengths are shown in feet and inches with + and − buttons and typing.
    - Kitchen wall fields have a "Measure" button.
    - Steppers have visible labels.
  - The primary button is "Choose materials". It is enabled per `canReach(.materials)`.

- [ ] **Step 1: Build the screens.**
- [ ] **Step 2: Simulator check on iPhone 18 Pro.**
  - Type a kitchen and a vanity; screenshot the Check step.
  - The price bar shows a range.
  - The same spec typed on greencabinetsny.com/price-my-plans shows the same range. Compare by hand; write both numbers in the commit message.
- [ ] **Step 3: Review Focus 5.** Relaunch with `-UIPreferredContentSizeCategoryName UICTContentSizeCategoryAccessibilityXXXL`. Screenshot the kitchen editor and confirm nothing is truncated and the steppers are visible.
- [ ] **Step 4: Reader-off check.** With the live reader off (today's state), Plans shows no "Read my plans".
- [ ] **Step 5: Commit.**

### Task 12: Materials step

**Files:**
- Create: `Plans/UI/MaterialsStepView.swift`, `Plans/UI/FinishPickers.swift`

**Interfaces:**
- Consumes: `PlanPanelView`, engine `catalog`, `finish` and `words`, and the `PlanFlow` materials setters.

**Content rules:**
- **3D:** the 3D panel sits on top, with Angle / Front / Top buttons and room tabs when there is more than one room.
- **Scope:** "Every room / This room only" (`setAreaMaterials`).
- **Door:** three cards with door drawings.
- **Finish:** lead finishes plus "All finishes", a sheet with the tabs Tafisa, Shinnoki, Egger, Laminate and gloss, and Painted, with the catalog blurbs.
- **Countertop:** only when `hasCounter` for the active room. Lead counters plus "All countertops", "No countertop" and "I have my own".
- **Handles:** four options.
- **Install:** "We install it" / "Delivery only", with "adds about $X" from the price difference.
- **Thumbnails:** swatch images load from the FinishInfo thumb URL through the same disk cache as PlanPanel.
- Every pick re-shows the 3D and reprices.
- The primary button is "See my design".

- [ ] **Step 1: Build the screens.**
- [ ] **Step 2: Simulator check.**
  - Pick Shinnoki Ivory Oak, shaker, brass and a Raphael stone.
  - **Expected:** the screenshot shows the texture and the stone, and the price changes from the previous pick.
- [ ] **Step 3: Duo check.**
  - Duo closed: 3D and pickers stacked.
  - iPad: 3D on the left, pickers on the right (`horizontalSizeClass == .regular`).
- [ ] **Step 4: Commit.**

### Task 13: Design step

**Files:**
- Create: `Plans/UI/DesignStepView.swift`

**Content rules:**
- **Per room:**
  - Angle and front stills, captured once per room and material change and cached in memory by `(areaId, materials hash)`.
  - "Turn it around" opens a full-screen panel with Done.
  - Materials list, the room's price range, and the drawings from engine `drawings` turned into images by `PlanPanel.png` (width 1600) with pinch zoom and a Close button.
  - Kitchen checks from `checks`: the good list and the fixes list.
- **Then the totals:**
  - The total range, or the handPriced reason.
  - Included and not included (`words`, by install).
  - The payment schedule from `schedule(role, total.mid, install)`.
- The primary button is "Send my design".

- [ ] **Step 1: Build the screen.**
- [ ] **Step 2: Simulator check.** Kitchen L with island: screenshot the stills, the plan drawing and the totals.
- [ ] **Step 3: Recovery check (Review Focus 1).** Run `-killPanel` on this step; the stills come back.
- [ ] **Step 4: Commit.**

### Task 14: Send and Sent

**Files:**
- Create: `Plans/UI/SendStepView.swift`, `Plans/UI/SentView.swift`

**Content rules:**
- **Send:**
  - Name, email, phone (optional), address or ZIP, role (Homeowner, Designer, Contractor), timing (optional, the `timing` words) and notes (optional).
  - Email is checked like the web.
  - "Not you?" clears the contact.
  - Pictures are prepared in the background as soon as the step opens (`DesignPictures`).
  - Sending shows the five stages.
  - Errors show the server's words. On a payment error: "Your design is saved. Finish on our website." with an "Open" button to `https://greencabinetsny.com/price-my-plans` in SFSafariViewController.
- **Sent:**
  - Thank you, and whether the email went out.
  - "Open my design" opens `https://greencabinetsny.com/price-my-plans/p/<id>#k=<viewToken>` in SFSafariViewController.
  - **AI photos:** only if `consentAI`, up to 8, 2 at a time, through `renderPhoto`. Failures are silent and show nothing broken.
  - "Price another project" calls `startOver()`.

- [ ] **Step 1: Build the screens.**
- [ ] **Step 2: Live send.**
  - Typed kitchen and vanity, email `app-test-<date>@resend.dev`.
  - **Expected:** Sent shows; the "Open my design" page loads with the same total.
  - The owner email at orders@ has the cost report, files and review link. Check the review page in a browser; do not delete anything.
  - Record the quote id in the commit message.
- [ ] **Step 3: Kill-mid-send check (Review Focus 3).**
  - Start a send and kill the app during upload: `xcrun simctl terminate`.
  - Relaunch: the Send step is shown with the contact filled in.
- [ ] **Step 4: Commit.**

### Task 15: Privacy, store text, all-device check, TestFlight, merge

**Files:**
- Modify:
  - `ios-native/GreenCabinets/PrivacyInfo.xcprivacy` (create it if missing): collected data types are name, email, phone, physical address, and photos or other user content (plans); purpose is App Functionality; not linked to tracking.
  - `store/listing.json` `whatToTest`.
- Create: `docs/superpowers/specs/2026-11-30-app-privacy-answers.md`, the exact App Store Connect privacy answers for the owner. No secrets.

- [ ] **Step 1: Write** the privacy manifest, the What to Test text (plain words: the five tabs, what Price my plans does, reading plans is off until Google billing, AI photos may not appear) and the answers doc.
- [ ] **Step 2: Run the checks.** `npm test` and `ios-native/scripts/plans-check.sh --live` both pass.
- [ ] **Step 3: Device pass, one simulator at a time.**
  - iPhone 18 Pro, iPad, and Duo closed (`C0284BEB-5222-460B-80B0-ED1F7E9E6204`, `--display=1`).
  - Each one runs through every tab and every builder step.
  - The open Duo screen needs `duoctl`, which auto mode blocks. Ask the owner, never work around it.
- [ ] **Step 4: Merge and upload.**
  - Merge `app-price-my-plans` into main and push.
  - Cloudflare builds the site; check that the deploy succeeds.
  - Run `store/upload.sh`, then `node store/testflight.mjs 16`.
  - **Expected:** "build 16 VALID / what to test 200 / Team gets every build".
- [ ] **Step 5: Update memory** (gc-native-app, gc-website-app-vs-builder, price-my-plans) and report to the owner:
  - what changed
  - the live test quote id
  - the privacy answers they must enter
  - that nothing went to review
