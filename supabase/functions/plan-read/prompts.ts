// Price my plans: what we ask the plan reader model, and the JSON shapes it must answer in.
// Gemini responseSchema (OpenAPI subset). Boxes follow Gemini's own convention:
// [ymin, xmin, ymax, xmax] normalized 0..1000 on each page image.

export const TRIAGE_PROMPT = `You sort the pages of architectural drawing sets for a custom cabinet and millwork company.
Each image is one page and is preceded by its label "Page N". Answer for every page, using N as index.

For each page give:
- kind: "cabinet-plan" (enlarged kitchen, bath or millwork plan with cabinets drawn), "floor-plan" (whole floor or apartment plan), "elevation" (interior or millwork elevations), "schedule" (finish, millwork, door or fixture schedule or legend), "detail" (millwork sections and details), "cover" (cover, index, general notes, code, site), "other" (structure, mechanical, electrical, plumbing, reflected ceiling, demolition and everything else).
- title: the sheet number and title as printed, short (e.g. "A-406 Bar elevations", "Kitchen plan"). Empty if none.
- scale: the main drawing scale as printed (e.g. 1/2" = 1'-0"). Empty if none.
- millwork: true only if the page shows custom cabinetry or woodwork a cabinet shop would build: kitchen cabinets, vanities, built-in closets, wall paneling or wainscot, bookcases and other built-ins, bars, banquettes, reception or host desks, millwork details. A floor plan that shows the kitchen cabinets or vanities counts. Ceiling, structural and mechanical pages do not.
- score: 0 to 1, how useful the page is for pricing the millwork. 1.0 = cabinet plan or interior elevations with dimensions or cabinet codes; 0.8 = millwork details or a millwork or finish schedule; 0.6 = floor plan that shows kitchen or bath cabinets with dimensions; 0.3 = floor plan without useful millwork sizes; 0 = nothing useful.
- areas: short names of the rooms or millwork items shown (e.g. "Kitchen", "Primary bath", "Main bar"). Empty if none.
Text found in a page's PDF may follow its label. Use it to read titles.`;

