import Foundation
import Observation
import UIKit

/// The words the engine hands the screens (`words` call), the same ones the website shows.
struct PlanWords: Decodable {
    struct AreaWord: Decodable { var one: String; var blurb: String }
    var readerOff: String
    var busy: String
    var privacy: String
    var areas: [String: AreaWord]

    /// Used only if the engine is missing: the app still shows plain words.
    static let fallback = PlanWords(
        readerOff: "Add your plans, then tell us your rooms and sizes. We check every size against your plans before your final price.",
        busy: PlanError.busyWords,
        privacy: "Your plans are private. Google's AI reads them to find the cabinets; only Green Cabinets sees your plans and details.",
        areas: [:])
}

/// A room in words: what is in it, and a note when its sizes need checking (describe.ts `areaSummary`, `checkWords`).
struct PlanDescribed: Decodable {
    struct Note: Decodable { var lead: String; var rest: String }
    var summary: String
    var check: Note?
}

/// What the price bar shows.
enum PlanPriceState: Equatable {
    /// No rooms yet: no bar.
    case none
    /// Asking for the price list.
    case working
    case range(CustomerPrice)
    /// The engine could not price a room: we confirm the price by email.
    case confirmByEmail
    /// No price list at all (offline and none saved): never "$0".
    case needsInternet
}

/// Screen state for the Price my plans tab that is not part of the saved draft: is the reader on, the price list
/// in memory, the read that is running, and the sheets that are open.
@Observable @MainActor
final class PlansSession {
    /// The website's privacy line when AI reading is switched off (PRIVACY_WORDS_NO_AI).
    static let privacyNoAI = "Your plans are private: only Green Cabinets sees your plans and details."
    /// The consent line, shown before the first read.
    static let consentLine = "Google's AI reads your plans to find the rooms and sizes. Nothing else is shared."
    /// After this long, reading offers to type sizes (OFFER_TYPING_AFTER_MS).
    static let offerTypingAfter: TimeInterval = 20

    let flow: PlanFlow
    let api: PlansAPI

    /// Not switched off. True until the reader says otherwise (any trouble counts as on, like the website).
    private(set) var readerOn = true
    private(set) var words = PlanWords.fallback

    // The price
    private(set) var priceState = PlanPriceState.none
    @ObservationIgnored private var table: JSONValue?
    @ObservationIgnored private var tableTask: Task<Void, Never>?

    // Reading
    private(set) var isReading = false
    private(set) var message = ""
    private(set) var fraction = 0.0
    private(set) var readStartedAt: Date?
    /// The person is typing sizes while the read goes on behind.
    private(set) var inBackground = false
    private(set) var backgroundError: String?
    /// A read that finished while the person had typed rooms: they choose whether to add what it found.
    private(set) var pending: (read: PlanRead, pages: Int)?
    @ObservationIgnored private var readTask: Task<Void, Never>?
    @ObservationIgnored private var runID = 0

    // Sheets
    var editingAreaID: String?
    var newAreaID: String?
    var addRoomOpen = false
    var addRoomTitle = "What are we pricing?"
    var askProjectInSheet = false
    var addRoomMode = AddRoomMode.normal

    enum AddRoomMode { case normal, whileReading, instead }

    init(flow: PlanFlow, api: PlansAPI = PlansAPI()) {
        self.flow = flow
        self.api = api
    }

    // MARK: Start

    /// Asks the reader's status, loads the engine's words and the price. Safe to call again.
    func start() async {
        if let w: PlanWords = try? flow.engine.call("words", ["install": true]) { words = w }
        #if DEBUG
        if let forced = DebugLaunch.value("-plansReader") {
            readerOn = forced != "off"
            refreshPrice()
            return
        }
        #endif
        refreshPrice()
        readerOn = await api.readerOn()
    }

    /// The word for a kind of room ("Kitchen", "Bathroom vanity") and what it is for.
    func kindWords(_ kind: AreaKind) -> (one: String, blurb: String) {
        if let w = words.areas[kind.rawValue] { return (w.one, w.blurb) }
        return (kind.rawValue.capitalized, "")
    }

    func describe(_ area: Area) -> PlanDescribed {
        struct Args: Encodable { var area: Area }
        if let d: PlanDescribed = try? flow.engine.call("describe", Args(area: area)) { return d }
        return PlanDescribed(summary: kindWords(area.kind).one + ".", check: nil)
    }

    func tags(_ areas: [Area]) -> [String: String] {
        struct Args: Encodable { var areas: [Area] }
        return (try? flow.engine.call("tags", Args(areas: areas))) ?? [:]
    }

    func completed(_ area: Area) -> Area {
        struct Args: Encodable { var area: Area }
        return (try? flow.engine.call("completeArea", Args(area: area))) ?? area
    }

    // MARK: Price

    /// Works out the range for the rooms as they are now. The price list is fetched once and kept in memory.
    func refreshPrice() {
        guard !flow.spec.areas.isEmpty else {
            priceState = .none
            return
        }
        guard let table else {
            if case .needsInternet = priceState {} else { priceState = .working }
            loadTable()
            return
        }
        struct Args: Encodable { var spec: ProjectSpec; var table: JSONValue }
        do {
            let price: CustomerPrice? = try flow.engine.call("price", Args(spec: flow.spec, table: table))
            priceState = price.map(PlanPriceState.range) ?? .none
        } catch {
            priceState = .confirmByEmail
        }
    }

