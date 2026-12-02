import Foundation
import Observation

// Price my plans: the flow state every screen binds to. What the person decided (rooms, sizes, materials, step,
// contact) and what they added (plan files) is kept in the draft folder, so a phone call or a relaunch in the middle
// never loses it. The step rules, the room and material actions and "start over" follow the website's
// src/lib/plans/store.ts (the zustand `usePlanFlow`); the pure room helpers it calls live in the bundled engine
// (src/lib/plans/areas.ts), so rooms and spec merges come out exactly as on the website.
//
// UI-free: no SwiftUI here, so the macOS check harness compiles it too (scripts/plans-check.sh).
//
// The draft: `Application Support/PriceMyPlans/draft.json`, next to the plan files (PlanFileStore keeps those, and its
// own list, in the same folder). It is written 0.5 s after the last change, again by `save()` (the app calls it when
// it goes to the background), and written atomically, so a crash in the middle leaves the old draft whole. There is
// no expiry: it stays until it is sent or the person taps Start over. A draft that is missing, cut short or garbled
// starts a fresh flow (the plan files are kept: they have their own list).

// MARK: - Steps and small state types

/// The five steps of the builder. "Sent" is not a step: it is `sent != nil`.
enum FlowStep: String, Codable, CaseIterable, Sendable {
    case plans, check, materials, design, send

    /// Place in the step bar, 0 to 4 (FLOW_STEPS).
    var index: Int { Self.allCases.firstIndex(of: self) ?? 0 }
}

/// Where reading the plans got to. `stopped`: the app closed while reading. (Not `ReadState`, which says how a finished read went.)
enum ReadStatus: String, Codable, Sendable {
    case none, reading, done, failed, stopped
}

/// How the rooms got here.
enum RoomSource: String, Codable, Sendable {
    case upload, typed
}

/// When the customer wants the job, as the website's `Timing` (the owner reads these words).
enum PlanTiming: String, Codable, CaseIterable, Sendable {
    case asap
    case oneToThree = "1-3"
    case threeToSix = "3-6"
    case pricing

    /// src/lib/plans/timing.ts `TIMING_WORDS`.
    var words: String {
        switch self {
        case .asap: return "As soon as possible"
        case .oneToThree: return "In 1 to 3 months"
        case .threeToSix: return "In 3 to 6 months"
        case .pricing: return "Just pricing for now"
        }
    }
}

/// What the person typed on the Send step, kept as they type.
struct ContactDraft: Codable, Equatable, Sendable {
    var name = ""
    var email = ""
    var phone = ""
    var address = ""
    var role: PlanRole = .homeowner
    var timing: PlanTiming?
    var notes = ""

    /// The website's EMPTY_CONTACT.
    static let empty = ContactDraft()
}

extension ContactDraft {
    /// Every part is optional: a draft from another version of the app, or one part of it damaged, keeps the rest.
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.init()
        name = (try? c.decodeIfPresent(String.self, forKey: .name)) ?? ""
        email = (try? c.decodeIfPresent(String.self, forKey: .email)) ?? ""
        phone = (try? c.decodeIfPresent(String.self, forKey: .phone)) ?? ""
        address = (try? c.decodeIfPresent(String.self, forKey: .address)) ?? ""
        role = (try? c.decodeIfPresent(PlanRole.self, forKey: .role)) ?? .homeowner
        timing = (try? c.decodeIfPresent(PlanTiming.self, forKey: .timing)) ?? nil
        notes = (try? c.decodeIfPresent(String.self, forKey: .notes)) ?? ""
    }
}

/// What the Sent screen needs after the design went (saved, so it is still there after a relaunch).
struct SentInfo: Codable, Equatable, Sendable {
    var id: String
    /// The customer's own key to the design page (the "#k=" part of its link, and the key for photo renderings).
    var viewToken: String
    var customerPrice: CustomerPrice
    /// A copy of the design went to the customer's email.
    var emailed: Bool
}

/// A send that stopped at "payment needed": the design exists as a draft on the server and goes on after payment.
struct PendingPayment: Codable, Equatable, Sendable {
    var id: String
    var viewToken: String
}

