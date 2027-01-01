// Price my plans: the shared data model.
//
// Pure TypeScript with no imports, so the browser (Vite) and the edge
// functions (Deno) use the exact same file. All sizes are INCHES.
// Plan coordinates: x to the right, y down the page (into the room), origin
// at the top-left corner of the area's bounding box. 3D maps plan (x, y) to
// world (x, z) with y up.

export type AreaKind = "kitchen" | "vanity" | "closet" | "paneling" | "builtin" | "bar";

export type DoorStyle = "slab" | "shaker" | "slim-shaker";
export type HardwareStyle = "brass" | "black" | "steel" | "push";

/** What the customer picked. One set for the whole project, optionally overridden per area. */
export interface Materials {
  door: DoorStyle;
  /** MaterialPanel.id from src/data/finishes (e.g. "tafisa-muse", "shinnoki-s4-milk-oak") or "paint:<id>" (see catalog.ts PAINT_COLORS). */
  finish: string;
  /** Raphael Stone panel id (e.g. "raphael-montreux"), "none" (no countertop) or "own" (customer supplies it). */
  counter: string;
  hardware: HardwareStyle;
  /**
   * Stone on the wall behind the counter: "low" a 4 in strip, "full" from the counter to the wall
   * cabinets. Missing means "low". See splash.ts for what each room shows and pays for.
   */
  splash?: "low" | "full";
}

/** A cabinet read from the plan by its code (B24, DB30, SB36, W3036, TP302494.8 ...). See codes.ts. */
export interface CabinetCode {
  code: string;
  kind: "base" | "wall" | "tall" | "vanity" | "filler" | "panel" | "appliance" | "other";
  /** Width in inches. */
  width: number;
  height?: number;
  depth?: number;
  qty: number;
  /** Plain words for the customer, e.g. "Drawer base 30 in". */
  label?: string;
  /**
   * 0..1, how sure the code reader is. Missing means a code we know. A code read only by its
   * first letter (B -> base, W -> wall, T/U/P -> tall, V -> vanity) comes back low (0.4).
   */
  confidence?: number;
}

export type KitchenShape = "one-wall" | "L" | "U" | "galley";

export interface KitchenSpec {
  shape: KitchenShape;
  /**
   * Cabinet run length along each wall, in order.
   * one-wall: [a]; L: [top, left]; U: [left, top, right]; galley: [top, bottom].
   * For L and U, a corner is shared: each run is measured to the corner wall.
   */
  walls: number[];
  /** Wall cabinets above the counter on the runs (not over the window gaps). */
  uppers: boolean;
  /** Height of wall cabinets: 30, 36 or 42. */
  upperHeight: number;
  /** Ceiling height, default 96. */
  ceiling: number;
  /** Tall units (pantry or oven tower), 24 to 30 in wide each, placed at the run ends. */
  tallUnits: number;
  island?: { length: number; depth: number; seats: boolean };
  /**
   * A peninsula: a counter leg attached to the open end of the main run (one-wall and L only),
   * cabinets facing the kitchen, finished back, seating overhang on the outside, no wall cabinets.
   * length is measured from the wall run's front edge to the free end.
   */
  peninsula?: { length: number; depth: number; seats: boolean };
  appliances: {
    sink: boolean;
    dishwasher: boolean;
    range: boolean;
    /** Range width: 24, 30, 36 or 48 (layout.ts RANGE_WIDTHS). */
    rangeWidth?: number;
    fridge: boolean;
    /** Fridge width: 24, 30, 36, 42 or 48 (layout.ts FRIDGE_WIDTHS). */
    fridgeWidth?: number;
    hood: boolean;
  };
  /**
   * A window above the counter: no wall cabinets there, and the sink centers on it when it can.
   * wall is the index in `walls`. Missing means we never asked or there is none.
   */
  window?: { wall: number; width: number };
  /**
   * The room depth the customer measured, wall to wall, straight across from the main cabinet wall.
   * Galley: between the two cabinet walls. Island: from the cabinet wall to the wall across.
   * Missing means we never asked, so we make no claim about walkways.
   */
  across?: number;
  /** Does a wall stop the cabinets at that end? Missing means we never asked. */
  stops?: { left: boolean; right: boolean };
  /** Explicit cabinet list read from a plan with cabinet codes. When present, pricing uses it instead of the auto layout's lengths. */
  cabinets?: CabinetCode[];
  /**
   * The kitchen exactly as the plan draws it: what stands where, piece by piece. When present,
   * the layout, the 3D, the drawings and the price follow it (drawn.ts) and nothing is moved.
   * Missing: we plan the kitchen ourselves from the wall lengths.
   */
  drawn?: DrawnKitchen;
}

