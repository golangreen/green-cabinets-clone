# Price my plans: design

Date: 2026-11-27. Owner: Green Cabinets NY. Approved approach: "A" (instant range, final price after the owner reviews).

## Intent

A customer on greencabinetsny.com uploads their plans (or types sizes), picks materials for every
kitchen, vanity, closet and other millwork, and immediately sees:

- a 3D rendering of each area in the exact panel, countertop and hardware they picked,
- readable drawings: their own plan pages with every millwork item highlighted and tagged, plus a
  clean plan and wall elevations per area with sizes,
- a price range per area and in total.

They send it with their contact details. Green Cabinets gets the full report and a private
cost breakdown (hours, labor, material, outsourced stone, overhead, contingency, profit, floor
price), edits anything, and sends the final price with one button. The customer gets the final
proposal by email and on a private page.

This generalizes a hand-built commercial millwork bid the owner did before.

## Who it serves

Homeowners first (simple enough for age 4 or 80: plain words, one obvious next step, big labeled
buttons), and also designers/architects and contractors/developers who upload full bid sets.

## Goals

1. Plan reading that is honest: everything the AI found is shown back on the plan with a highlight,
   in plain words, editable, and low-confidence sizes are flagged "please check".
2. Exact materials in the 3D rendering (real supplier swatch photos as textures).
3. One pricing source: the owner's cost model (labor, materials, overhead, contingency, profit; the
   real numbers live in rates.ts, which is NOT in git), calibrated so a standard Tafisa slab kitchen
   matches the published prices ($225/lf base, $125/lf wall, $350/lf tall and closets, Raphael Stone
   countertops $65/sf).
4. Internal costs never reach the browser of a customer. Only sell prices leave the server, except
   on the owner's review page (secret link).
5. The owner reviews and sends the final in under 2 minutes per lead.

## Non-goals

- Not replacing /estimator (the pro cabinet-code tool). It stays as is.
- No payments or e-signature.
- No user accounts (there are no users in the auth table; admin access is by secret link).
- No green kitchens as the hero example (Green Cabinets is the company, not a color).

## Anti-goals (failure even if it works)

- A wrong price emailed as final without the owner seeing it.
- A busy, technical screen ("TFL", "decor", "linear feet" in customer labels).
- Fake-looking renders that don't match the picked material.
- Any leak of hours, rates, margins to the public bundle or customer API responses.
- Em dashes anywhere in copy.

## Constraints

