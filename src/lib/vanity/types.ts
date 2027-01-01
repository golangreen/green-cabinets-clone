// Bathroom vanity designer: the design a customer makes. Plain data, all sizes in inches.

export type Piece = "vanity" | "cabinet" | "set";
export type StyleId = "two-drawer" | "four-drawer" | "six-drawer" | "doors" | "doors-drawers" | "stone-apron" | "powder";
export type Mount = "floating" | "standing";
export type SinkId = "undermount" | "vessel" | "stone";
export type Side = "left" | "center" | "right";
export type ShelfSide = "none" | "left" | "right" | "both" | "middle";
export type HandleId = "channel" | "push" | "bar" | "knob" | "edge";
export type MetalId = "brass" | "black" | "nickel" | "chrome";
export type Grain = "across" | "up";
export type DrainId = "wall" | "floor" | "unsure";
export type WallLook = "plaster" | "tile" | "dark";
export type CabinetStyleId = "framed-shelf" | "framed" | "led";

export interface CabinetDesign {
  style: CabinetStyleId;
  width: number;
  height: number;
  depth: number;
  mount: "surface" | "recessed";
  shelf: Exclude<ShelfSide, "none">;
  shelfWidth: number;
  openBase: boolean;
  qty: number;
}

export interface VanityDesign {
  piece: Piece;
  style: StyleId;
  width: number;
  /** Cabinet box height, without the countertop. */
  height: number;
  /** Cabinet depth, fronts included. */
  depth: number;
  /** Top of the countertop above the finished floor. */
  counterHeight: number;
  mount: Mount;
  sinks: 1 | 2;
  sink: SinkId;
  sinkSide: Side;
  faucet: "deck" | "wall";
  /** Two rows of drawers: the same height, or a deeper bottom drawer. */
  rowSplit: "even" | "deep-bottom";
  shelf: ShelfSide;
  shelfWidth: number;
  openBase: boolean;
  finish: string;
  grain: Grain;
  handle: HandleId;
  metal: MetalId;
  counter: string;
  drain: DrainId;
  wallLeft: boolean;
  wallRight: boolean;
  qty: number;
  cabinet: CabinetDesign;
  /** The wall in the picture. Not for sale. */
  wall: WallLook;
}

export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** A cut in a drawer box, open at the back, so it clears the sink bowl or the drain trap. */
export interface Notch {
  around: "bowl" | "trap";
  /** Center, from the middle of the vanity. */
  x: number;
  w: number;
  /** From the back of the box toward the front. */
  d: number;
}

export interface DrawerBox extends Rect {
  /** Slide length = box length, front to back. */
  length: number;
  notches: Notch[];
}

export interface FrontPart extends Rect {
  kind: "drawer" | "door" | "fixed";
  row: number;
  col: number;
  hinge?: "left" | "right";
  box: DrawerBox | null;
}

/** An open shelf bay: the clear opening. */
export interface ShelfBay extends Rect {
  /** Heights (y) of the shelves inside the bay. */
  shelves: number[];
}

export interface SinkPlace {
  x: number;
  z: number;
  /** Inside size of the bowl, and how far it hangs below the underside of the stone. */
  w: number;
  d: number;
  h: number;
}

/** An upright panel between banks and bays. */
export interface Upright {
  /** Its middle. */
  x: number;
  y0: number;
  y1: number;
  /** Its front edge: behind the fronts, or flush with them beside an open shelf. */
  z1: number;
  /** One of its sides shows in an open shelf. */
  open: boolean;
  /** One of the two that are bolted together where a wide vanity comes apart. */
  joint: boolean;
}

export interface VanityLayout {
  /** The width the customer gave. With a wall at a side it is the space, and the cabinet is smaller. */
  W: number;
  H: number;
  D: number;
  /** Bottom and top of the cabinet box above the finished floor. */
  y0: number;
  y1: number;
  /** Left and right end of the cabinet box. */
  cabX0: number;
  cabX1: number;
  /** Loose strip between the cabinet and a wall. 0: no wall there. */
  scribeLeft: number;
  scribeRight: number;
  /** Where a wide cabinet comes apart (x between its two uprights). null: one piece. */
  split: number | null;
  /** Panel thickness. */
  t: number;
  counterT: number;
  counterTop: number;
  overFront: number;
  overLeft: number;
  overRight: number;
  toeKick: number;
  fronts: FrontPart[];
  bays: ShelfBay[];
  /** The open shelf under the drawers, if any. */
  base: Rect | null;
  /** Upright panels between banks and bays (x centers). */
  dividers: number[];
  /** The same panels with their heights and depth. */
  uprights: Upright[];
  /** Clear openings for drawers and doors, between ends and uprights. */
  openings: Array<{ x0: number; x1: number }>;
  /** Gap above each row: the finger channel, or a 1/8 in joint. */
  channel: number;
  sinks: SinkPlace[];
  apron: boolean;
  /** Drain center out from the wall, and its height range above the floor. */
  drain: { fromWall: number; low: number; high: number; at: number; trapBottom: number };
}