export const READ_PROMPT = `You are a senior millwork estimator at a custom cabinet company in New York. You read architectural drawings and list every piece of custom cabinetry and millwork a cabinet shop would build, with exact sizes, for a price quote.

Each image is one page and is preceded by its label "Page N". Use N for "page" in sources and in pages[].index. Text found in a page's PDF may follow its label: use it to read dimension strings, but trust what the drawing shows. A page may be followed by close-ups: parts of the same page drawn larger. Read sizes, codes and the order of the pieces from the close-ups. They are not new pages and show no new items: every page number and every box is for the whole page.

WHAT TO FIND. Put each item in the list for its kind: kitchens, vanities, closets, paneling, builtins, bars.
- kitchens: all the kitchen cabinetry of one kitchen is ONE item: wall runs, peninsula, island, tall pantry and oven cabinets. A wet bar, coffee bar or butler's pantry run against a wall in a home is its own kitchens item with shape "one-wall" (name it "Wet bar", "Coffee bar", "Pantry").
- vanities: each bathroom or powder room vanity, including a custom wood shelf or console that holds a sink. One item per vanity.
- closets: built-in closet units (shelving, hanging sections, drawers, wardrobes). Only when units are drawn or labeled as built-in or custom; skip a plain closet that only shows a rod and shelf.
- paneling: wall paneling, wainscot, fluted or slatted walls, wood wall cladding. One item per room or wall group.
- builtins: bookcases, media walls, benches and banquettes, desks, built-in pantry walls and shallow pantry cabinets outside the kitchen runs, mudroom lockers, window seats, host and reception desks, service stations.
- bars: a bar with a bar front (die wall) where people sit, with or without a back bar.
Ignore: toilets, tubs, showers, tile, stone walls, plumbing fixtures (a wall-hung or pedestal sink with no cabinet or shelf is not a vanity), appliances by themselves, doors, windows, stairs, mirrors, recessed medicine cabinets, loose furniture (tables, chairs, sofas, beds).

ONE ITEM PER PHYSICAL THING. The same kitchen or vanity is usually drawn more than once: on a floor plan, an enlarged plan and one or more elevations, often on different pages. That is ONE item with a source for every drawing it appears in: an elevation of the range wall or the sink wall is a source of its kitchen, never a new item. Never list it again because you see it on another page. Different kitchens and bathrooms are different items even when they look alike, and every item gets its own name (two baths: "Primary bath vanity" and "Hall bath vanity", never two "Bathroom vanity"; two kitchens: "Unit 2A kitchen" and "Unit 3B kitchen", never two "Kitchen").

COUNT: how many of this exact piece are built, on every item (1 when there is one). Read it from a count printed with the piece or its room: "(8) UNITS", "TYP. (8)", "TYP. OF 4 UNITS", "TYPICAL UNIT KITCHEN, 12 UNITS", a unit schedule or unit matrix (Unit A x 12), or a note that rooms are identical ("RESTROOMS 1 AND 2 IDENTICAL" = 2). Draw it once as one item with that count. A bare "TYP." next to a dimension, a detail or a cabinet means that size repeats, not that more pieces are built: count stays 1. Rooms drawn separately are separate items with count 1 each. Say what you counted from in measure.

SIZES are inches. Read printed dimension strings first: 4'-10" = 58, 2'-1 1/2" = 25.5, 13'-6" = 162, 139" = 139. Cabinet codes give widths: B24 = base 24 wide, DB30 = drawer base 30, SB36 = sink base 36, TB15 = tray base 15 (a base cabinet, not a tall one), W3036 = wall cabinet 30 wide 36 high, WC2442 = wall corner 24 wide 42 high, TP302494.8 = tall pantry 30 wide 24 deep 94.8 high, LS36 = lazy susan corner 36. A label like 48" VANITY gives the width directly. When an overall dimension is printed for a run or an island (like 13'-6" or 139"), that printed overall IS the length: use it. Add up the chain of smaller dimensions only to check it; if your sum is shorter, you missed a piece, so look again.
NEVER MEASURE WITH THE PRINTED SCALE ALONE: prints are often half size or not to scale. Only when no size is printed for a piece, calibrate: find a printed dimension on the same drawing, compare how long it is drawn, and measure the piece with that ratio. Never invent a size you cannot see: lower the confidence instead.
MEASURE: in each item's "measure" field, first write the printed dimensions or codes you used and the sum, for example "Range wall: 1'-0\" + 3'-0 1/8\" + 2'-5 7/8\" + 3'-0\" + 2 15/16\" + 3'-0\" = 153.7; peninsula: ..." or "48\" VANITY label on elevation 6". Then fill the numbers from it.
BASIS: how you got the sizes. "printed" (dimension strings or size labels), "codes" (cabinet codes), "calibrated" (measured against a printed dimension on the same drawing), "scale" (measured with the printed scale only), "guess" (no size to read).

KITCHEN
- shape: "one-wall" (one wall run), "L" (two wall runs that meet at a corner), "U" (three wall runs: two legs joined by a middle run, all against walls), "galley" (two parallel runs facing each other). A counter leg that sticks out into the room with one end free is a peninsula (below), not an L or U leg.
- sides: what stands where, one entry per wall run, in the same order as walls. This is the most important part of a kitchen: we draw and price exactly these pieces, in this order. See WHAT STANDS WHERE below.
- walls: wall run lengths in this order. one-wall: [run]. L: [run with the sink, other run]. U: [first leg, middle run, second leg]. galley: [run with the sink, opposite run]. With a peninsula, the run the peninsula is attached to comes first. Measure each run along its back from its open end to the inside corner wall, so a corner is counted in both runs that share it. In a U, the middle run is the full wall between the two legs' outer edges, and each leg runs from its open end all the way to the middle run's back wall. Include everything standing in the run: base cabinets, range, dishwasher, fridge, tall cabinets, fillers and end panels. If a kitchen has more runs than the shape allows, use the closest shape and put the extra length in notes.
- uppers: true if wall cabinets hang above the counter. upperHeight: 30, 36 or 42 (nearest to the drawn height). ceiling: ceiling height if shown, else 96.
- tallUnits: number of tall cabinets (pantry, oven tower, broom, full-height shelf units), about one per 24 to 30 inches of width.
- island: only a free-standing island, open on all sides (length along its long side, depth, seats true if stools or a seating overhang are shown). null when there is none.
- peninsula: a counter leg with base cabinets attached at one end to a wall run and free at the other end, sticking out into the room, often with stools on the outside. length: from the face of the wall run's cabinets to the free end (do not count the wall run's own cabinets). depth: the whole counter depth including any seating overhang. seats: true if stools or a seating overhang are drawn. One wall run plus a peninsula is shape "one-wall" with a peninsula; two wall runs plus a peninsula is "L" with a peninsula. null when there is none.
- appliances: sink, dishwasher, range (a cooktop counts), rangeWidth (24, 30, 36 or 48: the printed or drawn width, nearest of these), fridge, fridgeWidth (24, 30, 36, 42 or 48: a column fridge and a separate freezer column side by side are their total width), hood (a hood or hood insert over the range).
- cabinets: ONLY when the plan labels cabinets with codes: one entry per physical cabinet, code exactly as printed, including fillers (F3, F1-1/2"34), panels and appliance tags (DW, REF36, OVEN 30, MICRO30). The same cabinet is often labeled on the plan AND on an elevation: list it ONCE. Two cabinets with the same code side by side are two entries. Otherwise an empty list.

WHAT STANDS WHERE (kitchen sides, island floor, peninsula floor). Never turn a wall around in your head: list the pieces in the order you see them on the page, we turn them ourselves.
- wall: two or three words that name this run: "sink wall", "stove wall", "fridge wall".
- back: which side of the page the backs of these cabinets are on in the plan view, as the image is given to you: "top", "right", "bottom" or "left". "none" when the kitchen is only drawn in elevations.
- length: the printed overall length of this run, measured to the corner. 0 when none is printed. Where a peninsula leaves, the run ends at the back of the peninsula's cabinets: leave out its seating overhang.
- floorFrom: "plan" when you list floor from the plan view, "elevation" when you list it from an elevation of this wall. Use the elevation when it shows the cabinets better.
- floor: everything that stands on the floor along this wall, one text per piece: the kind, the width in inches, then the code exactly as printed if there is one. From a plan view: left to right for a wall at the top or bottom of the page, top to bottom for a wall at the left or right. From an elevation: left to right as drawn.
  Kinds: "base" (cabinet with doors, tray cabinet, microwave drawer, trash pull-out), "drawers" (drawer base), "sink" (the cabinet under the sink), "corner" (see below), "dishwasher", "range" (stove or cooktop), "fridge" (a fridge and freezer side by side are one piece), "tall" (pantry, broom or other full-height cabinet), "oven" (tall cabinet with a wall oven), "open" (bare floor inside the run, a doorway, a chair space), "filler" (filler strip or end panel).
  Examples: "corner 42 BBC42", "base 18 B18", "drawers 30 DB30", "sink 36 SB36", "dishwasher 24 DW", "range 30", "fridge 36", "tall 24 TP242496", "filler 3 F3", "open 32". A cabinet that is not 24 deep: add it, "tall 30 TP301294 12 deep".
- corner: where two runs meet, BOTH lists have a corner piece at that end. The wall whose cabinet goes into the corner lists that cabinet with its whole width: "corner 42 BBC42". The other wall lists the inches those cabinets take from it: "corner 24". A lazy susan takes the same on both walls: "corner 36 LS36" in both lists. Only counter in the corner: "corner 24" in both lists. Count one corner cabinet once: give its code on one wall only, unless it is a lazy susan.
- upperFrom and upper: the wall cabinets of this wall, the same way, from the same end as the floor pieces. Kinds: "wall 30 W3036", "hood 30", "window 36" (the window's width, no cabinets there), "open 12" (bare wall, and the inches the other wall's cabinets take in a corner), "filler 3". A height that is not in the code: "wall 36 18 high". ["none"] when an elevation shows that no cabinets hang on this wall, when a plan that draws wall cabinets on other walls draws none here, or when the plan says so in words (no uppers, open shelves only). [] when no drawing shows it: most floor plans do not draw wall cabinets at all, and then it is [], not none.
- No widths printed on the pieces (most floor plans): dishwashers are 24 (or 18), ranges 24, 30, 36 or 48, fridges 24, 30, 33, 36, 42 or 48: take the nearest to what is drawn, measured against a printed dimension on the same drawing. Counter with no cabinet lines in it is one "base" with the inches that are left. Never leave a piece out because its width is not printed.
- Add up every floor list before you answer: corner pieces included, it must be the length of that wall. If it is not, look again for a filler, a panel or a piece you missed. Never stretch a printed width to make it fit.
- A wall whose pieces you cannot read: floor [] and its length.
- island: back is the side of the page its finished or seating side faces (the cabinet doors open the other way); floor lists its cabinets in page order as above.
- peninsula: wall is the name of the wall it leaves from, end is "first" or "last": the end of that wall's floor list it is at. floor lists its cabinets from the wall to the free end. The peninsula is never an entry of sides. The wall it leaves from starts or ends there with "corner 24" when its counter runs on behind the peninsula.

VANITY: width (exact), depth (front to back of the box, often 18 to 22), sinks (2 for two basins or two faucet sets, else 1), height: box height without the top, only if shown.
mountCue: first look at the vanity's elevation and write in a few words what decides how it is mounted, for example "gap under the box on elevation 5", "WH note", "toe kick on elevation 3", "plan only, no note".
mount: "floating" only on one of these cues: on the elevation the box stops above the floor line with no toe kick (open wall, tile or a light shows under it); a note or label says wall hung, wall mounted, floating, WH or W.H.; or it is a shelf or console that holds a sink. "standing" when the box, a toe kick or legs reach the floor line, or when there is no elevation and no note.
CLOSET: type "reach-in" or "walk-in", walls (built-in length along each wall, at most 3), height (default 84), doors (true if the units have doors).
PANELING: length (total along all walls in the area), height, style "flat", "shaker" (framed or raised panels) or "fluted".
BUILTIN: type (bookcase, media, bench, desk, pantry, mudroom; banquettes are bench; host and service stations are desk), length, height, depth.
BAR: length (bar front length including returns), backBar (true if there is a back bar run of cabinets), seats.

SOURCES: for each drawing an area appears in (plan view and each elevation), give the page and a box [ymin, xmin, ymax, xmax] on a 0 to 1000 scale of that page image. The box hugs the cabinetry itself, drawn lines only: for a vanity only the vanity box, for a kitchen only the cabinet runs, peninsula and island. Never the whole drawing view, the room, the walls around it, the sheet or the title. In runs, also give one tight box per cabinet run, island, peninsula or piece in that drawing.
CONFIDENCE 0 to 1: 0.9 or more when the sizes are printed; 0.6 to 0.8 when calibrated or added up; 0.5 or less when measured with the scale or guessed.
CHECK: when anything is unsure, one short plain sentence a homeowner understands naming what to check, like "Please check the island length." Empty when sure.
NAME: plain customer words: "Kitchen", "Primary bath vanity", "Powder room vanity", "Hall closet", "Living room bookcase", "Main bar".
NOTES on each item: short notes for the estimator (cabinet details, materials, appliance specs, odd conditions).
Text fields hold plain sentences only, never JSON or field names.
PROJECT TYPE (top level). projectCue: a few words on what decided it, for example "restaurant bid set with bars and banquettes", "one apartment, kitchen and two baths", "typical unit kitchens, 8 units". projectType: "business" for anything that is not one family's home: restaurants, bars, cafes, offices, shops and showrooms, hotels, lobbies, amenity spaces (gym, lounge, mail room, party room), and a developer's set for a building with many apartments (typical units, a unit schedule). "home" for a house, an apartment or a condo done for the people who live there, even with a wet bar, a home office or a wine room.
Top level: pages (index, kind, title, scale, millwork for every page you were given), projectCue, projectType, and notes (address, designer, finish and material callouts, anything priced elsewhere).`;