- Site: React 18 + Vite + Tailwind + shadcn, dark luxury theme (theme-lux: charcoal, light text,
  brass accent #C6A15B, serif display headings). Cloudflare Worker serves dist/; pushing main
  deploys. Prerender list in scripts/prerender.mjs.
- Backend: Supabase project cqkvrqkelzdctlloobos (CLI linked). Secrets GEMINI_API_KEY and
  RESEND_API_KEY exist. No admin users exist.
- Gemini models available on the key (verified 2026-11-27): gemini-pro-latest,
  gemini-3.1-pro-preview, gemini-3.8-flash, gemini-3.5-flash, image: gemini-3-pro-image,
  gemini-3.1-flash-image, gemini-nano-banana-2.1. NOTE: the old default "gemini-3.8-pro" does NOT
  exist, so the existing analyze-blueprint has been failing. Fix the default.
- three@0.186 is installed. pdf.js is not (add pdfjs-dist).
- Supplier swatch images are hotlinked and lack CORS; WebGL needs CORS. Add a same-origin,
  allow-listed image proxy route `/swatch?u=` to worker/index.ts (cached).
- Email: Resend, from "Green Cabinets <orders@greencabinetsny.com>". The internal report goes to
  orders@greencabinetsny.com plus any extra addresses in the PLAN_QUOTE_NOTIFY secret
  (comma separated, set by the owner).
- Business voice: "we/us", never personal names in CTAs, never where/how work is done.

## Approaches considered

- A (chosen): instant range on screen, final price after the owner's one-click review.
- B: instant final price. Rejected: a bad plan read becomes a promise.
- C: nothing until approved. Rejected: slow, every lead waits.

Rendering: real-time three.js scene built from a parametric layout (exact materials, exact sizes)
plus an AI photo pass after submit that uses the 3D capture and the real swatch photos as
references ("photo look"). The 3D one is labeled as the exact-materials view.

## Architecture

```
supabase/functions/_shared/plans/   pure TS, shared by browser (Vite) and Deno
  types.ts      ProjectSpec, Area, Materials, Layout types
  layout.ts     area -> AreaLayout (NKBA kitchen placement, vanity, closet, paneling, builtin, bar)
  codes.ts      cabinet code parser (B24, DB30, SB36, W3036, TP302494.8, LS36, WC2442 ...)
  takeoff.ts    spec + layouts -> Line[] (quantities only, no money)
  catalog.ts    finish id -> tier, paint colors, door styles, hardware, lead picks (no money)
  engine.ts     SERVER ONLY. Line[] + Rates -> full cost breakdown; sellTable(Rates)
  rates.ts      SERVER ONLY. Labor rate, OH, contingency, profit, unit recipes.
supabase/functions/plan-read     AI plan reading (Gemini), page finder for big sets
supabase/functions/plan-quote    actions: table, create, finalize, get, review, reprice, send-final
supabase/functions/plan-render   AI photo renders after submit
src/lib/plans/                   client: pdf -> images, sell-table pricing, api client, highlight
src/lib/plans/render3d/          three.js scene, materials (ported from public/vanity-designer.html)
src/lib/plans/drawings/          SVG plan + elevations per area
src/pages/plans/                 PriceMyPlans (flow), Proposal (customer page), Review (owner)
src/components/plans/            UI pieces
```

The client may import everything in _shared/plans EXCEPT rates.ts and engine.ts. A unit test
enforces this, and a post-build check greps dist for rate constants.

Customer prices in the browser come from a sell table: `plan-quote` action `table` returns unit sell
prices per (line key, finish tier, door style). Pricing is linear in quantity so the browser total
equals the server total exactly.

## Data

Table `plan_quotes` (RLS on, no policies; only functions with the service role touch it):
id uuid pk, created_at, updated_at, status ('draft','new','sent','won','lost'), role
('homeowner','designer','contractor'), customer jsonb, spec jsonb, read jsonb (raw AI read),
pricing jsonb (internal), customer_price jsonb, final jsonb, files jsonb, renders jsonb,
view_token_hash text, admin_token_hash text, ip text, user_agent text.

Table `plan_events` (ip, kind, created_at) for rate limits across isolates.

Storage bucket `plan-quotes` (private). Paths `<quoteId>/plans/*`, `<quoteId>/marked/*`,
`<quoteId>/renders3d/*`, `<quoteId>/photos/*`, `<quoteId>/drawings/*`. Signed URLs only.

Tokens: 32 random bytes base64url. Stored as sha256 hashes. Customer link
`/price-my-plans/p/<id>?k=<viewToken>`; owner link `/price-my-plans/review/<id>?k=<adminToken>`.

## Customer flow (/price-my-plans)

1. Add your plans: big drop zone (PDF, JPG, PNG), "Take a photo" on phones. Secondary: "No plans?
   Type your sizes". Reassurance: free, about 3 minutes, plans stay private.
2. Reading: honest progress ("Reading page 2 of 4"). Then "Here is what we found": one card per
   area with the plan crop highlighted, sizes in plain words, Edit sizes, Remove, and "Add
   something we missed". Low confidence shows "Please check this size".
3. Choose materials: door style (Flat, Shaker, Slim shaker, with pictures), finish (8 lead picks
   from Tafisa, Shinnoki, Egger, plus painted colors; "See all finishes" by supplier), countertop
   (Raphael Stone lead picks, "No countertop", "We have our own"), handles (Brass, Black, Steel,
   Push to open). One set applies to everything; "Change for this room" per area. Live 3D preview
   and a sticky price range bar.
4. Your design: per area 3D views, drawings, materials list with swatches, price range. Total range,
   what's included (design, build, delivery, install), payment schedule. "Send to Green Cabinets":
   name, email, phone, address or ZIP, I am a (homeowner / designer or architect / contractor or
   developer), timing, notes. Honeypot + dwell time.
5. Sent: thanks, photo renderings appear as they finish, link to the private proposal page,
   "Final price within 1 business day".

## Owner's flow

Email "New plans priced: Kitchen + 2 vanities, $18,500 to $22,000" with customer, areas, cost
summary (cost, floor, profit, margin), flags, plan pages, and a big "Review and send final price"
button. Review page: plans with highlights, editable areas/sizes/materials, internal cost table per
line (qty, unit, cabinets and parts, install and design, stone and delivery, cost, sell), totals
(material, installation feet and dollars, design hours, overhead, contingency, profit, floor), final price override, payment schedule (homeowner
50/40/10, contractor 35/30/30/5 with net 30), note, "Send final price", "Print cost report",
status won/lost. Final email to customer with the final proposal link.

## Pricing model

Sell = (built cost + installation + design + outsourced) x (1 + overhead + contingency) x (1 + profit).

No shop hours (owner, 2026-11-28): our millwork suppliers build the cabinets, so each recipe is what a
unit costs us built and finished. The only labor is installation and design time. Installation is
priced per foot of cabinets, a base and the wall cabinets over it counted once (each room's runs are
measured as the wall length their cabinets cover; a cabinet list without positions uses tall + the
longer of base or wall), with a smallest install. Installation is optional: the customer picks "We
install it" or "Delivery only" on the materials step (ProjectSpec.install, missing = yes), and the
owner can switch it at review. The price shows what installation adds; every other line keeps its
price either way.
All numbers live in supabase/functions/_shared/plans/rates.ts, which is in .gitignore (the repo is
public) and deployed with the functions from the owner's Mac; a backup sits in the private table
plan_settings (key "rates"). CI uses rates.example.ts: same shape, same public sell prices, made-up
internals. Recipes are calibrated to the published prices above. Finish tiers scale the fronts'
material (Tafisa lowest, Shinnoki veneer highest, painted adds paint $ per sq ft). Door styles add $
per front sq ft (Shaker > Slim shaker > Flat). Customers see a range around the
computed sell, rounded. There is a minimum job.

## What's left to the builder

Exact recipe numbers within the calibration, visual details of the 3D scene, copy (plain, warm, no
em dashes), and the AI prompts, tuned against private test plan sets (kept outside the repo).

## Quality gates

Unit tests (layout, codes, takeoff, engine calibration, sell table equals engine), plan-read eval on
the 4 test sets, Playwright screenshots at 390px and 1440px, then four judges (homeowner UX,
estimator accuracy, visual design and rendering, security and cost) must each score 9/10 or better.

## Paying for a second design (owner, 2026-11-28)

The first design per person is free: 3D, drawings, the instant range and the owner's final price.
From the second design on, each design is $29 (it comes off the cabinet order: the final price
shows the credit and the payment schedule is on what is left) or $4.99 a month for unlimited
designs (aimed at trade clients; monthly fees are not credited). All charges start from the
second design; there are no other fees.

- A person is one email key (lower case, no +tag, no Gmail dots), stored on every design
  (plan_quotes.email_key). "Earlier designs" counts that key's sent designs (status new, sent,
  won, lost); drafts do not count.
- The gate sits in finalize: the design is saved, its files checked and kept, and it stays a
  draft with payment.needed. The browser shows the choice and opens Stripe Checkout (checkout
  action). Stripe's webhook (POST plan-quote?hook=stripe, signature checked, each event once
  through plan_stripe_events) marks the design paid and sends it on exactly like a free one.
  Coming back to /price-my-plans?paid=1 the page waits for that and shows the sent screen;
  ?paid=0 shows the choice again. Unpaid drafts go with the 7-day draft cleanup.
- Monthly members live in plan_members, kept in step by customer.subscription.updated and
  .deleted; a member's design is sent free. Members manage the plan (card, cancel) through
  Stripe's customer portal from their design page (billing action).
- Off until both STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET are set; plan_settings "paywall" =
  "off" turns it off again. With it off every design is free, as before.