/// Pages the plans have and pages that were read, when a read left some out (website `readInfo`).
struct ReadCoverage: Codable, Equatable, Sendable {
    var total: Int
    var read: Int

    /// areas.ts `readCoverage`: nil when every page was read.
    init?(of plan: PlanRead, totalPages: Int) {
        let missed = Set((plan.skippedPages ?? []) + (plan.failedPages ?? []))
        let all = max(totalPages, plan.pages.count)
        guard plan.partial == true || !missed.isEmpty, all > 0 else { return nil }
        total = all
        read = max(0, min(all, all - missed.count))
    }

    init(total: Int, read: Int) {
        self.total = total
        self.read = read
    }
}

// MARK: - What the website's catalog says (catalog.ts), kept in step by a check

extension Materials {
    /// catalog.ts `DEFAULT_MATERIALS`: what a new project starts with.
    static let defaults = Materials(door: .slimShaker, finish: "tafisa-sheer-beauty", counter: "raphael-calacatta-statuario", hardware: .brass)
}

extension AreaKind {
    /// catalog.ts `hasCounter`: the rooms that can have a countertop.
    var hasCounter: Bool { self == .kitchen || self == .vanity || self == .bar }
}

private extension PartialMaterials {
    init(_ m: Materials) {
        self.init(door: m.door, finish: m.finish, counter: m.counter, hardware: m.hardware)
    }

    /// The picks of `other` over these (a pick that `other` does not have stays).
    mutating func lay(_ other: PartialMaterials?) {
        guard let other else { return }
        door = other.door ?? door
        finish = other.finish ?? finish
        counter = other.counter ?? counter
        hardware = other.hardware ?? hardware
    }
}

// MARK: - The flow

@Observable @MainActor
final class PlanFlow {
    /// The folder inside Application Support that holds the draft and the plan files.
    static let folderName = "PriceMyPlans"
    static let draftName = "draft.json"
    /// How long after the last change the draft is written.
    static let saveDelay: Duration = .milliseconds(500)

    // MARK: State

    /// The step shown. Setting it moves `reached` forward; `goTo` also checks the person may go there.
    var step: FlowStep = .plans {
        didSet {
            if step.index > reached { reached = step.index }
            changed()
        }
    }
    /// The furthest step reached (index in `FlowStep.allCases`), so the step bar can go forward again.
    private(set) var reached = 0 { didSet { changed() } }
    /// The rooms, materials, install and project type, and where they came from. Changed by the actions below.
    private(set) var spec = PlanFlow.freshSpec { didSet { changed() } }
    /// What they typed on the Send step.
    var contact = ContactDraft.empty { didSet { changed() } }
    /// The room shown in the 3D preview on the materials step.
    var activeAreaID: String? { didSet { changed() } }
    /// How the rooms got here (`upload` after a plan read, `typed` when they typed their sizes).
    var roomSource: RoomSource? { didSet { changed() } }
    var readStatus = ReadStatus.none { didSet { changed() } }
    /// Why reading stopped (busy, failed ...), so the screen says the same thing after a relaunch.
    var readError: PlanError? { didSet { changed() } }
    /// Project notes from the plan reader (address, designer ...).
    private(set) var readNotes: [String] = [] { didSet { changed() } }
    private(set) var readModel = "" { didSet { changed() } }
    /// Set when a read left pages out.
    private(set) var readInfo: ReadCoverage? { didSet { changed() } }
    /// The last finished plan read, kept so the design can be sent with it (the owner sees what the reader found).
    var lastRead: PlanRead? { didSet { changed() } }
    /// The person tapped "Read my plans" after the plain line saying Google's AI reads them. Remembered on the phone.
    var consentAI = false { didSet { changed() } }
    /// The design went. The Sent screen shows while this is set; `startOver()` clears it.
    private(set) var sent: SentInfo? { didSet { changed() } }
    /// A send that stopped at "payment needed" (the design id and the customer's key).
    var pendingPayment: PendingPayment? { didSet { changed() } }
    /// When the person started, for the spam guard's real elapsed time. Set by the first room, file or step.
    private(set) var startedAt: Date? { didSet { changed() } }
    /// The plan files the person added (the store's list, mirrored so screens update).
    private(set) var planFiles: [PlanFile] = []