/** What can stand on the floor, in customer words: see DRAWN_FLOOR in drawn.ts. */
export type DrawnFloorKind = "base" | "drawers" | "sink" | "corner" | "dishwasher" | "range" | "fridge" | "tall" | "oven" | "open" | "filler";
/** What hangs above the counter. "open": nothing there (a window, bare wall). */
export type DrawnUpperKind = "wall" | "hood" | "open" | "filler";

export interface DrawnFloor {
  kind: DrawnFloorKind;
  /** Inches along the wall. A corner cabinet: the inches it takes on this wall, from the corner. */
  width: number;
  /** The code printed on the plan, if any. Drop it when the customer changes the kind or the width. */
  code?: string;
  /** Front to back, only when the plan shows a shallower or deeper cabinet than usual (a 12 in deep pantry). */
  depth?: number;
}
export interface DrawnUpper {
  kind: DrawnUpperKind;
  width: number;
  /** Cabinet height when the plan shows it: 12, 15, 18, 24, 30, 36 or 42. Missing: KitchenSpec.upperHeight. */
  height?: number;
  code?: string;
}
/** One wall, left to right as you stand in the room and look at it. */
export interface DrawnWall {
  floor: DrawnFloor[];
  /** From the same left end as `floor`. Missing: wall cabinets over the base cabinets, as we would hang them. Empty: none. */
  upper?: DrawnUpper[];
}
export interface DrawnKitchen {
  /** Same order as KitchenSpec.walls. */
  walls: DrawnWall[];
  /** The island's cabinet side, left to right as you stand at it. Missing: we fill it. */
  island?: DrawnFloor[];
  /** The peninsula's cabinet side, from the wall to the free end. Missing: we fill it. */
  peninsula?: DrawnFloor[];
  /** Which end of walls[0] the peninsula leaves from, as you look at that wall. Missing: right. */
  peninsulaEnd?: "left" | "right";
}

export interface VanitySpec {
  width: number;
  depth: number;
  sinks: 1 | 2;
  mount: "floating" | "standing";
  /** Box height without top, default 30 floating / 34.5 standing. */
  height?: number;
}

export interface ClosetSpec {
  type: "reach-in" | "walk-in";
  /** Built-in run along each wall, in order (reach-in: [a]; walk-in: 1 to 3 walls). */
  walls: number[];
  /** Height of the units, default 84. */
  height: number;
  /** Doors on the units (true) or open shelving and hanging (false). */
  doors: boolean;
}

export interface PanelingSpec {
  length: number;
  height: number;
  style: "flat" | "shaker" | "fluted";
}

export interface BuiltinSpec {
  type: "bookcase" | "media" | "bench" | "desk" | "pantry" | "mudroom";
  length: number;
  height: number;
  depth: number;
}

export interface BarSpec {
  length: number;
  /** A back bar (wall run of cabinets behind the bar). */
  backBar: boolean;
  seats: boolean;
}

/** Where on the uploaded plans an area was found. box is [ymin, xmin, ymax, xmax] normalized 0..1000 (Gemini convention). */
export interface SourceBox {
  page: number;
  box: [number, number, number, number];
}

export interface Area {
  id: string;
  kind: AreaKind;
  /** Customer-facing name: "Kitchen", "Primary bath vanity", "Hall closet". */
  name: string;
  kitchen?: KitchenSpec;
  vanity?: VanitySpec;
  closet?: ClosetSpec;
  paneling?: PanelingSpec;
  builtin?: BuiltinSpec;
  bar?: BarSpec;
  /** Per-area material choice; missing fields fall back to ProjectSpec.materials. */
  materials?: Partial<Materials>;
  sources?: SourceBox[];
  /** 0..1, how sure the plan reader is about the sizes. */
  confidence?: number;
  /** Plain words shown to the customer when something needs checking ("Please check the island length"). */
  check?: string;
  /** Free notes from the plan (owner-facing). */
  notes?: string;
  /**
   * How many identical copies of this area the job has, default 1 ("Typical unit kitchen, 8 units").
   * The takeoff multiplies the area's lines by it; more than 2 is priced by hand.
   */
  count?: number;
}

