import Foundation

// Price my plans: the data model, field for field the same as the website's
// supabase/functions/_shared/plans/types.ts (the engine, the functions and the app all share it).
// All sizes are INCHES. Every optional there is optional here, so a plan read that goes through
// Swift and back never loses a field the reader set (cabinets, sources, confidence, check, notes, count).
// Sets that are closed in types.ts are enums (their raw values are the JSON strings); the ones
// that would clash with other app types are nested (Materials.Door, KitchenSpec.Shape ...).

// MARK: - Rooms

enum AreaKind: String, Codable, CaseIterable, Sendable {
    case kitchen, vanity, closet, paneling, builtin, bar
}

/// What the customer picked. One set for the whole project, optionally overridden per room.
struct Materials: Codable, Equatable, Sendable {
    enum Door: String, Codable, CaseIterable, Sendable {
        case slab, shaker
        case slimShaker = "slim-shaker"
    }
    enum Hardware: String, Codable, CaseIterable, Sendable {
        case brass, black, steel, push
    }
    var door: Door
    /// A panel id such as "tafisa-muse", or "paint:<id>".
    var finish: String
    /// A Raphael Stone panel id, "none" (no countertop) or "own" (the customer supplies it).
    var counter: String
    var hardware: Hardware
}

/// types.ts `Partial<Materials>`: a room's own picks, over the project's.
struct PartialMaterials: Codable, Equatable, Sendable {
    var door: Materials.Door?
    var finish: String?
    var counter: String?
    var hardware: Materials.Hardware?
}

/// A cabinet read from the plan by its code (B24, DB30, SB36, W3036, TP302494.8 ...).
struct CabinetCode: Codable, Equatable, Sendable {
    enum Kind: String, Codable, Sendable {
        case base, wall, tall, vanity, filler, panel, appliance, other
    }
    var code: String
    var kind: Kind
    /// Inches.
    var width: Double
    var height: Double?
    var depth: Double?
    var qty: Int
    /// Plain words for the customer, e.g. "Drawer base 30 in".
    var label: String?
    /// 0 to 1, how sure the code reader is. Missing means a code we know.
    var confidence: Double?
}

/// An island or a peninsula.
struct IslandSpec: Codable, Equatable, Sendable {
    var length: Double
    var depth: Double
    var seats: Bool
}

struct KitchenAppliances: Codable, Equatable, Sendable {
    var sink: Bool
    var dishwasher: Bool
    var range: Bool
    var rangeWidth: Double?
    var fridge: Bool
    var fridgeWidth: Double?
    var hood: Bool
}

struct KitchenSpec: Codable, Equatable, Sendable {
    enum Shape: String, Codable, CaseIterable, Sendable {
        case oneWall = "one-wall"
        case L, U, galley
    }
    var shape: Shape
    /// Cabinet run length along each wall, in order (see types.ts for the order by shape).
    var walls: [Double]
    var uppers: Bool
    var upperHeight: Double
    var ceiling: Double
    var tallUnits: Int
    var island: IslandSpec?
    var peninsula: IslandSpec?
    var appliances: KitchenAppliances
    /// A cabinet list read from a plan with cabinet codes; pricing uses it when present.
    var cabinets: [CabinetCode]?
}

struct VanitySpec: Codable, Equatable, Sendable {
    enum Mount: String, Codable, Sendable {
        case floating, standing
    }
    var width: Double
    var depth: Double
    /// 1 or 2.
    var sinks: Int
    var mount: Mount
    var height: Double?
}

struct ClosetSpec: Codable, Equatable, Sendable {
    enum Kind: String, Codable, Sendable {
        case reachIn = "reach-in"
        case walkIn = "walk-in"
    }
    var type: Kind
    var walls: [Double]
    var height: Double
    var doors: Bool
}

struct PanelingSpec: Codable, Equatable, Sendable {
    enum Style: String, Codable, CaseIterable, Sendable {
        case flat, shaker, fluted
    }
    var length: Double
    var height: Double
    var style: Style
}

struct BuiltinSpec: Codable, Equatable, Sendable {
    enum Kind: String, Codable, CaseIterable, Sendable {
        case bookcase, media, bench, desk, pantry, mudroom
    }
    var type: Kind
    var length: Double
    var height: Double
    var depth: Double
}

struct BarSpec: Codable, Equatable, Sendable {
    var length: Double
    var backBar: Bool
    var seats: Bool
}