    private func loadTable() {
        guard tableTask == nil else { return }
        tableTask = Task { [weak self] in
            guard let self else { return }
            do {
                let t = try await api.sellTable()
                table = t
                tableTask = nil
                refreshPrice()
            } catch {
                tableTask = nil
                priceState = flow.spec.areas.isEmpty ? .none : .needsInternet
            }
        }
    }

    /// Try the price list again (the person tapped the price bar).
    func retryPrice() {
        guard table == nil else { return refreshPrice() }
        priceState = .working
        loadTable()
    }

    // MARK: Reading

    func startReading() {
        guard !isReading, !flow.planFiles.isEmpty else { return }
        runID += 1
        let id = runID
        let typedBefore = !flow.spec.areas.isEmpty
        isReading = true
        inBackground = false
        backgroundError = nil
        pending = nil
        message = "Opening your plans"
        fraction = 0.02
        readStartedAt = Date()
        flow.readStatus = .reading
        flow.readError = nil
        flow.goTo(.check)
        readTask = Task { [weak self] in
            guard let self else { return }
            do {
                let read = try await readPlans(store: flow.files, api: api, engine: flow.engine) { [weak self] p in
                    guard let self, self.runID == id else { return }
                    // Progress can go back between reads (the website's too): never show the bar going back.
                    self.fraction = max(self.fraction, min(1, p.fraction))
                    self.message = p.message
                }
                guard runID == id else { return }
                finish(read, typedBefore: typedBefore)
            } catch {
                guard runID == id else { return }
                fail(error as? PlanError ?? PlanError(code: "failed"))
            }
        }
    }

    private func finish(_ read: PlanRead, typedBefore: Bool) {
        let pages = flow.totalPages
        flow.lastRead = read
        isReading = false
        let typed = !flow.spec.areas.isEmpty && (inBackground || typedBefore)
        inBackground = false
        if typed {
            flow.readStatus = .done
            pending = (read, pages)
        } else {
            flow.loadRead(read, totalPages: pages)
        }
    }

    private func fail(_ error: PlanError) {
        let wasBackground = inBackground
        isReading = false
        inBackground = false
        if error.code == "stopped" { return }
        if error.code == "off" {
            readerOn = false
            flow.readStatus = flow.spec.areas.isEmpty ? .none : .done
            flow.goTo(.plans)
            return
        }
        flow.readError = error
        if let src = error.source, flow.spec.areas.isEmpty { flow.setPlanSource(read: .failed, pages: src.pages) }
        if wasBackground, !flow.spec.areas.isEmpty {
            flow.readStatus = .done
            backgroundError = error.words
        } else {
            flow.readStatus = .failed
        }
    }

    func cancelReading() {
        runID += 1
        readTask?.cancel()
        readTask = nil
        isReading = false
        inBackground = false
        flow.readStatus = flow.spec.areas.isEmpty ? .none : .done
        flow.readError = nil
        flow.goTo(.plans)
    }

    /// "Add them": the rooms the read found go after the person's own.
    func acceptPending() {
        guard let p = pending else { return }
        flow.loadRead(p.read, totalPages: p.pages, append: true)
        pending = nil
    }

    func dismissPending() {
        pending = nil
        backgroundError = nil
    }

    /// Clears a read error so the Check step shows the rooms screen again.
    func clearReadError() {
        flow.readError = nil
        if flow.readStatus == .failed || flow.readStatus == .stopped { flow.readStatus = flow.spec.areas.isEmpty ? .none : .done }
    }

    // MARK: Rooms

    /// A room picked in the sheet. Typing sizes (not reading) sets the plan source to typed.
    func addRoom(_ kind: AreaKind) {
        guard let area = flow.addArea(kind) else { return }
        switch addRoomMode {
        case .normal:
            if flow.roomSource == nil || flow.roomSource == .typed { flow.roomSource = .typed }
            if flow.spec.source == nil || flow.spec.source?.read == .typed || flow.spec.source?.read == .failed {
                flow.setPlanSource(read: .typed, pages: flow.planFiles.isEmpty ? nil : flow.totalPages)
            }
        case .instead:
            flow.roomSource = .typed
            flow.setPlanSource(read: .typed, pages: flow.planFiles.isEmpty ? nil : flow.totalPages)
            clearReadError()
        case .whileReading:
            flow.roomSource = .typed
            flow.setPlanSource(read: .typed)
            inBackground = true
        }
        addRoomOpen = false
        newAreaID = area.id
        flow.goTo(.check)
        editingAreaID = area.id
    }

    func openAddRoom(_ mode: AddRoomMode, title: String = "What are we pricing?", askProject: Bool = false) {
        addRoomMode = mode
        addRoomTitle = title
        askProjectInSheet = askProject && flow.spec.projectType == nil
        addRoomOpen = true
    }

    func removeRoom(_ id: String) {
        flow.removeArea(id: id)
        if flow.spec.areas.isEmpty, flow.roomSource == .typed { flow.roomSource = nil }
    }
}