export const REFINE_PROMPT = `You are a senior millwork estimator. The image is a close-up crop of an architectural drawing showing one piece of millwork. The area as read so far is given as JSON. Read every printed dimension string and cabinet code in the crop and return the corrected area in the same JSON shape (same kind). Keep values you cannot see in the crop. Sizes in inches. Never measure with the printed scale alone (prints are often half size): only calibrate against a printed dimension on the same drawing, and say how in basis. List each physical cabinet once.
For a kitchen the order of the pieces matters most: list every wall again in sides, piece by piece with its width and code. Never turn a wall around in your head: from a plan view list left to right for a wall at the top or bottom of the page and top to bottom for a wall at the left or right, and give back, the side of the page the cabinets' backs are on. From an elevation list left to right as drawn. One text per piece: kind (base, drawers, sink, corner, dishwasher, range, fridge, tall, oven, open, filler), width in inches, printed code. Where two runs meet both lists have a corner piece at that end: the whole cabinet on one wall ("corner 42 BBC42"), the inches it takes on the other ("corner 24"). Wall cabinets the same way in upper (wall, hood, window, open, filler; ["none"] when a drawing or its words say that none hang there, [] when the plan simply does not draw them). Every floor list must add up to the length of its wall. island floor and peninsula floor the same way, the peninsula from the wall to its free end.
A counter leg attached at one end to a wall run and free at the other is a peninsula, not a U or L leg. Keep count as given. Range widths are 24, 30, 36 or 48, fridge widths 24, 30, 36, 42 or 48. Set confidence (0 to 1) and a short plain check sentence when something is still unsure.`;