    /// The draft folder's plan files. Thread safe; add and remove through the flow (or call `filesChanged()` after).
    let files: PlanFileStore
    let engine: PlansEngine
    /// The draft folder (`Application Support/PriceMyPlans`).
    let folder: URL

    /// How many times the draft was written (for checks).
    @ObservationIgnored private(set) var saveCount = 0
    @ObservationIgnored private var saveTask: Task<Void, Never>?
    /// False while the flow is being built from the draft, so that restoring writes nothing.
    @ObservationIgnored private var ready = false

    var draftURL: URL { folder.appendingPathComponent(Self.draftName) }

    nonisolated static var freshSpec: ProjectSpec { ProjectSpec(areas: [], materials: .defaults) }

    // MARK: Step rules (store.ts canReach, canJump, isHandOnly)

    /// Sent without rooms, to be priced by hand from the plans ("Send my plans as they are").
    var isHandOnly: Bool { spec.areas.isEmpty && spec.source?.read == .failed }

    /// Can the person move on to this step with what they have?
    func canReach(_ step: FlowStep) -> Bool {
        switch step {
        case .plans, .check: return true
        case .send where isHandOnly && !planFiles.isEmpty: return true
        case .materials, .design, .send: return !spec.areas.isEmpty
        }
    }

    /// Steps the step bar may jump to: reached before, and reachable now.
    func canJump(_ target: FlowStep) -> Bool {
        guard target != step else { return false }
        return target.index <= max(reached, step.index) && canReach(target)
    }

    /// Moves to a step the person may reach; anything else is ignored.
    func goTo(_ target: FlowStep) {
        guard canReach(target) else { return }
        step = target
        markStarted()
    }

    // MARK: Rooms

    /// Adds a room with sensible sizes (the engine's `makeArea`), named "Closet", then "Closet 2" ...
    /// Nil when the engine failed: nothing was added.
    @discardableResult
    func addArea(_ kind: AreaKind) -> Area? {
        let area: Area
        do {
            area = try engine.call("makeArea", MakeAreaArgs(kind: kind, existing: spec.areas))
        } catch {
            return nil
        }
        spec.areas.append(area)
        if activeAreaID == nil { activeAreaID = area.id }
        markStarted()
        return area
    }

    /// Replaces the room with the same id (an unknown id changes nothing).
    func updateArea(_ area: Area) {
        guard let at = spec.areas.firstIndex(where: { $0.id == area.id }) else { return }
        spec.areas[at] = area
    }

    /// Removes a room. If the preview was on it, the preview moves to the first room left.
    func removeArea(id: String) {
        guard spec.areas.contains(where: { $0.id == id }) else { return }
        spec.areas.removeAll { $0.id == id }
        if activeAreaID == id { activeAreaID = spec.areas.first?.id }
    }

    /// Uses a finished plan read: its rooms replace the rooms (or are added after the typed ones with `append`).
    /// The merge is the engine's `specFromRead`; if the engine fails the read is marked failed and nothing changes.
    func loadRead(_ read: PlanRead, totalPages: Int, append: Bool = false) {
        let merged: ProjectSpec
        do {
            merged = try engine.call("specFromRead", SpecFromReadArgs(
                spec: spec, read: read, append: append, totalPages: totalPages, planFileCount: planFiles.count))
        } catch {
            readError = PlanError(code: "failed")
            readStatus = .failed
            return
        }
        spec = merged
        activeAreaID = append ? (activeAreaID ?? merged.areas.first?.id) : merged.areas.first?.id
        readNotes = read.notes
        readModel = read.model
        readStatus = .done
        readError = nil
        readInfo = ReadCoverage(of: read, totalPages: totalPages)
        if !append { roomSource = .upload }
    }

    // MARK: Materials