/// Where on the uploaded plans a room was found. `box` is [ymin, xmin, ymax, xmax], 0 to 1000.
struct SourceBox: Codable, Equatable, Sendable {
    var page: Int
    var box: [Double]
}

struct Area: Codable, Equatable, Identifiable, Sendable {
    var id: String
    var kind: AreaKind
    /// What the customer sees: "Kitchen", "Primary bath vanity", "Hall closet".
    var name: String
    var kitchen: KitchenSpec?
    var vanity: VanitySpec?
    var closet: ClosetSpec?
    var paneling: PanelingSpec?
    var builtin: BuiltinSpec?
    var bar: BarSpec?
    var materials: PartialMaterials?
    var sources: [SourceBox]?
    /// 0 to 1, how sure the plan reader is about the sizes.
    var confidence: Double?
    /// Plain words for the customer when something needs checking.
    var check: String?
    var notes: String?
    /// How many identical copies of this room the job has (default 1). More than 2 is priced by hand.
    var count: Int?
}

// MARK: - The project

/// "ai" (every useful page was read), "typed", "partial" or "failed".
enum ReadState: String, Codable, Sendable {
    case ai, typed, partial, failed
}

enum ProjectKind: String, Codable, Sendable {
    case home, business
}

/// Where the spec came from (ProjectSpec.source).
struct SpecSource: Codable, Equatable, Sendable {
    var pages: Int?
    var files: Int?
    var read: ReadState?
    var skipped: Int?
}

/// An item the owner adds at review. Customers never set these.
struct ExtraItem: Codable, Equatable, Sendable {
    var id: String
    var label: String
    var price: Double
    var cost: Double?
}

struct ProjectSpec: Codable, Equatable, Sendable {
    var version: Int = 1
    var areas: [Area]
    var materials: Materials
    var source: SpecSource?
    var projectType: ProjectKind?
    /// Installation by Green Cabinets. Missing means yes.
    var install: Bool?
    var extras: [ExtraItem]?
}

// MARK: - Layout

struct Run: Codable, Equatable, Sendable {
    /// Index in the room's runs.
    var index: Int
    /// Length of the run in inches.
    var length: Double
}

struct NkbaCheck: Codable, Equatable, Identifiable, Sendable {
    var id: String
    var ok: Bool
    /// Plain words: "Sink has counter space on both sides".
    var text: String
    /// When failed: why, in plain words.
    var why: String?
    /// The measured number behind the check, in inches.
    var value: Double?
}

/// The part of the engine's layout the screens read. Other keys of the layout are ignored.
struct AreaLayout: Codable, Equatable, Sendable {
    var areaId: String
    var kind: AreaKind
    var runs: [Run]
    var checks: [NkbaCheck]
}

// MARK: - Prices

struct PriceRange: Codable, Equatable, Sendable {
    var low: Double
    var high: Double
    /// The computed price the range is built around.
    var mid: Double
}

/// One room's range (types.ts `{ areaId, name } & PriceRange`).
struct AreaPrice: Codable, Equatable, Sendable {
    var areaId: String
    var name: String
    var low: Double
    var high: Double
    var mid: Double
}

/// What customers see. Never contains costs.
struct CustomerPrice: Codable, Equatable, Sendable {
    struct HandPriced: Codable, Equatable, Sendable {
        /// In customer words.
        var reason: String
    }
    struct Install: Codable, Equatable, Sendable {
        var included: Bool
        var amount: Double
    }
    var areas: [AreaPrice]
    var total: PriceRange
    /// Set when the job is priced by hand: show no numbers, show the reason.
    var handPriced: HandPriced?
    var install: Install?
}

// MARK: - Plan reading

struct PlanPage: Codable, Equatable, Sendable {
    enum Kind: String, Codable, Sendable {
        case floorPlan = "floor-plan"
        case cabinetPlan = "cabinet-plan"
        case elevation, schedule, detail, cover, other
    }
    var index: Int
    var kind: Kind
    var title: String?
    var scale: String?
    /// Does this page show millwork or cabinetry?
    var millwork: Bool
    /// 0 to 1, how useful the page is for pricing.
    var score: Double?
    var areas: [String]?
}

/// How a read went (PlanRead.source).
struct ReadSource: Codable, Equatable, Sendable {
    var pages: Int
    var files: Int?
    var read: ReadState
    var skipped: Int?
}