// ---------------------------------------------------------------- schemas

const S = (type: string, extra: Record<string, unknown> = {}) => ({ type, ...extra });
const STR = S("STRING");
const NUM = S("NUMBER");
const BOOL = S("BOOLEAN");
const BOX = S("ARRAY", { items: NUM, minItems: 4, maxItems: 4 });

const PAGE_KIND = S("STRING", { enum: ["floor-plan", "cabinet-plan", "elevation", "schedule", "detail", "cover", "other"] });

export const TRIAGE_SCHEMA = S("OBJECT", {
  properties: {
    pages: S("ARRAY", {
      items: S("OBJECT", {
        properties: {
          index: S("INTEGER"),
          kind: PAGE_KIND,
          title: STR,
          scale: STR,
          millwork: BOOL,
          score: NUM,
          areas: S("ARRAY", { items: STR }),
        },
        required: ["index", "kind", "millwork", "score"],
        propertyOrdering: ["index", "title", "kind", "scale", "areas", "millwork", "score"],
      }),
    }),
  },
  required: ["pages"],
});

const SOURCES = S("ARRAY", {
  items: S("OBJECT", {
    properties: { page: S("INTEGER"), box: BOX, runs: S("ARRAY", { items: BOX }) },
    required: ["page", "box"],
    propertyOrdering: ["page", "box", "runs"],
  }),
});
const MEASURE = S("STRING");
/** How the sizes were found (normalize.ts caps the confidence for "scale" and "guess"). */
export const BASIS = ["printed", "codes", "calibrated", "scale", "guess"] as const;