    /// Changes the shared set (the picks in `patch`; the rest stays).
    func setMaterials(_ patch: PartialMaterials) {
        var all = spec.materials
        if let door = patch.door { all.door = door }
        if let finish = patch.finish { all.finish = finish }
        if let counter = patch.counter { all.counter = counter }
        if let hardware = patch.hardware { all.hardware = hardware }
        spec.materials = all
    }

    /// Own choices for one room: the shared set is copied first (never a countertop for a room that has none),
    /// then the room's earlier picks, then `patch`. `nil` makes the room follow the shared set again.
    func setAreaMaterials(id: String, _ patch: PartialMaterials?) {
        guard let at = spec.areas.firstIndex(where: { $0.id == id }) else { return }
        var area = spec.areas[at]
        if let patch {
            var own = PartialMaterials(spec.materials)
            if !area.kind.hasCounter { own.counter = nil }
            own.lay(area.materials)
            own.lay(patch)
            area.materials = own
        } else {
            area.materials = nil
        }
        spec.areas[at] = area
    }

    /// Installation by Green Cabinets (true) or delivery only (false).
    func setInstall(_ install: Bool) {
        spec.install = install
    }

    /// Home or business (business jobs are priced by hand).
    func setProjectType(_ type: ProjectKind) {
        spec.projectType = type
    }

    // MARK: Plan source

    /// Where the rooms came from, sent with the design (the owner and the pricing use it). `pages` is kept when not given.
    func setPlanSource(read: ReadState, pages: Int? = nil) {
        var source = spec.source ?? SpecSource()
        if let pages, pages > 0 { source.pages = pages }
        source.files = planFiles.isEmpty ? nil : planFiles.count
        source.read = read
        spec.source = source
    }

    /// "Send my plans as they are": no rooms needed, priced by hand. Goes to Send when that is possible.
    func sendPlansAsTheyAre() {
        let pages = totalPages
        var source = spec.source ?? SpecSource()
        source.pages = pages > 0 ? pages : source.pages
        source.files = planFiles.isEmpty ? nil : planFiles.count
        source.read = .failed
        spec.source = source
        // The read status stays as it is: Back shows the screen the person came from.
        if readStatus == .reading { readStatus = .failed }
        goTo(.send)
    }

    /// Pages in the plan files (a photo is one page).
    var totalPages: Int { planFiles.reduce(0) { $0 + $1.pageCount } }

    // MARK: Plan files

    /// Copies a file the person picked into the draft folder (off the main thread) and updates `planFiles`.
    @discardableResult
    func addFile(url: URL) async throws(PlanError) -> PlanFile {
        let file = try await Self.copyIn(url, to: files)
        filesChanged()
        return file
    }

    /// Makes one file of the pages of a scan or a camera set (JPEG data, in order).
    @discardableResult
    func addFile(jpegPages: [Data], name: String) async throws(PlanError) -> PlanFile {
        let file = try await Self.copyIn(jpegPages, name: name, to: files)
        filesChanged()
        return file
    }

    func removeFile(id: String) {
        files.remove(id: id)
        filesChanged()
    }

    /// Call after changing `files` directly: refreshes `planFiles`, follows the page count and saves.
    func filesChanged() {
        planFiles = files.files
        if !planFiles.isEmpty { markStarted() }
        syncSourcePages()
        changed()
    }

    @concurrent
    private static func copyIn(_ url: URL, to store: PlanFileStore) async throws(PlanError) -> PlanFile {
        try store.add(url: url)
    }

    @concurrent
    private static func copyIn(_ pages: [Data], name: String, to store: PlanFileStore) async throws(PlanError) -> PlanFile {
        try store.add(jpegPages: pages, name: name)
    }

    /// Typed rooms or plans sent as they are: the page count sent with the design follows the files
    /// (store.ts `syncSourcePages`).
    private func syncSourcePages() {
        guard var source = spec.source, source.read == .typed || source.read == .failed, !planFiles.isEmpty else { return }
        let pages = totalPages
        guard pages > 0, pages != source.pages || source.files != planFiles.count else { return }
        source.pages = pages
        source.files = planFiles.count
        spec.source = source
    }