struct PlanRead: Codable, Equatable, Sendable {
    /// "busy", "limit", "timeout" or "failed".
    enum FailedCode: String, Codable, Sendable {
        case busy, limit, timeout, failed
    }
    var pages: [PlanPage]
    var areas: [Area]
    /// Project-level notes (address, designer, finish schedule hints).
    var notes: [String]
    var model: String
    var source: ReadSource?
    var projectType: ProjectKind?
    /// True when some useful pages were not read.
    var partial: Bool?
    var skippedPages: [Int]?
    var failedPages: [Int]?
    var failedCode: FailedCode?
}

// MARK: - Catalog (the engine's `catalog` and `finish` calls)

struct FinishInfo: Codable, Equatable, Identifiable, Sendable {
    enum Kind: String, Codable, Sendable {
        case panel, paint, stone
    }
    var id: String
    var name: String
    /// "Tafisa", "Shinnoki", "Egger", "Raphael Stone", "Paint" ...
    var brand: String
    var kind: Kind
    /// "tfl", "egger", "hpl", "acrylic", "veneer" or "paint".
    var tier: String
    /// Customer words for the tier ("Real wood veneer").
    var tierWords: String
    /// Supplier photo, large.
    var image: String?
    /// Supplier photo, small.
    var thumb: String?
    /// A flat color when there is no photo.
    var hex: String?
    /// Supplier codes, owner-facing.
    var codes: [String]
    var category: String?
    var woodgrain: Bool
}

struct DoorInfo: Codable, Equatable, Identifiable, Sendable {
    var id: Materials.Door
    var name: String
    var blurb: String
}

struct HardwareInfo: Codable, Equatable, Identifiable, Sendable {
    var id: Materials.Hardware
    var name: String
    var blurb: String
    /// Color for drawings.
    var hex: String
}

/// One supplier tab of the "All finishes" list.
struct FinishTab: Codable, Equatable, Identifiable, Sendable {
    var id: String
    var label: String
    var blurb: String
    var items: [FinishInfo]
}

struct Catalog: Codable, Equatable, Sendable {
    var doors: [DoorInfo]
    var hardware: [HardwareInfo]
    var leadFinishes: [FinishInfo]
    var finishTabs: [FinishTab]
    var leadCounters: [FinishInfo]
    var counters: [FinishInfo]
    var paints: [FinishInfo]
}

// MARK: - Drawings

/// One drawing the engine made: an SVG to show as an image.
struct Drawing: Codable, Equatable, Sendable {
    var title: String
    var svg: String
    var width: Double
    var height: Double
}

// MARK: - Opaque JSON (the sell table, raw read answers)

enum JSONValue: Codable, Equatable, Sendable {
    case null
    case bool(Bool)
    case number(Double)
    case string(String)
    case array([JSONValue])
    case object([String: JSONValue])

    init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if c.decodeNil() {
            self = .null
        } else if let v = try? c.decode(Bool.self) {
            self = .bool(v)
        } else if let v = try? c.decode(Double.self) {
            self = .number(v)
        } else if let v = try? c.decode(String.self) {
            self = .string(v)
        } else if let v = try? c.decode([JSONValue].self) {
            self = .array(v)
        } else {
            self = .object(try c.decode([String: JSONValue].self))
        }
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch self {
        case .null: try c.encodeNil()
        case .bool(let v): try c.encode(v)
        case .number(let v): try c.encode(v)
        case .string(let v): try c.encode(v)
        case .array(let v): try c.encode(v)
        case .object(let v): try c.encode(v)
        }
    }

    /// A member of an object (nil for anything else).
    subscript(key: String) -> JSONValue? {
        if case .object(let o) = self { return o[key] }
        return nil
    }

    var string: String? { if case .string(let v) = self { return v } else { return nil } }
    var double: Double? { if case .number(let v) = self { return v } else { return nil } }
    var bool: Bool? { if case .bool(let v) = self { return v } else { return nil } }
    var array: [JSONValue]? { if case .array(let v) = self { return v } else { return nil } }
    var object: [String: JSONValue]? { if case .object(let v) = self { return v } else { return nil } }

    /// Any encodable value as JSON.
    init<T: Encodable>(encoding value: T) throws {
        self = try JSONDecoder().decode(JSONValue.self, from: JSONEncoder().encode(value))
    }

    /// Parses JSON text. Leading whitespace is fine (the plan reader's answers start with spaces).
    static func parse(_ data: Data) throws -> JSONValue {
        try JSONDecoder().decode(JSONValue.self, from: data)
    }

    /// This value as a typed model.
    func decoded<T: Decodable>(_ type: T.Type = T.self) throws -> T {
        try JSONDecoder().decode(T.self, from: JSONEncoder().encode(self))
    }
}
