# Green Cabinets iPhone app: website tabs back, Price my plans as its own tab

Date: 2026-11-30. Status: draft, waiting for the owner's OK.
Related: [2026-11-27 Price my plans design](2026-11-27-price-my-plans-design.md), [build notes](2026-11-27-price-my-plans-build-notes.md).

## Why

Build 15 (1.1, TestFlight only) folded the app's website parts and its old in-app builder into one "My kitchen" path. The owner's correction: "you mixed up the website app and the inside builder for design, rendering, floor plan and price". These are two different things:

- **The website app:** our work, materials, prices, contact. It is what greencabinetsny.com is, as a native app.
- **The builder:** greencabinetsny.com/price-my-plans. Plans in; rendering with the exact materials, floor plan, elevations and price out; the owner gets the full cost report and a review link.

The owner chose: **one app; the website parts go back to how they were; the real builder (the website's Price my plans) gets its own tab; the app's old builder is removed.**

## Goals

- The app shows two clearly separate things: the website (Home, Our work, Materials, Contact) and the builder (the Price my plans tab).
- The Price my plans tab does what the web page does, step for step: plans → check → materials → design → send → sent.
- A design sent from the app reaches the same backend, produces the same owner email (cost report, files, review link) and the same customer page as one sent from the website.
- **Same price to the cent as the website**, by running the website's own layout, takeoff, price and drawing code, not a Swift copy of it.
- Native feel everywhere you tap. Apple turned down 1.0 under guideline 4.2 for feeling like a website.
- Works on iPhone, iPad and iPhone Duo (closed and open).

## Non-goals (this version)

- The owner's review page in the app. It stays on the web, opened from the email.
- Paying for a second design inside the app. The paywall is off until Stripe is connected.
  - Designs sent from the app stay free even after Stripe goes on, until the owner decides otherwise: `create` sends `channel: "app"`; the server validator keeps it; `payOn()` exempts it.
  - Reason: Apple rule 3.1.1, plus the owner's own view that these are clients who bring business.
  - If the server still answers "payment needed", the app says the design is saved and opens the website to finish.
  - In-app purchase is a separate decision for later.
- LiDAR room scan as a way into the builder. It belonged to the old builder and goes with it; "Scan my room fills the wall sizes" can come later.
- The Android app. It gets the same treatment later, as a separate job.
- Drafts that sync between phone and website.

## Anti-goals (a failure even if it works)

- A web page wrapped in a tab. That is what 4.2 rejected.
- A second copy of the layout and pricing rules in Swift that can drift from the website.
- Home turning back into a wall of tool tiles, or the same job under several names. (Build 14 confused the owner for exactly this reason.)

## Approaches considered

| | Approach | Trade-off | Verdict |
|---|---|---|---|
| A | Rewrite everything in Swift: layout, takeoff, price, drawings, SceneKit 3D | About 14,000 lines and weeks of work; two copies of the price rules that must agree to the cent forever | Rejected |
| **B** | **Native SwiftUI screens. The website's shared engine (layout, takeoff, sell, drawings, finish catalog) runs inside the app in JavaScriptCore. The website's three.js renderer draws the 3D inside a small embedded panel with native controls around it.** | One source of truth for price and drawings; 3D looks exactly like the website; the 3D panel is web technology, though nothing you tap is | **Chosen** |
| C | Show /price-my-plans in a web view tab | Fastest and always identical, but it is exactly what 4.2 rejected | Rejected |

**Spike, 2026-11-30 (throwaway, scratchpad):**
- esbuild bundled layout.ts, sell.ts, store.ts makeArea/completeArea, drawings plan.ts and elevation.ts, finishLookup and the finish data into one 267 KB minified script.
- Apple's JavaScriptCore ran it. It priced a kitchen and a vanity against the live sell table (plan-quote `table`) in 18 ms, produced plan and elevation SVG, and loaded all 361 finishes.
- One snag: store.ts pulls in zustand/React. makeArea and completeArea must move into a plain module.

## Design

### Tabs

Home · Our work · **Price my plans** · Materials · Contact

- The tabs go back to build 14's layout. Build 14's "Plan" tab is replaced by Price my plans, which sits third, where Plan was.
- Build 14's "Quote" tab becomes **Contact** (owner may veto the name). Reason: with Price my plans giving prices, a second tab called Quote is the same job under two names.
- **Contact:** Text us, Email us, and a short message form (what, when, where, how to reach you).
- **Contact also sends** the colors the person saved in Materials and any "See it in my room" AR pictures.
- **Removed from Contact**, because it belonged to the old builder or duplicates the builder:
  - LiDAR room lines and scan id
  - the "Measure, scan or try cabinets in AR" jump to Plan
  - the Design board link
  - "Scan a drawing" (plans go through Price my plans)
  - measured lengths
- **Wording:** in Materials, the pick button says "Save this color" / "Saved". Contact lists "Your saved colors (sent with your message)". Never "Add to quote" or "Add to my kitchen".
- Materials keeps build 14's name and screens.
- Build 15's MyKitchenView and SendView are removed. Build 15's plain-word fixes that don't concern the old builder stay: supplier codes hidden in the client's picks list, and the Send intro clipping fix.

### Home

Home is build 14's Home, minus the parts that belonged to the old builder:

- **Removed:**
  - the StartHere three-step card, which pointed at Plan
  - the tools grid, including Design my kitchen, Scan drawings and Design board
  - DrawingReveal, which showed the old builder's drawings
- **Hero buttons:** "Price my plans" (opens the tab) and "See our work".
- **Kept:** recent work, materials strip, how it works, pricing (with PriceCheck), buildings, FAQ, contact.

### Where the remaining tools live

- **Cabinets in AR:** Materials, as "See it in my room".
- **Match a color:** Materials, as today.
- **Measure with the camera:** inside the builder's size fields, as a "Measure" button next to a wall length. Also a home-screen quick action, which opens the builder's size editor.
- **Scan paper plans** (VisionKit): the builder's Plans step.
- **Removed with the old builder:** Design my kitchen (typed sizes), the LiDAR scan result screen, Design board.

### The Price my plans tab (native SwiftUI)

Same steps and rules as the web flow. src/lib/plans/store.ts is the reference for step logic (`canReach`, `canJump`, `isHandOnly`). A step bar at the top allows jumping back.

1. **Plans**
   - Add files: PDF, JPG, PNG or HEIC (converted to JPEG); up to 12 files.
   - Or "Scan paper plans" (VisionKit document camera), or "Take a photo".
   - "Read my plans" starts reading. "Type my sizes instead" opens the room picker (kind, then home or business). "Send as they are" sends the files with no rooms, to be priced by hand.
   - On open, ask plan-read `status`. If the reader is off, show only Type my sizes and Send as they are.
     - The reader is off today (Gemini free tier, plan_settings read_mode "off"), so this is the state the app first ships in.
   - **Consent (Apple 5.1.2(i)):**
     - Before the first reading, one plain line and an explicit tap: "Google's AI reads your plans to find the rooms and sizes. Nothing else is shared." [Read my plans].
     - The tap is remembered on the phone.
     - The same consent covers the AI photos on Sent. Without it, no photos are requested.
   - **PDFs, natively with PDFKit:** pages become JPEGs (768 px long side for triage, 2200 px for read, JPEG 0.85, 16 MP cap), and page text is extracted.
   - Merging the reads uses the website's normalize code (`normRead`, `mergeAreas`, `finalizeAreas`) through the engine.
2. **Check**
   - While reading: progress, page thumbnails, Cancel, and after 20 s an offer to type sizes.
   - Busy, failed and stopped states use the same codes as the web: off, busy, limit, too-big, invalid, timeout, failed.
   - Then "Here is what we found": one card per room, with a crop of the plan page.
   - **Room editors** are native forms for all six kinds, with the same fields as AreaEditor.tsx. Sizes are shown in feet and inches and kept in inches.
   - Add a room. Home or business must be answered before moving on.
3. **Materials**
   - The live 3D panel, with native Angle / Front / Top buttons and room tabs.
   - An "Every room / This room only" choice.
   - Native pickers for door, finish (catalog from the engine), countertop (only rooms that take one), handles, and install yes/no ("adds about $X").
   - The live price range in a bottom bar, recomputed by the engine on every change.
4. **Design**, per room:
   - 3D stills (angle, front) captured from the panel, and "Turn it around" full screen.
   - Materials list and price range.
   - Drawings: plan and one elevation per wall run, as images with pinch zoom.
   - Kitchen planning checks.
   - Then the total (or "priced by hand"), what is and isn't included, and the payment schedule (`paymentSchedule`).
5. **Send**
   - Collects name, email, phone (optional), address or ZIP, role (homeowner, designer, contractor), timing (optional), notes (optional).
   - Pictures and drawings are made in the background while they type.
   - Sending runs: `create` → PUT each file to its signed URL (409 counts as done) → `finalize`, with the same five stages, file names and kinds as the web (render3d, drawing, marked, plan).
   - The guard sends `hp: ""` and the real elapsed time.
6. **Sent**
   - Thank you and the email status.
   - "Open my design" opens /price-my-plans/p/:id#k=… in an in-app Safari sheet (SFSafariViewController): sharing and printing happen on the website.
   - AI photos from plan-render (up to 8, two at a time), shown natively as they arrive.
   - "Price another project" starts over.

**Draft:** saved on the phone (Codable JSON plus plan files in Application Support) until it is sent or the person taps Start over. The 7-day web expiry doesn't apply.

### Engine (JavaScriptCore)

- A new entry file in the web repo, `src/lib/plans/native/engine.ts`, exports the functions the app needs:
  - layoutArea, customerPrice, paymentSchedule
  - makeArea, completeArea
  - normRead, mergeAreas, finalizeAreas, projectTypeOf
  - planDrawing, elevationDrawing
  - finish catalog and lookup, catalog words
- makeArea and completeArea move out of store.ts into a module without zustand; store.ts re-exports them.
- `npm run build:ios-engine` (esbuild, IIFE, minified) writes `ios-native/GreenCabinets/Resources/plans-engine.js`.
- A test fails if src/lib/plans/native imports engine.ts or rates.ts (the existing guard covers src/). The bundle never contains private costs; prices use the public sell table from plan-quote `table`, fetched and cached for a day.
- **Swift side:** one `PlansEngine` (main actor) loads the script into a JSContext once and passes JSON in and out.
- **Updates: the engine ships inside each app build and is never downloaded** (Apple 2.5.2).
  - The server's price is the one that counts: plan-quote reprices on `create`, and the Sent screen shows the server's `customerPrice`.
  - The bundle records the git commit of the shared code. If any engine call throws (for example `lineSellCents` meets a unit key the sell table no longer has), the app does not crash. It shows "We'll confirm the price by email" for that room and still lets the person send.
  - Process rule: any change to layout.ts, takeoff.ts, sell.ts, codes.ts, catalog.ts or normalize.ts means rebuilding the engine and shipping an app build.
  - Exports also include whatever the web uses for page picking, read merging and hand pricing (readPlans.ts helpers, `withHandPricing`), so "priced by hand" matches the web.
- **The parity test** runs under Node with JavaScriptCore semantics where `jsc` is missing (Linux CI). The macOS `jsc` run is a local check.
- **Parity test:** a fixture set of specs (the 2026-11-27 judge fixtures) is priced by vitest in Node and by the bundle under JavaScriptCore (macOS `jsc`). They must be equal to the cent. It runs in `npm test`.

### 3D panel

- A WKWebView that shows only a canvas: no text, links, scrolling, zoom or selection. It is loaded from a page bundled in the app and built from src/lib/plans/render3d by the same build script.
- **Bridge:**
  - `show(area, materials)`, `setView(angle|front|top)`
  - `capture({width, height, view}) → PNG base64`
  - `drawing(svg, width) → PNG`, which turns drawing SVG into pictures
  - `markPage(...)` / `cropArea(...)`, which mark and crop plan pages
- **Textures:** supplier swatches load through a custom scheme (WKURLSchemeHandler). Swift fetches `https://greencabinetsny.com/swatch?u=…&w=…` and caches it on disk, so there is no CORS problem.
- **Turning the model:** with one finger it rotates, as on the web. Every gesture also has a visible button, per the owner's simple-for-all-ages rule.
- One panel instance is shared and reused, so memory stays bounded.

### Network

- Same endpoints and headers as the website: `apikey` and `Authorization: Bearer` with the publishable key, the same one already in the app's Sender.swift config.
- The app sends no Origin header, which passes the origin check.
- plan-read errors can arrive inside a 200 response after leading spaces; parse them the same way as readPlans.ts.
- Rate limits are the server's (6 per hour per IP); show the server's words.

### Removed code (the old builder)

- **Files:**
  - KitchenLayout.swift, LayoutNodes.swift, KitchenSizesView.swift
  - Drawings.swift, ScanResultView.swift, Room3DView.swift
  - RoomCapture.swift and Room.swift, unless something else still needs them
  - DesignBoardView.swift, MyKitchenView.swift, SendView.swift
- **Also changing:**
  - Debug launch args are updated.
  - The Siri shortcut becomes "Price my plans in Green Cabinets".
  - Quick actions become Text us, Measure a wall, Match a color, Price my plans.
  - Info.plist: the camera usage text loses the LiDAR room scan wording.
- AR cabinets, Measure, Match a color and the VisionKit scanner stay.

### Store (1.1)

- The version stays 1.1 with a new build number.
- New screenshots (iPhone 6.9", iPad 13", Duo inner screen 2853×2007) only after the owner OKs the TestFlight build.
- The subtitle "Design your kitchen in 3D" stays true.

## Testing

- The engine parity test, in npm test.
- Simulator runs:
  - iPhone 18 Pro, iPad and Duo closed.
  - Duo open, which needs duoctl; the owner must allow it, since auto mode blocks it.
  - Each run: type a kitchen and a vanity, pick materials, see 3D, drawings and price, and compare the price with the website for the same spec.
- **Reading plans:** while the reader is off, test the reader-off path: PDF pages to images and text, and Send as they are. A full read end to end waits for Gemini billing (an owner item already open).
- **AI photos:** the Gemini image models have no quota on the free tier, so test that a failed photo shows nothing broken. PLAN_TEST_RENDERS stays off.
- **One live send** to the real backend with typed sizes, using an @resend.dev email like the earlier test quotes. Confirm the owner email has the cost report, files and review link.

## Privacy (before App Review)

- PrivacyInfo.xcprivacy gains: home address, plan files and photos, and name, email and phone (already collected).
- The App Store Connect privacy answers must change to match. The owner does this in App Store Connect; the builder prepares the exact answers.
- TestFlight build for the owner.

## Owner decisions in this design

- One app; website parts back; Price my plans as its own tab; old builder removed. (Owner, 2026-11-30.)

## Calls made by the designer (owner may veto)

- The tab name is "Price my plans", the same as the website.
- The Quote tab is renamed "Contact".
- The 3D is drawn by the website's own renderer in an embedded panel (approach B), not rebuilt in SceneKit.
- Designs sent from the app stay free even after Stripe goes on, until the owner says otherwise.
- The engine is fixed per app build, never downloaded; the server's price wins on Sent.
- An explicit "Read my plans" consent tap before Google's AI sees the plans.
- Contact sends saved colors and AR pictures only; plans go through Price my plans.
- The LiDAR room scan goes with the old builder for now.
- Android comes later.

## Left to the builder

Tab icon, the exact room editor layouts, how the step bar looks, cache sizes, and file layout inside ios-native.
