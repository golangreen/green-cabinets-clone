// Price my plans: EXAMPLE rates for CI only. Arbitrary round numbers picked by hand;
// nothing here is derived from our real rates (rates.ts, not in git).
// CI copies this file to rates.ts when rates.ts is missing. Prices made with it are
// meaningless, so the calibration tests skip themselves when version is "example".

export type { Recipe, Rates } from "./rates.types.ts";
import type { Rates } from "./rates.types.ts";

export const RATES: Rates = {
  "version": "example",
  "salt": "example-aOmVVn5mH9qalCZKNqRSWL5x12kEoQyg",
  "install": {
    "perFt": 30,
    "minimum": 300
  },
  "designHour": 40,
  "overhead": 0.1,
  "contingency": 0.1,
  "profit": 0.2,
  "tiers": {
    "tfl": 1,
    "egger": 1.4,
    "hpl": 1.8,
    "acrylic": 2.2,
    "veneer": 3,
    "paint": 1.6
  },
  "paintPerFrontSf": 20,
  "doors": {
    "slab": {
      "perSf": 0
    },
    "slim-shaker": {
      "perSf": 15
    },
    "shaker": {
      "perSf": 30
    }
  },
  "hardware": {
    "brass": {
      "material": 32
    },
    "black": {
      "material": 27
    },
    "steel": {
      "material": 24
    },
    "push": {
      "material": 41
    }
  },
  "recipes": {
    "base-lf": {
      "what": "Base cabinets",
      "unit": "ft",
      "box": 70,
      "fronts": 20,
      "frontSf": 2,
      "sub": 0
    },
    "wall-lf": {
      "what": "Wall cabinets (36 in high)",
      "unit": "ft",
      "box": 70,
      "fronts": 20,
      "frontSf": 2,
      "sub": 0
    },
    "tall-lf": {
      "what": "Tall cabinets (90 in high)",
      "unit": "ft",
      "box": 70,
      "fronts": 20,
      "frontSf": 2,
      "sub": 0
    },
    "island-back-sf": {
      "what": "Finished island or bar back",
      "unit": "sq ft",
      "box": 70,
      "fronts": 20,
      "frontSf": 2,
      "sub": 0
    },
    "end-panel-ea": {
      "what": "Finished end panel",
      "unit": "each",
      "box": 70,
      "fronts": 20,
      "frontSf": 2,
      "sub": 0
    },
    "vanity-lf": {
      "what": "Vanity cabinet",
      "unit": "ft",
      "box": 70,
      "fronts": 20,
      "frontSf": 2,
      "sub": 0
    },
    "vanity-float-ea": {
      "what": "Wall-hung vanity mounting",
      "unit": "each",
      "box": 100,
      "fronts": 0,
      "frontSf": 0,
      "sub": 0
    },
    "closet-lf": {
      "what": "Closet units (84 in high)",
      "unit": "ft",
      "box": 70,
      "fronts": 20,
      "frontSf": 2,
      "paintSf": 4,
      "sub": 0
    },
    "closet-door-sf": {
      "what": "Closet doors",
      "unit": "sq ft",
      "box": 70,
      "fronts": 20,
      "frontSf": 2,
      "sub": 0
    },
    "panel-flat-sf": {
      "what": "Flat wall paneling",
      "unit": "sq ft",
      "box": 70,
      "fronts": 20,
      "frontSf": 2,
      "sub": 0
    },
    "panel-shaker-sf": {
      "what": "Shaker wall paneling",
      "unit": "sq ft",
      "box": 70,
      "fronts": 20,
      "frontSf": 2,
      "sub": 0
    },
    "panel-fluted-sf": {
      "what": "Fluted wall paneling",
      "unit": "sq ft",
      "box": 70,
      "fronts": 20,
      "frontSf": 2,
      "sub": 0
    },
    "builtin-lf": {
      "what": "Built-ins (90 in high)",
      "unit": "ft",
      "box": 70,
      "fronts": 20,
      "frontSf": 2,
      "paintSf": 4,
      "sub": 0
    },
    "bench-lf": {
      "what": "Bench",
      "unit": "ft",
      "box": 70,
      "fronts": 20,
      "frontSf": 2,
      "paintSf": 4,
      "sub": 0
    },
    "counter-sf": {
      "what": "Stone countertop (Raphael Stone)",
      "unit": "sq ft",
      "box": 0,
      "fronts": 0,
      "frontSf": 0,
      "sub": 30
    },
    "sink-cutout-ea": {
      "what": "Sink cutout in the stone",
      "unit": "each",
      "box": 130,
      "fronts": 0,
      "frontSf": 0,
      "sub": 0
    },
    "corner-ea": {
      "what": "Corner fittings (lazy susan or blind corner pull-out)",
      "unit": "each",
      "box": 130,
      "fronts": 0,
      "frontSf": 0,
      "sub": 0
    },
    "hardware-ea": {
      "what": "Handles, pulls or latches",
      "unit": "each",
      "box": 70,
      "fronts": 20,
      "frontSf": 2,
      "sub": 0
    },
    "delivery-ea": {
      "what": "Delivery",
      "unit": "trip",
      "box": 0,
      "fronts": 0,
      "frontSf": 0,
      "sub": 260
    },
    "design-hr": {
      "what": "Design and drawings",
      "unit": "hour",
      "box": 0,
      "fronts": 0,
      "frontSf": 0,
      "sub": 0
    },
    "install-lf": {
      "what": "Installation",
      "unit": "ft",
      "box": 0,
      "fronts": 0,
      "frontSf": 0,
      "sub": 0
    }
  },
  "rangeLow": 0.93,
  "rangeHigh": 1.12,
  "minimum": 2500
};