export interface ProjectSpec {
  version: 1;
  areas: Area[];
  materials: Materials;
  /**
   * Where the spec came from: page count of the uploaded plans (big sets are priced by hand),
   * and `skipped`: how many useful pages the plan reader did not read (PlanRead.skippedPages.length).
   * Any skipped page means the job is priced by hand.
   */
  source?: { pages?: number; files?: number; read?: "ai" | "typed" | "partial" | "failed"; skipped?: number };
  /** A home or a business (restaurant, shop, office). The plan reader and the screens set it; business jobs are priced by hand. */
  projectType?: "home" | "business";
  /**
   * Installation by Green Cabinets. Missing means yes. False: supply and delivery only
   * (stone tops are still installed by the stone shop).
   */
  install?: boolean;
  /** They pick the cabinets up from us: no delivery in the price. Only counts with `install: false` (see handover in area.ts). */
  pickup?: boolean;
  /**
   * It goes outside our boroughs, and the delivery price is told after we look at the distance: none
   * of it is in this price. Only counts for delivery (see bringsIt and forZip in area.ts).
   */
  far?: boolean;
  /** Items the owner adds at review (sell price, optional cost). Never set by customers. */
  extras?: Array<{ id: string; label: string; price: number; cost?: number }>;
}

// ---------------------------------------------------------------- layout

export type PieceKind =
  | "base" // door base
  | "drawer-base"
  | "sink-base"
  | "corner-base"
  | "dishwasher"
  | "range"
  | "fridge"
  | "wall"
  | "corner-wall"
  | "hood"
  | "tall" // pantry / oven tower
  | "filler"
  | "end-panel"
  | "vanity"
  | "closet-hang" // hanging section
  | "closet-shelves"
  | "closet-drawers"
  | "panel" // wall paneling bay
  | "bookcase"
  | "bench"
  | "desk"
  | "bar-front";

export interface Piece {
  id: string;
  kind: PieceKind;
  /** Distance from the start of the run to the piece's left edge (facing the run). */
  x: number;
  width: number;
  height: number;
  depth: number;
  /** Bottom of the piece above the floor. */
  elevation: number;
  doors: number;
  drawers: number;
  /** Shop label, e.g. "B24", "SB36", "DW24", "R30", "REF36", "W3036", "TP2496". */
  label: string;
  /** True for appliances (no cabinetry priced). */
  appliance?: boolean;
  /** A front that does not open over the doors (the sink bowl is behind it): no handle, not a drawer. */
  fixedFront?: boolean;
  /** Closet hanging sections: one long rod ("single") or two rods, one above the other ("double"). 2D and 3D draw what this says. */
  hang?: "single" | "double";
  /** Closet rods, inches above the piece's bottom, the high one first. */
  rods?: number[];
  /** Open units and closet sections: the underside of every shelf inside, inches above the piece's bottom, low to high (the unit's own top and bottom are not in it). */
  shelves?: number[];
  /** Upright boards between two shelves over a wide opening, inches from the piece's left edge (from the lowest shelf up). */
  dividers?: number[];
  /** The place for a TV in a media wall: the largest usual screen that fits, its outside size, and its bottom edge above the piece's bottom. */
  tv?: { inches: number; w: number; h: number; z: number };
  /** Coat hooks on the open back of a mudroom: their height above the piece's bottom, and how many, evenly spaced. */
  hooks?: { at: number; count: number };
}

export interface Run {
  id: string;
  /** Index in the area's runs. */
  index: number;
  /** Length of the run in inches. */
  length: number;
  /** Plan position of the run's start (back corner, at the wall), inches. */
  origin: [number, number];
  /** Direction along the run in plan degrees: 0 = +x (right), 90 = +y (down). Cabinets face to the run's right-hand side (into the room). */
  angle: number;
  pieces: Piece[];
  /**
   * Countertop span along the run, [from, to] in run inches, and its depth.
   * Wall runs: the top runs from the wall out `depth`. Island runs (island: true):
   * `depth` is the whole top; 1 in overhangs the cabinet side and the rest overhangs
   * behind the run's origin line (the seating side).
   */
  counter?: { from: number; to: number; depth: number };
  /** Exposed run ends that get a finished end panel. */
  finishedEnds: Array<"start" | "end">;
  /** Free-standing run (island / bar front): both faces visible. */
  island?: boolean;
  /** An island-like run attached at its start to a wall run (kitchen peninsula). */
  peninsula?: boolean;
  /** People sit at this island, peninsula or bar: only then do stools stand there, however far its top hangs over. */
  seats?: boolean;
  /** Sink centers along the run in run inches (vanity tops). Kitchens use the sink-base piece instead. */
  sinks?: number[];
  /**
   * Drawn kitchens only: bare floor the plan leaves between or beside the cabinets, [from, to] in run
   * inches. No cabinet and no countertop there, and the cabinet sides that face it are finished.
   */
  gaps?: Array<[number, number]>;
}