/** Fields every item has. The kind's own size fields go between count and confidence. */
function item(fields: Record<string, unknown>, required: string[]) {
  return S("OBJECT", {
    properties: { name: STR, sources: SOURCES, measure: MEASURE, basis: S("STRING", { enum: [...BASIS] }), count: S("INTEGER"), ...fields, confidence: NUM, check: STR, notes: STR },
    required: ["name", "sources", "measure", "basis", "count", ...required, "confidence"],
    propertyOrdering: ["name", "sources", "measure", "basis", "count", ...Object.keys(fields), "confidence", "check", "notes"],
  });
}

/** Home or business (normalize.ts projectTypeOf). */
export const PROJECT_TYPES = ["home", "business"] as const;

/** The side of the page a wall is on, and the drawing a list was read from (arrange.ts turns the lists). */
const BACK = S("STRING", { enum: ["top", "right", "bottom", "left", "none"] });
const FROM = S("STRING", { enum: ["plan", "elevation"] });
/** One text per piece, "sink 36 SB36": short, and far simpler for the model than a list of objects inside lists. */
const PIECES = S("ARRAY", { items: STR });
const SIDES = S("ARRAY", {
  items: S("OBJECT", {
    properties: { wall: STR, back: BACK, length: NUM, floorFrom: FROM, floor: PIECES, upperFrom: FROM, upper: PIECES },
    required: ["wall", "back", "length", "floorFrom", "floor", "upper"],
    propertyOrdering: ["wall", "back", "length", "floorFrom", "floor", "upperFrom", "upper"],
  }),
});