    // MARK: Sent and starting over

    /// The design went: keep the answer for the Sent screen. The plan files are with us now, so they are not kept
    /// on the phone; the rooms stay for the Sent screen until Start over.
    func setSent(_ info: SentInfo) {
        sent = info
        pendingPayment = nil
        for file in planFiles { files.remove(id: file.id) }
        planFiles = files.files
        save()
    }

    /// Start over: everything back to the first screen, plan files deleted. Name, email, phone and role stay
    /// (and so does the consent tap: it was given on this phone).
    func startOver() {
        for file in files.files { files.remove(id: file.id) }
        planFiles = files.files
        contact = ContactDraft(name: contact.name, email: contact.email, phone: contact.phone, role: contact.role)
        spec = Self.freshSpec
        step = .plans
        reached = 0
        activeAreaID = nil
        roomSource = nil
        readStatus = .none
        readError = nil
        readNotes = []
        readModel = ""
        readInfo = nil
        lastRead = nil
        sent = nil
        pendingPayment = nil
        startedAt = nil
        save()
    }

    private func markStarted() {
        if startedAt == nil { startedAt = Date() }
    }

    // MARK: The saved draft

    /// Writes the draft now (and cancels the write that was waiting). The app calls this when it goes to the background.
    func save() {
        saveTask?.cancel()
        saveTask = nil
        guard ready else { return }
        let draft = Draft(
            step: step, reached: reached, startedAt: startedAt, roomSource: roomSource, spec: spec,
            activeAreaID: activeAreaID, contact: contact, readNotes: readNotes, readModel: readModel,
            readStatus: readStatus, readError: readError.map(SavedError.init), readInfo: readInfo, lastRead: lastRead,
            consentAI: consentAI, sent: sent, pendingPayment: pendingPayment)
        guard let data = try? JSONEncoder().encode(draft) else { return }
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        // Atomic: written to a temporary file and moved into place, so a crash leaves the old draft whole.
        if (try? data.write(to: draftURL, options: .atomic)) != nil { saveCount += 1 }
    }

    /// Every change calls this: the draft is written 0.5 s after the last one.
    private func changed() {
        guard ready else { return }
        saveTask?.cancel()
        saveTask = Task { [weak self] in
            try? await Task.sleep(for: PlanFlow.saveDelay)
            guard !Task.isCancelled else { return }
            self?.save()
        }
    }

    /// Application Support (the parent of the draft folder).
    static var applicationSupport: URL {
        FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first ?? FileManager.default.temporaryDirectory
    }

    /// The flow as it was left: from `directory/PriceMyPlans/draft.json` (`directory` is Application Support unless a
    /// check gives another), or a fresh flow when there is no draft, or it is cut short or damaged.
    /// A read that was going when the app closed comes back as `stopped`; a step that needs rooms falls back.
    static func restore(directory: URL? = nil, engine: PlansEngine? = nil) -> PlanFlow {
        let folder = (directory ?? applicationSupport).appendingPathComponent(folderName, isDirectory: true)
        return PlanFlow(folder: folder, engine: engine ?? .shared)
    }

    init(folder: URL, engine: PlansEngine) {
        self.folder = folder
        self.engine = engine
        // The folder is made here (and the plan files' own list is read). Plan files can be big: keep them out of backups.
        files = PlanFileStore(directory: folder)
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        var mutable = folder
        try? mutable.setResourceValues(values)
        planFiles = files.files

        if let data = try? Data(contentsOf: folder.appendingPathComponent(Self.draftName)),
           let draft = try? JSONDecoder().decode(Draft.self, from: data) {
            apply(draft)
        }
        ready = true
    }