export interface NkbaCheck {
  id: string;
  ok: boolean;
  /** Plain words for customers: "Sink has counter space on both sides". */
  text: string;
  /** When failed: why, in plain words. */
  why?: string;
  /** The measured number behind the check when there is one, in inches (the tightest walkway, for example). */
  value?: number;
}

/** Something the customer asked for that the room has no space for. */
export type LeftOut = "sink" | "dishwasher" | "range" | "fridge" | "tall" | "island" | "peninsula";

/** Does the island the customer asked for fit? See islandAdvice() in layout.ts. */
export interface IslandAdvice {
  ok: boolean;
  /**
   * What is in the way: "sides" the cabinets on the side walls, "across" the wall across the room,
   * "facing" two facing walls with no room depth given.
   */
  reason?: "sides" | "across" | "facing";
  /** The biggest island that fits, ready to put in KitchenSpec.island. Missing when none does. */
  fits?: { length: number; depth: number; seats: boolean };
}

export interface AreaLayout {
  areaId: string;
  kind: AreaKind;
  runs: Run[];
  ceiling: number;
  /** Plan bounding box of the area in inches (room or wall extents). */
  bounds: { w: number; d: number };
  checks: NkbaCheck[];
  /**
   * The window above the counter (KitchenSpec.window): run is the index in `runs`, from/to are
   * inches along that run, sill and head are heights above the floor. Missing: no window.
   */
  window?: { run: number; from: number; to: number; sill: number; head: number };
  /** The room depth the customer measured (KitchenSpec.across), from the main wall to the wall across. */
  across?: number;
  /** Kitchen only: which ends of the cabinets a wall stops (KitchenSpec.stops). That end gets a filler, no end panel. */
  stops?: { left: boolean; right: boolean };
  /** What was asked for and did not fit, so it is not in `runs`. Without a sink, stove or fridge the job is priced by hand. */
  leftOut?: LeftOut[];
  /** True when the kitchen follows the plan's own arrangement (KitchenSpec.drawn): price and pictures are for its pieces. */
  drawn?: true;
  /** Sub-type that changes how the area looks: paneling style ("flat" | "shaker" | "fluted"), built-in type ("bookcase" | "media" | ...), closet type ("reach-in" | "walk-in"), vanity mount ("floating" | "standing"). */
  variant?: string;
}

// ---------------------------------------------------------------- takeoff

/**
 * Line keys priced by the engine. Units:
 * lf = linear feet, sf = square feet, ea = each, hr = hours.
 */
export type LineKey =
  | "base-lf" // base cabinets (incl. drawer/sink/corner bases)
  | "wall-lf" // wall cabinets, 36 in reference height (qty is height-weighted)
  | "tall-lf" // tall units 84 to 96 in
  | "island-back-sf" // finished back/sides of islands and bars
  | "end-panel-ea" // finished end panels
  | "vanity-lf"
  | "vanity-float-ea" // wall-hung vanity mounting
  | "closet-lf" // closet units, 84 in reference height (height-weighted)
  | "closet-door-sf" // doors on closet units
  | "panel-flat-sf"
  | "panel-shaker-sf"
  | "panel-fluted-sf"
  | "builtin-lf" // bookcases, media walls, desks, mudroom (height-weighted, 90 in reference)
  | "bench-lf"
  | "counter-sf" // Raphael Stone countertop, fabricated and installed
  | "sink-cutout-ea" // a sink cut into a stone top (kitchen, vanity, bar)
  | "corner-ea" // corner base fittings: lazy susan or blind corner pull-out
  | "hardware-ea" // knobs / pulls / push latches
  | "delivery-ea"
  | "design-hr"
  | "install-lf"; // installation, per foot of cabinets (base and the wall cabinets over it count once)

export interface Line {
  /** Area this line belongs to; "project" for delivery and design. */
  areaId: string;
  key: LineKey;
  qty: number;
  /** Finish tier used for the fronts (see catalog.ts FinishTier). */
  tier: string;
  door: DoorStyle;
  /** Hardware style for hardware-ea lines; counter id for counter-sf lines. */
  option?: string;
  /** Customer-facing words, e.g. "Base cabinets, 14 ft". */
  label: string;
}

