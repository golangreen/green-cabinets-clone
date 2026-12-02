import SwiftUI
import Observation

enum AppTab: Hashable {
    case home, work, plans, materials, contact
}

/// Something the person made with a tool, waiting to go out with their request.
struct Attachment: Identifiable, Codable, Hashable {
    enum Kind: String, Codable {
        case ar, measure, scan, drawing, photo
        var label: String {
            switch self {
            case .ar: return "AR picture"
            case .measure: return "Measurement picture"
            case .scan: return "Room scan picture"
            case .drawing: return "Drawing"
            case .photo: return "Photo"
            }
        }
    }
    var id = UUID()
    var kind: Kind
    var title: String
    var jpeg: Data
}

struct MeasuredLength: Identifiable, Codable, Hashable {
    var id = UUID()
    var meters: Double
    var name: String = ""
}

/// Everything collected for one request: pictures, lengths and finishes.
/// Saved on the phone, so it survives closing the app.
struct ProjectBasket: Codable {
    var items: [Attachment] = []
    var lengths: [MeasuredLength] = []
    /// Finishes, woods and looks the person liked ("Tafisa Cream Puff (TFL: M2034)")
    var picks: [String] = []

    var count: Int { items.count + lengths.count + picks.count }
    var isEmpty: Bool { count == 0 }

    init() {}

    // Lenient, so a project saved by an older version still opens
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        items = try c.decodeIfPresent([Attachment].self, forKey: .items) ?? []
        lengths = try c.decodeIfPresent([MeasuredLength].self, forKey: .lengths) ?? []
        picks = try c.decodeIfPresent([String].self, forKey: .picks) ?? []
    }
}

@Observable
final class AppModel {
    var tab: AppTab = .home
    /// The Price my plans builder (restored at launch from its saved draft)
    let flow: PlanFlow
    /// The builder's screen state (reading, price), one per app so a read goes on when the tab is left
    let plans: PlansSession
    /// The Measure quick action asked for the camera measure; the Price my plans tab takes it up
    var pendingMeasure = false
    var toast: String?
    /// "Match a color" is open
    var showColorMatch = false
    /// When the last request went to the office
    var lastSent: Date? = UserDefaults.standard.object(forKey: "lastSent") as? Date {
        didSet { UserDefaults.standard.set(lastSent, forKey: "lastSent") }
    }

    var basket = ProjectBasket() { didSet { saveBasket() } }
    /// The last board sent to the office, kept so it can still be saved or printed
    var sentBasket: ProjectBasket? { didSet { save(sentBasket, "sent.json") } }

    /// Units for measurements and drawings, remembered
    var unit: LengthUnit = .ftin { didSet { UserDefaults.standard.set(unit.rawValue, forKey: "unit") } }

    private let dir: URL = {
        let d = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        try? FileManager.default.createDirectory(at: d, withIntermediateDirectories: true)
        return d
    }()

    @MainActor init() {
        flow = PlanFlow.restore()
        plans = PlansSession(flow: flow)
        if let raw = UserDefaults.standard.string(forKey: "unit"), let u = LengthUnit(rawValue: raw) { unit = u }
        if let d = try? Data(contentsOf: dir.appendingPathComponent("basket.json")),
           let b = try? JSONDecoder().decode(ProjectBasket.self, from: d) { basket = b }
        if let d = try? Data(contentsOf: dir.appendingPathComponent("sent.json")),
           let s = try? JSONDecoder().decode(ProjectBasket.self, from: d) { sentBasket = s }
    }

    private func save<T: Encodable>(_ value: T?, _ name: String) {
        let url = dir.appendingPathComponent(name)
        DispatchQueue.global(qos: .utility).async {
            if let value { try? JSONEncoder().encode(value).write(to: url, options: .atomic) } else { try? FileManager.default.removeItem(at: url) }
        }
    }

    private func saveBasket() {
        let b = basket, url = dir.appendingPathComponent("basket.json")
        DispatchQueue.global(qos: .utility).async { try? JSONEncoder().encode(b).write(to: url, options: .atomic) }
    }

    // MARK: Collecting

    func add(images: [UIImage], kind: Attachment.Kind, title: String, quiet: Bool = false) {
        let new = images.compactMap { img -> Attachment? in
            guard let data = img.scaledJPEG(maxSide: 1800, quality: 0.78) else { return nil }
            return Attachment(kind: kind, title: title, jpeg: data)
        }
        guard !new.isEmpty else { return }
        basket.items.append(contentsOf: new)
        if quiet { return }
        say(new.count == 1 ? "1 picture added to your message" : "\(new.count) pictures added to your message")
    }

    func add(lengths: [Double]) {
        guard !lengths.isEmpty else { return }
        basket.lengths.append(contentsOf: lengths.map { MeasuredLength(meters: $0) })
    }

    func openPlans() { tab = .plans }

    // MARK: Picks

    func isPicked(_ line: String) -> Bool { basket.picks.contains(line) }

    /// "Save this color": keeps the choice with the message, without leaving the page.
    func togglePick(_ line: String) {
        if let i = basket.picks.firstIndex(of: line) {
            basket.picks.remove(at: i)
            Haptics.light()
            say("Taken out of your message", haptic: false)
        } else {
            basket.picks.append(line)
            say("Saved to your message")
        }
    }

    func say(_ text: String, haptic: Bool = true) {
        if haptic { Haptics.success() }
        toast = text
        AccessibilityNotification.Announcement(text).post()
        let shown = text
        DispatchQueue.main.asyncAfter(deadline: .now() + 3) { [weak self] in
            if self?.toast == shown { self?.toast = nil }
        }
    }

    /// Short, readable reference that ties a picture to what the office received.
    static func newReference() -> String {
        let a = Array("ABCDEFGHJKLMNPQRSTUVWXYZ23456789")
        return "GC-" + String((0..<6).map { _ in a[Int.random(in: 0..<a.count)] })
    }
}