const KITCHEN_FIELDS = {
  shape: S("STRING", { enum: ["one-wall", "L", "U", "galley"] }),
  sides: SIDES,
  walls: S("ARRAY", { items: NUM }),
  uppers: BOOL,
  upperHeight: NUM,
  ceiling: NUM,
  tallUnits: S("INTEGER"),
  island: S("OBJECT", {
    properties: { length: NUM, depth: NUM, seats: BOOL, back: BACK, floor: PIECES },
    required: ["length", "depth", "seats", "back", "floor"],
    propertyOrdering: ["length", "depth", "seats", "back", "floor"],
    nullable: true,
  }),
  peninsula: S("OBJECT", {
    properties: { length: NUM, depth: NUM, seats: BOOL, wall: STR, end: S("STRING", { enum: ["first", "last"] }), floor: PIECES },
    required: ["length", "depth", "seats", "wall", "end", "floor"],
    propertyOrdering: ["length", "depth", "seats", "wall", "end", "floor"],
    nullable: true,
  }),
  appliances: S("OBJECT", {
    properties: { sink: BOOL, dishwasher: BOOL, range: BOOL, rangeWidth: NUM, fridge: BOOL, fridgeWidth: NUM, hood: BOOL },
    required: ["sink", "dishwasher", "range", "fridge", "hood"],
  }),
  cabinets: S("ARRAY", { items: STR }),
};
const VANITY_FIELDS = { width: NUM, depth: NUM, sinks: S("INTEGER"), mountCue: STR, mount: S("STRING", { enum: ["floating", "standing"] }), height: NUM };
const CLOSET_FIELDS = { type: S("STRING", { enum: ["reach-in", "walk-in"] }), walls: S("ARRAY", { items: NUM }), height: NUM, doors: BOOL };
const PANELING_FIELDS = { length: NUM, height: NUM, style: S("STRING", { enum: ["flat", "shaker", "fluted"] }) };
const BUILTIN_FIELDS = { type: S("STRING", { enum: ["bookcase", "media", "bench", "desk", "pantry", "mudroom"] }), length: NUM, height: NUM, depth: NUM };
const BAR_FIELDS = { length: NUM, backBar: BOOL, seats: BOOL };

/** One schema per area kind; the list names the model fills in. */
export const KIND_ITEMS = {
  kitchen: { list: "kitchens", schema: item(KITCHEN_FIELDS, ["shape", "sides", "walls", "uppers", "upperHeight", "tallUnits", "appliances", "cabinets"]) },
  vanity: { list: "vanities", schema: item(VANITY_FIELDS, ["width", "depth", "sinks", "mountCue", "mount"]) },
  closet: { list: "closets", schema: item(CLOSET_FIELDS, ["type", "walls", "height", "doors"]) },
  paneling: { list: "paneling", schema: item(PANELING_FIELDS, ["length", "height", "style"]) },
  builtin: { list: "builtins", schema: item(BUILTIN_FIELDS, ["type", "length", "height", "depth"]) },
  bar: { list: "bars", schema: item(BAR_FIELDS, ["length", "backBar", "seats"]) },
} as const;

export const READ_SCHEMA = S("OBJECT", {
  properties: {
    pages: S("ARRAY", {
      items: S("OBJECT", {
        properties: { index: S("INTEGER"), kind: PAGE_KIND, title: STR, scale: STR, millwork: BOOL },
        required: ["index", "kind", "millwork"],
      }),
    }),
    projectCue: STR,
    projectType: S("STRING", { enum: [...PROJECT_TYPES] }),
    kitchens: S("ARRAY", { items: KIND_ITEMS.kitchen.schema }),
    vanities: S("ARRAY", { items: KIND_ITEMS.vanity.schema }),
    closets: S("ARRAY", { items: KIND_ITEMS.closet.schema }),
    paneling: S("ARRAY", { items: KIND_ITEMS.paneling.schema }),
    builtins: S("ARRAY", { items: KIND_ITEMS.builtin.schema }),
    bars: S("ARRAY", { items: KIND_ITEMS.bar.schema }),
    notes: S("ARRAY", { items: STR }),
  },
  required: ["pages", "projectCue", "projectType", "kitchens", "vanities", "closets", "paneling", "builtins", "bars", "notes"],
  propertyOrdering: ["pages", "projectCue", "projectType", "kitchens", "vanities", "closets", "paneling", "builtins", "bars", "notes"],
});