// ---------------------------------------------------------------- prices

export interface PriceRange {
  low: number;
  high: number;
  /** The computed sell price the range is built around. */
  mid: number;
}

export type PriceGroupId = "cabinets" | "counter" | "handles" | "install" | "delivery";

/** What customers see. Never contains costs. */
export interface CustomerPrice {
  areas: Array<{ areaId: string; name: string } & PriceRange>;
  total: PriceRange;
  /**
   * Set when the job is too big or too custom for an instant range (large commercial sets,
   * long bars, big paneling, very large totals). Screens then say "we price this one by hand"
   * instead of showing numbers. reason is customer words.
   */
  handPriced?: { reason: string };
  /**
   * The same total in plain groups, rounded like the other prices, only the groups that cost something.
   * "delivery" holds design and drawings too; "counter" holds the sink cutouts. The lows add up to
   * total.low and the highs to total.high. Says nothing about rates, costs or hours.
   */
  groups?: Array<{ id: PriceGroupId } & Pick<PriceRange, "low" | "high">>;
  /**
   * Installation: whether this price includes it, and what it adds (whole dollars, the
   * smallest install applied). `amount` is 0 for jobs with nothing to install.
   */
  install?: { included: boolean; amount: number };
}

/** One row of the owner's cost report. */
export interface CostLine extends Line {
  /** What the cabinets, panels, hardware and fittings cost us, built and finished. */
  material: number;
  /** Our people: installation and design time, $. */
  labor: number;
  /** Outsourced (stone fabrication and install, delivery). */
  sub: number;
  cost: number;
  sell: number;
}

export interface CostReport {
  lines: CostLine[];
  totals: {
    material: number;
    /** Installation and design time, $ (the installation minimum included). */
    labor: number;
    /** Feet of cabinets installed (0 when the customer left installation out). */
    installFt: number;
    /** Installation cost, $, with the smallest install applied. */
    install: number;
    /** Design hours. */
    designHrs: number;
    sub: number;
    direct: number;
    overhead: number;
    contingency: number;
    /** direct + overhead + contingency: the price with zero profit. */
    floor: number;
    profit: number;
    sell: number;
    /** profit / sell */
    margin: number;
  };
  rates: { install: { perFt: number; minimum: number }; designHour: number; overhead: number; contingency: number; profit: number };
  customer: CustomerPrice;
}

// ---------------------------------------------------------------- plan reading

export interface PlanPage {
  index: number;
  kind: "floor-plan" | "cabinet-plan" | "elevation" | "schedule" | "detail" | "cover" | "other";
  title?: string;
  scale?: string;
  /** Does this page show millwork / cabinetry? */
  millwork: boolean;
  /** 0..1, how useful the page is for pricing the millwork (set by the plan reader's page finder). */
  score?: number;
  /** Short names of the rooms or millwork items seen on the page ("Kitchen", "Primary bath"). */
  areas?: string[];
}

export interface PlanRead {
  pages: PlanPage[];
  areas: Area[];
  /** Project-level notes (address, designer, finish schedule hints). */
  notes: string[];
  model: string;
  /**
   * How the read went, ready to copy into ProjectSpec.source: every uploaded page, the number of
   * files, and "ai" (every useful page was read) or "partial" (some pages were skipped or failed).
   * A read where nothing worked throws instead (PlanReadError, whose `source` says "failed").
   * `skipped` (only when some were): how many pages were not read, skippedPages plus failedPages.
   */
  source?: { pages: number; files?: number; read: "ai" | "partial" | "failed"; skipped?: number };
  /** Home or business (restaurant, bar, office, shop, hotel, lobby, amenity spaces, a developer's multi-unit set), ready to copy into ProjectSpec.projectType. */
  projectType?: "home" | "business";
  /** True when some useful pages were not read: see skippedPages and failedPages. */
  partial?: boolean;
  /** Pages (PlanPageImage.index, 0-based) that looked useful but were over the reading budget. */
  skippedPages?: number[];
  /** Pages (PlanPageImage.index, 0-based) the reader tried to sort or read but could not. */
  failedPages?: number[];
  /** Why failedPages failed: "busy" (reader quota used up), "limit" (too many reads from this visitor), "timeout", "failed". */
  failedCode?: "busy" | "limit" | "timeout" | "failed";
}