    private func apply(_ draft: Draft) {
        spec = draft.spec
        contact = draft.contact
        roomSource = draft.roomSource
        readNotes = draft.readNotes
        readModel = draft.readModel
        readInfo = draft.readInfo
        lastRead = draft.lastRead
        readError = draft.readError?.error
        consentAI = draft.consentAI
        sent = draft.sent
        pendingPayment = draft.pendingPayment
        startedAt = draft.startedAt
        // The app closed in the middle of reading: say so, never "nothing found".
        readStatus = draft.readStatus == .reading ? .stopped : draft.readStatus
        activeAreaID = spec.areas.contains { $0.id == draft.activeAreaID } ? draft.activeAreaID : spec.areas.first?.id
        // A step that needs rooms falls back when there are none.
        var restored = draft.step
        if sent == nil, !canReach(restored) {
            restored = !spec.areas.isEmpty || !planFiles.isEmpty ? .check : .plans
        }
        step = restored
        reached = min(max(draft.reached, restored.index), FlowStep.allCases.count - 1)
    }

    // MARK: Engine arguments and the file format

    private struct MakeAreaArgs: Encodable {
        var kind: AreaKind
        var existing: [Area]
    }

    private struct SpecFromReadArgs: Encodable {
        var spec: ProjectSpec
        var read: PlanRead
        var append: Bool
        var totalPages: Int
        var planFileCount: Int
    }

    /// `PlanError` as it is kept in the draft.
    private struct SavedError: Codable {
        var code: String
        var words: String
        var status: Int
        var source: SpecSource?

        init(_ e: PlanError) {
            code = e.code
            words = e.words
            status = e.status
            source = e.source
        }

        var error: PlanError {
            var e = PlanError(code: code, words: words, status: status)
            e.source = source
            return e
        }
    }

    /// What draft.json holds. Every part is read on its own, so one damaged part does not lose the others.
    private struct Draft: Codable {
        var step: FlowStep
        var reached: Int
        var startedAt: Date?
        var roomSource: RoomSource?
        var spec: ProjectSpec
        var activeAreaID: String?
        var contact: ContactDraft
        var readNotes: [String]
        var readModel: String
        var readStatus: ReadStatus
        var readError: SavedError?
        var readInfo: ReadCoverage?
        var lastRead: PlanRead?
        var consentAI: Bool
        var sent: SentInfo?
        var pendingPayment: PendingPayment?

        init(step: FlowStep, reached: Int, startedAt: Date?, roomSource: RoomSource?, spec: ProjectSpec, activeAreaID: String?,
             contact: ContactDraft, readNotes: [String], readModel: String, readStatus: ReadStatus, readError: SavedError?,
             readInfo: ReadCoverage?, lastRead: PlanRead?, consentAI: Bool, sent: SentInfo?, pendingPayment: PendingPayment?) {
            self.step = step
            self.reached = reached
            self.startedAt = startedAt
            self.roomSource = roomSource
            self.spec = spec
            self.activeAreaID = activeAreaID
            self.contact = contact
            self.readNotes = readNotes
            self.readModel = readModel
            self.readStatus = readStatus
            self.readError = readError
            self.readInfo = readInfo
            self.lastRead = lastRead
            self.consentAI = consentAI
            self.sent = sent
            self.pendingPayment = pendingPayment
        }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            func part<T: Decodable>(_ type: T.Type, _ key: CodingKeys) -> T? {
                (try? c.decodeIfPresent(T.self, forKey: key)) ?? nil
            }
            step = part(FlowStep.self, .step) ?? .plans
            reached = part(Int.self, .reached) ?? 0
            startedAt = part(Date.self, .startedAt)
            roomSource = part(RoomSource.self, .roomSource)
            spec = part(ProjectSpec.self, .spec) ?? PlanFlow.freshSpec
            activeAreaID = part(String.self, .activeAreaID)
            contact = part(ContactDraft.self, .contact) ?? .empty
            readNotes = part([String].self, .readNotes) ?? []
            readModel = part(String.self, .readModel) ?? ""
            readStatus = part(ReadStatus.self, .readStatus) ?? .none
            readError = part(SavedError.self, .readError)
            readInfo = part(ReadCoverage.self, .readInfo)
            lastRead = part(PlanRead.self, .lastRead)
            consentAI = part(Bool.self, .consentAI) ?? false
            sent = part(SentInfo.self, .sent)
            pendingPayment = part(PendingPayment.self, .pendingPayment)
        }
    }
}
