import CryptoKit
import Observation
import SwiftUI
import UIKit

// Price my plans, step 4: your design (the website's DesignStep). Every room: its 3D pictures, its materials,
// price and drawings; then the total, what is included, how payment works. One brass button: Send my design.
//
// The 3D pictures and the drawings are made by the shared 3D panel, one at a time, off the main path, and kept in
// memory (DesignStills) so coming back to the step never makes them again.

// MARK: - Pictures kept in memory

/// The angle and front pictures of each room, and the drawings as images, made in the background one at a time and
/// kept by (room, its sizes and materials). A picture that fails is tried once more, then offers "Try again".
@MainActor @Observable
final class DesignStills {
    static let shared = DesignStills()

    /// A room as it is now: its id and a digest of its sizes and picks.
    struct Key: Hashable { var areaID: String; var digest: String }

    enum State { case making, ready(angle: UIImage, front: UIImage), failed }
    enum DrawingState { case making, ready(UIImage), failed }

    private(set) var states: [Key: State] = [:]
    private(set) var drawings: [String: DrawingState] = [:]

    private enum Job {
        case stills(Key, Area, Materials)
        case drawing(String, String)
    }

    @ObservationIgnored private var queue: [Job] = []
    @ObservationIgnored private var worker: Task<Void, Never>?
    @ObservationIgnored private var order: [Key] = []
    @ObservationIgnored private var drawingOrder: [String] = []
    /// While the full-screen room is open, the panel is the person's: no picture work starts.
    var paused = false {
        didSet { if !paused { start() } }
    }

    static func key(_ area: Area, _ materials: Materials) -> Key {
        let encoder = JSONEncoder()
        encoder.outputFormatting = .sortedKeys
        var bytes = (try? encoder.encode(area)) ?? Data()
        bytes.append((try? encoder.encode(materials)) ?? Data())
        let digest = SHA256.hash(data: bytes).prefix(8).map { String(format: "%02x", $0) }.joined()
        return Key(areaID: area.id, digest: digest)
    }

    static func drawingKey(_ svg: String) -> String {
        SHA256.hash(data: Data(svg.utf8)).prefix(10).map { String(format: "%02x", $0) }.joined()
    }

    /// Makes the pictures of a room unless they are made, or being made.
    func request(_ key: Key, _ area: Area, _ materials: Materials) {
        if let s = states[key] {
            guard case .failed = s else { return }
        }
        states[key] = .making
        order.removeAll { $0 == key }
        order.append(key)
        // memory stays bounded: the oldest finished pictures go first
        while order.count > 14, let old = order.first(where: { $0 != key }) {
            order.removeAll { $0 == old }
            states[old] = nil
        }
        queue.append(.stills(key, area, materials))
        start()
    }

    func requestDrawing(_ id: String, svg: String) {
        if let s = drawings[id] {
            guard case .failed = s else { return }
        }
        drawings[id] = .making
        drawingOrder.removeAll { $0 == id }
        drawingOrder.append(id)
        while drawingOrder.count > 40, let old = drawingOrder.first(where: { $0 != id }) {
            drawingOrder.removeAll { $0 == old }
            drawings[old] = nil
        }
        queue.append(.drawing(id, svg))
        start()
    }

    private func start() {
        guard worker == nil, !paused, !queue.isEmpty else { return }
        worker = Task { [weak self] in
            await self?.run()
        }
    }

    private func run() async {
        while !paused, !queue.isEmpty {
            // the room pictures first (they are what the person looks at), then the drawings
            let at = queue.firstIndex { if case .stills = $0 { return true } else { return false } } ?? 0
            let job = queue.remove(at: at)
            switch job {
            case .stills(let key, let area, let materials): await makeStills(key, area, materials)
            case .drawing(let id, let svg): await makeDrawing(id, svg)
            }
        }
        worker = nil
        // a job that came while the last one ended
        if !paused, !queue.isEmpty { start() }
    }

    private func makeStills(_ key: Key, _ area: Area, _ materials: Materials) async {
        for attempt in 0..<2 {
            do {
                let shots = try await PlanPanel.shared.roomStills(area, materials, width: 1280, height: 800)
                if let angle = await Self.decode(shots.angle), let front = await Self.decode(shots.front) {
                    if states[key] != nil { states[key] = .ready(angle: angle, front: front) }
                    return
                }
            } catch {
                // the page may still be coming up (a cold start can take a while): wait, then ask once more
            }
            if attempt == 0 { try? await Task.sleep(for: .milliseconds(1500)) }
        }
        if states[key] != nil { states[key] = .failed }
    }

    private func makeDrawing(_ id: String, _ svg: String) async {
        for attempt in 0..<2 {
            do {
                let data = try await PlanPanel.shared.png(svg: svg, width: 1600)
                if let image = await Self.decode(data) {
                    if drawings[id] != nil { drawings[id] = .ready(image) }
                    return
                }
            } catch {
                // as above
            }
            if attempt == 0 { try? await Task.sleep(for: .milliseconds(1500)) }
        }
        if drawings[id] != nil { drawings[id] = .failed }
    }

    /// The picture ready to draw, decoded off the main thread.
    private static func decode(_ data: Data) async -> UIImage? {
        await Task.detached(priority: .userInitiated) { () -> UIImage? in
            guard let image = UIImage(data: data) else { return nil }
            return image.preparingForDisplay() ?? image
        }.value
    }
}

// MARK: - What each room shows

private struct DesignRoom: Identifiable {
    struct Row: Identifiable {
        enum Visual { case swatch(FinishInfo), door(Materials.Door), handle(Materials.Hardware, String), none }
        var id: String
        var label: String
        var value: String
        var sub: String?
        var visual: Visual
    }
    struct Sheet: Identifiable {
        var id: String
        var title: String
        var svg: String
        var aspect: Double
    }

    var area: Area
    var materials: Materials
    var key: DesignStills.Key
    var rows: [Row]
    var drawings: [Sheet]
    var good: [String]
    var fixes: [String]
    var id: String { area.id }
}

private struct DesignWords: Decodable {
    var included: [String]
    var notIncluded: [String]
    var doors: [String: String]
    var hardware: [String: String]
}

private struct DesignChecks: Decodable { var good: [String]; var fixes: [String] }

private struct DesignPayment: Decodable, Identifiable {
    var label: String
    var pct: Double
    var amount: Double
    var when: String
    var id: String { label }
}

private struct DesignTotals {
    var included: [String]
    var notIncluded: [String]
    var payments: [DesignPayment]
}

private struct TurnTarget: Identifiable { var id: String { area.id }; var area: Area; var materials: Materials }
private struct ViewerTarget: Identifiable { var id: String; var title: String; var image: UIImage; var svg: String }

// MARK: - The step

struct DesignStepView: View {
    let session: PlansSession
    @Environment(\.horizontalSizeClass) private var hSize
    @State private var rooms: [DesignRoom] = []
    @State private var totals: DesignTotals?
    @State private var turning: TurnTarget?
    @State private var viewing: ViewerTarget?
    private let stills = DesignStills.shared

    private var flow: PlanFlow { session.flow }

    private struct TotalsKey: Equatable { var priced: Bool; var mid: Double?; var role: PlanRole; var install: Bool }

    private var installed: Bool {
        if case .range(let p) = session.priceState { return p.install?.included ?? (flow.spec.install != false) }
        return flow.spec.install != false
    }

    private var totalsKey: TotalsKey {
        if case .range(let p) = session.priceState {
            return TotalsKey(priced: true, mid: p.handPriced == nil ? p.total.mid : nil, role: flow.contact.role, install: installed)
        }
        return TotalsKey(priced: false, mid: nil, role: flow.contact.role, install: installed)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: Space.xl) {
            SectionHeader(eyebrow: "Step 4", title: "Your design",
                          subtitle: "Here is everything we will price. Look it over, then send it to us for your final price.")
            if rooms.isEmpty {
                ProgressView().tint(Brand.ivory).frame(maxWidth: .infinity, minHeight: 160)
            }
            ForEach(rooms) { room in
                RoomCard(room: room, price: roomPrice(room.area.id), hand: handPriced,
                         onTurn: { turning = TurnTarget(area: room.area, materials: room.materials) },
                         onOpen: { viewing = $0 })
            }
            if !rooms.isEmpty { TotalsCard(session: session, totals: totals) }
            VStack(spacing: Space.m) {
                Button { flow.goTo(.send) } label: { ActionLabel(title: "Send my design", systemImage: "arrow.right") }
                    .primaryActionStyle()
                Button { flow.goTo(.materials) } label: { ActionLabel(title: "Back to materials", systemImage: "chevron.left") }
                    .secondaryActionStyle()
            }
        }
        .task(id: flow.spec) { await build() }
        .task(id: totalsKey) { buildTotals() }
        .task {
            // the supplier photos the pictures want, fetched quietly in the background
            PlanPanel.shared.warmPhotos(flow.spec)
            #if DEBUG
            if ProcessInfo.processInfo.arguments.contains("-killPanel") {
                try? await Task.sleep(for: .seconds(2.5))
                PlanPanel.shared.debugKillPage()
            }
            #endif
        }
        .fullScreenCover(item: $turning) { t in TurnAroundView(area: t.area, materials: t.materials) }
        .fullScreenCover(item: $viewing) { v in DrawingViewer(title: v.title, image: v.image, svg: v.svg) }
    }

    private var handPriced: Bool {
        if case .range(let p) = session.priceState { return p.handPriced != nil }
        return false
    }

    private func roomPrice(_ id: String) -> String? {
        guard case .range(let p) = session.priceState, p.handPriced == nil, let a = p.areas.first(where: { $0.areaId == id }) else { return nil }
        return "\(PriceBar.money(a.low)) to \(PriceBar.money(a.high))"
    }

    // MARK: Building the rooms (engine calls, one room at a time)

    private func build() async {
        await Task.yield()
        let engine = flow.engine
        let words: DesignWords? = try? engine.call("words", ["install": flow.spec.install != false])
        let hardware = MaterialsCatalog.load(engine)?.hardware ?? []
        let width = hSize == .regular ? 480 : 360
        var out: [DesignRoom] = []
        for area in flow.spec.areas {
            if Task.isCancelled { return }
            struct MatArgs: Encodable { var spec: ProjectSpec; var area: Area }
            let materials: Materials = (try? engine.call("materials", MatArgs(spec: flow.spec, area: area))) ?? flow.spec.materials
            out.append(DesignRoom(area: area, materials: materials, key: DesignStills.key(area, materials),
                                  rows: rows(area, materials, words, hardware), drawings: sheets(area, materials, width),
                                  good: [], fixes: []))
            await Task.yield()
        }
        for i in out.indices where out[i].area.kind == .kitchen {
            let checks = kitchenChecks(out[i].area)
            out[i].good = checks.good
            out[i].fixes = checks.fixes
        }
        rooms = out
        for room in out {
            stills.request(room.key, room.area, room.materials)
        }
        for room in out {
            for sheet in room.drawings { stills.requestDrawing(sheet.id, svg: sheet.svg) }
        }
        #if DEBUG
        await debugOpen(out)
        #endif
    }

    private func rows(_ area: Area, _ m: Materials, _ words: DesignWords?, _ hardware: [HardwareInfo]) -> [DesignRoom.Row] {
        let engine = flow.engine
        func finish(_ id: String) -> FinishInfo? { try? engine.call("finish", ["id": id]) }
        var rows: [DesignRoom.Row] = [
            .init(id: "door", label: "Doors", value: words?.doors[m.door.rawValue] ?? m.door.rawValue.capitalized, sub: nil, visual: .door(m.door)),
        ]
        if let f = finish(m.finish) {
            rows.append(.init(id: "finish", label: "Finish", value: f.name, sub: f.brand == "Paint" ? "Painted" : "\(f.brand) · \(f.tierWords)", visual: .swatch(f)))
        } else {
            rows.append(.init(id: "finish", label: "Finish", value: "Finish", sub: nil, visual: .none))
        }
        if area.kind.hasCounter {
            if m.counter != "none", m.counter != "own", let c = finish(m.counter) {
                rows.append(.init(id: "counter", label: "Countertop", value: c.name, sub: "Raphael Stone", visual: .swatch(c)))
            } else {
                rows.append(.init(id: "counter", label: "Countertop", value: m.counter == "own" ? "Your own countertop" : "No countertop", sub: nil, visual: .none))
            }
        }
        if area.kind != .paneling {
            let hex = hardware.first { $0.id == m.hardware }?.hex ?? "#B58A4C"
            rows.append(.init(id: "handles", label: "Handles", value: words?.hardware[m.hardware.rawValue] ?? m.hardware.rawValue.capitalized, sub: nil, visual: .handle(m.hardware, hex)))
        }
        return rows
    }

    private func sheets(_ area: Area, _ m: Materials, _ width: Int) -> [DesignRoom.Sheet] {
        struct Args: Encodable { var area: Area; var materials: Materials; var width: Int }
        let made: [Drawing] = (try? flow.engine.call("drawings", Args(area: area, materials: m, width: width))) ?? []
        return made.enumerated().map { i, d in
            DesignRoom.Sheet(id: "\(area.id)-\(i)-\(DesignStills.drawingKey(d.svg))", title: d.title, svg: d.svg, aspect: d.height > 0 && d.width > 0 ? d.width / d.height : 1.6)
        }
    }

    private func kitchenChecks(_ area: Area) -> DesignChecks {
        struct Args: Encodable { var area: Area }
        struct CheckArgs: Encodable { var checks: [NkbaCheck] }
        guard let layout: AreaLayout = try? flow.engine.call("layout", Args(area: area)), !layout.checks.isEmpty,
              let out: DesignChecks = try? flow.engine.call("checks", CheckArgs(checks: layout.checks)) else { return DesignChecks(good: [], fixes: []) }
        // the same sentence twice (two checks with one wording) is shown once
        var seen = Set<String>()
        return DesignChecks(good: out.good.filter { seen.insert($0).inserted }, fixes: out.fixes.filter { seen.insert($0).inserted })
    }

    // MARK: Totals

    private func buildTotals() {
        struct SArgs: Encodable { var role: PlanRole; var total: Double; var install: Bool }
        let words: DesignWords? = try? flow.engine.call("words", ["install": installed])
        var payments: [DesignPayment] = []
        if case .range(let p) = session.priceState {
            payments = (try? flow.engine.call("schedule", SArgs(role: flow.contact.role, total: p.total.mid, install: installed))) ?? []
        }
        totals = DesignTotals(included: words?.included ?? [], notIncluded: words?.notIncluded ?? [], payments: payments)
    }

    #if DEBUG
    /// Debug builds only: -designTurn opens the full-screen room, -designZoom the first drawing, once ready.
    private func debugOpen(_ rooms: [DesignRoom]) async {
        let args = ProcessInfo.processInfo.arguments
        if args.contains("-designTurn"), let r = rooms.first {
            try? await Task.sleep(for: .seconds(1))
            turning = TurnTarget(area: r.area, materials: r.materials)
        }
        if args.contains("-designZoom"), let sheet = rooms.first?.drawings.first {
            for _ in 0..<120 {
                if case .ready(let image) = stills.drawings[sheet.id] {
                    viewing = ViewerTarget(id: sheet.id, title: sheet.title, image: image, svg: sheet.svg)
                    return
                }
                try? await Task.sleep(for: .milliseconds(500))
            }
        }
    }
    #endif
}

// MARK: - One room

private struct RoomCard: View {
    let room: DesignRoom
    let price: String?
    let hand: Bool
    let onTurn: () -> Void
    let onOpen: (ViewerTarget) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: Space.l) {
            VStack(alignment: .leading, spacing: 2) {
                Text(room.area.name).font(.display(26, relativeTo: .title2)).foregroundStyle(Brand.ivory)
                    .fixedSize(horizontal: false, vertical: true)
                if !hand {
                    Text(price ?? "Pricing").font(.subheadline).foregroundStyle(price == nil ? Brand.stone : Brand.ivory.opacity(0.85))
                }
            }
            .accessibilityElement(children: .combine)
            .accessibilityAddTraits(.isHeader)

            StillsBlock(room: room, onTurn: onTurn)
            MaterialRows(rows: room.rows)
            DrawingsBlock(room: room, onOpen: onOpen)
            if !room.good.isEmpty || !room.fixes.isEmpty { KitchenNotes(good: room.good, fixes: room.fixes) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .card()
    }
}

private struct StillsBlock: View {
    let room: DesignRoom
    let onTurn: () -> Void
    @State private var view = "angle"
    private let stills = DesignStills.shared

    var body: some View {
        VStack(alignment: .leading, spacing: Space.s) {
            ZStack {
                Color(PlanPanel.studio)
                picture
            }
            .aspectRatio(16.0 / 10.0, contentMode: .fit)
            .frame(maxWidth: .infinity)
            .clipShape(RoundedRectangle(cornerRadius: Radius.photo, style: .continuous))
            .overlay(alignment: .topLeading) {
                Text("Exact materials, 3D").font(.caption.weight(.semibold)).foregroundStyle(Brand.ivory)
                    .padding(.horizontal, Space.m).padding(.vertical, 6)
                    .background(Brand.ink.opacity(0.8), in: Capsule()).padding(Space.s)
            }
            .animation(Motion.snappy, value: view)

            ViewThatFits(in: .horizontal) {
                controls(Space.s)
                VStack(alignment: .leading, spacing: Space.xs) { controls(Space.s) }
            }
        }
    }

    @ViewBuilder private var picture: some View {
        switch stills.states[room.key] {
        case .ready(let angle, let front)?:
            Image(uiImage: view == "angle" ? angle : front).resizable().scaledToFill()
                .accessibilityLabel("3D view of the \(room.area.name.lowercased()) in the materials you picked, \(view == "angle" ? "from an angle" : "from the front")")
                .transition(.opacity)
        case .failed?:
            VStack(spacing: Space.xs) {
                Text("The 3D picture did not open").font(.footnote.weight(.semibold)).foregroundStyle(Brand.ink)
                Text("We make one for you.").font(.footnote).foregroundStyle(Brand.ink.opacity(0.75))
                Button { stills.request(room.key, room.area, room.materials) } label: {
                    Text("Try again").font(.subheadline.weight(.semibold)).foregroundStyle(Brand.ivory)
                        .padding(.horizontal, Space.xl).frame(minHeight: 44)
                        .background(Brand.ink, in: Capsule())
                }
                .buttonStyle(.plain)
            }
            .multilineTextAlignment(.center).padding(Space.m)
        default:
            VStack(spacing: Space.xs) {
                ProgressView().tint(Brand.ink)
                Text("Making your 3D pictures").font(.footnote).foregroundStyle(Brand.ink.opacity(0.8))
            }
            .padding(Space.m)
        }
    }

    @ViewBuilder private func controls(_ gap: CGFloat) -> some View {
        HStack(spacing: gap) {
            ForEach([("angle", "Angle"), ("front", "Front")], id: \.0) { id, label in
                let on = view == id
                Button { view = id } label: {
                    Text(label).font(.subheadline.weight(.semibold))
                        .foregroundStyle(on ? Brand.ink : Brand.ivory.opacity(0.85))
                        .padding(.horizontal, Space.l).frame(minHeight: 44)
                        .background(on ? Brand.ivory : Color.clear, in: Capsule())
                        .overlay(Capsule().strokeBorder(on ? Brand.ivory : Brand.line))
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(on ? .isSelected : [])
            }
            Spacer(minLength: 0)
            Button(action: onTurn) {
                Label("Turn it around", systemImage: "rotate.3d").font(.subheadline.weight(.medium))
                    .foregroundStyle(Brand.ivory).labelStyle(BrassIconLabel())
                    .frame(minHeight: 44).contentShape(Rectangle())
            }
            .buttonStyle(.plain)
        }
    }
}

private struct BrassIconLabel: LabelStyle {
    func makeBody(configuration: Configuration) -> some View {
        HStack(spacing: 6) {
            configuration.icon.foregroundStyle(Brand.brass)
            configuration.title
        }
    }
}

private struct MaterialRows: View {
    let rows: [DesignRoom.Row]

    var body: some View {
        VStack(spacing: 0) {
            ForEach(Array(rows.enumerated()), id: \.element.id) { i, r in
                HStack(spacing: Space.m) {
                    tile(r.visual)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(r.label).font(.caption2.weight(.semibold)).tracking(1.2).textCase(.uppercase).foregroundStyle(Brand.stone)
                        Text(r.value).font(.body).foregroundStyle(Brand.ivory).fixedSize(horizontal: false, vertical: true)
                        if let sub = r.sub { Text(sub).font(.footnote).foregroundStyle(Brand.stone).fixedSize(horizontal: false, vertical: true) }
                    }
                    Spacer(minLength: 0)
                }
                .padding(.horizontal, Space.m).padding(.vertical, Space.m)
                .accessibilityElement(children: .combine)
                if i < rows.count - 1 { Rectangle().fill(Brand.line).frame(height: 1) }
            }
        }
        .overlay(RoundedRectangle(cornerRadius: Radius.chip, style: .continuous).strokeBorder(Brand.line))
    }

    @ViewBuilder private func tile(_ v: DesignRoom.Row.Visual) -> some View {
        Group {
            switch v {
            case .swatch(let f):
                FinishSwatchImage(info: f).clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
            case .door(let d):
                DoorDrawing(style: d).scaleEffect(0.52).frame(width: 52, height: 52).background(Color.white.opacity(0.04), in: RoundedRectangle(cornerRadius: 8, style: .continuous))
            case .handle(let h, let hex):
                HandleDrawing(id: h, hex: hex).scaleEffect(0.66).frame(width: 52, height: 52).background(Color.white.opacity(0.04), in: RoundedRectangle(cornerRadius: 8, style: .continuous))
            case .none:
                RoundedRectangle(cornerRadius: 8, style: .continuous).fill(Color.white.opacity(0.04))
            }
        }
        .frame(width: 52, height: 52)
        .clipped()
    }
}

private struct DrawingsBlock: View {
    let room: DesignRoom
    let onOpen: (ViewerTarget) -> Void
    private let stills = DesignStills.shared

    var body: some View {
        if !room.drawings.isEmpty {
            VStack(alignment: .leading, spacing: Space.s) {
                Text("Drawings").font(.caption.weight(.semibold)).tracking(1.2).textCase(.uppercase).foregroundStyle(Brand.stone)
                Text("Tap a drawing to see it bigger.").font(.footnote).foregroundStyle(Brand.stone)
                ForEach(room.drawings) { sheet in tile(sheet) }
            }
        }
    }

    @ViewBuilder private func tile(_ sheet: DesignRoom.Sheet) -> some View {
        let state = stills.drawings[sheet.id]
        let title = "\(room.area.name), \(sheet.title.prefix(1).lowercased())\(sheet.title.dropFirst())"
        VStack(alignment: .leading, spacing: Space.s) {
            ZStack {
                Color(red: 20 / 255, green: 19 / 255, blue: 17 / 255)
                switch state {
                case .ready(let image)?:
                    Image(uiImage: image).resizable().scaledToFit().accessibilityLabel("\(sheet.title) drawing with sizes")
                case .failed?:
                    Button { stills.requestDrawing(sheet.id, svg: sheet.svg) } label: {
                        VStack(spacing: Space.xs) {
                            Text("This drawing did not open").font(.footnote).foregroundStyle(Brand.stone)
                            Text("Try again").font(.subheadline.weight(.semibold)).foregroundStyle(Brand.ivory)
                                .padding(.horizontal, Space.xl).frame(minHeight: 44).overlay(Capsule().strokeBorder(Brand.line))
                        }
                    }
                    .buttonStyle(.plain)
                default:
                    ProgressView().tint(Brand.stone)
                }
            }
            .aspectRatio(sheet.aspect, contentMode: .fit)
            .frame(maxWidth: .infinity)
            .clipShape(RoundedRectangle(cornerRadius: Radius.chip, style: .continuous))

            HStack {
                Text(sheet.title).font(.subheadline).foregroundStyle(Brand.ivory.opacity(0.85))
                Spacer(minLength: Space.s)
                if case .ready(let image)? = state {
                    Button { onOpen(ViewerTarget(id: sheet.id, title: title, image: image, svg: sheet.svg)) } label: {
                        Label("See it bigger", systemImage: "arrow.up.left.and.arrow.down.right")
                            .font(.subheadline.weight(.medium)).foregroundStyle(Brand.ivory)
                            .labelStyle(BrassIconLabel()).frame(minHeight: 44).contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("\(sheet.title): see it bigger")
                }
            }
        }
        .padding(Space.m)
        .background(Color.white.opacity(0.03), in: RoundedRectangle(cornerRadius: Radius.chip + 4, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: Radius.chip + 4, style: .continuous).strokeBorder(Brand.line))
        .contentShape(Rectangle())
        .onTapGesture {
            if case .ready(let image)? = state { onOpen(ViewerTarget(id: sheet.id, title: title, image: image, svg: sheet.svg)) }
        }
    }
}

private struct KitchenNotes: View {
    let good: [String]
    let fixes: [String]

    var body: some View {
        VStack(alignment: .leading, spacing: Space.m) {
            Text("Kitchen planning").font(.headline).foregroundStyle(Brand.ivory)
            ForEach(good, id: \.self) { line("checkmark", $0) }
            if !fixes.isEmpty {
                if !good.isEmpty { Rectangle().fill(Brand.line).frame(height: 1) }
                ForEach(fixes, id: \.self) { line("lightbulb", $0) }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(Space.l)
        .overlay(RoundedRectangle(cornerRadius: Radius.chip + 4, style: .continuous).strokeBorder(Brand.line))
    }

    private func line(_ icon: String, _ text: String) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: Space.m) {
            Image(systemName: icon).font(.footnote.weight(.semibold)).foregroundStyle(Brand.brass).frame(width: 18)
            Text(text).font(.subheadline).foregroundStyle(Brand.ivory.opacity(0.88)).fixedSize(horizontal: false, vertical: true)
        }
    }
}

// MARK: - The totals

private struct TotalsCard: View {
    let session: PlansSession
    let totals: DesignTotals?
    @Environment(\.horizontalSizeClass) private var hSize

    var body: some View {
        VStack(alignment: .leading, spacing: Space.xl) {
            headline
            if let totals {
                if hSize == .regular {
                    HStack(alignment: .top, spacing: Space.xl) { included(totals); notIncluded(totals) }
                } else {
                    VStack(alignment: .leading, spacing: Space.xl) { included(totals); notIncluded(totals) }
                }
                if !totals.payments.isEmpty { payments(totals) }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(Space.l)
        .background(Brand.surface, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: Radius.card, style: .continuous).strokeBorder(Brand.brass.opacity(0.4), lineWidth: 1))
    }

    private var hand: Bool {
        if case .range(let p) = session.priceState { return p.handPriced != nil }
        return false
    }

    @ViewBuilder private var headline: some View {
        VStack(alignment: .leading, spacing: Space.s) {
            Text(hand ? "Your price" : "Your estimate").eyebrow()
            switch session.priceState {
            case .range(let p):
                if let h = p.handPriced {
                    Text("We price this project by hand").font(.display(28, relativeTo: .title2)).foregroundStyle(Brand.ivory).fixedSize(horizontal: false, vertical: true)
                    Text("\(h.reason) We check every size by hand and send your price within 1 business day.")
                        .font(.subheadline).foregroundStyle(Brand.ivory.opacity(0.75)).fixedSize(horizontal: false, vertical: true)
                } else {
                    Text("All rooms").font(.footnote).foregroundStyle(Brand.stone)
                    Text(PriceBar.range(p.total)).font(.display(34, relativeTo: .title)).foregroundStyle(Brand.ivory).minimumScaleFactor(0.7).lineLimit(1)
                    Text("This is a range from our real prices. We check every size by hand and send your final price within 1 business day.")
                        .font(.subheadline).foregroundStyle(Brand.ivory.opacity(0.75)).fixedSize(horizontal: false, vertical: true)
                }
            case .working, .none:
                Text("Working out your price").font(.body).foregroundStyle(Brand.ivory.opacity(0.7))
            case .confirmByEmail:
                Text("We'll confirm the price by email").font(.display(24, relativeTo: .title3)).foregroundStyle(Brand.ivory).fixedSize(horizontal: false, vertical: true)
                Text("We check every size by hand and send your final price within 1 business day.")
                    .font(.subheadline).foregroundStyle(Brand.ivory.opacity(0.75)).fixedSize(horizontal: false, vertical: true)
            case .needsInternet:
                Button { session.retryPrice() } label: {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("The price needs an internet connection").font(.body.weight(.medium)).foregroundStyle(Brand.ivory).fixedSize(horizontal: false, vertical: true)
                        Text("Tap to try again").font(.footnote).foregroundStyle(Brand.stone)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading).frame(minHeight: 44).contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
        }
    }

    private func included(_ t: DesignTotals) -> some View {
        list("Included", t.included, icon: "checkmark", tint: Brand.brass, text: Brand.ivory.opacity(0.88))
    }

    private func notIncluded(_ t: DesignTotals) -> some View {
        list("Not included", t.notIncluded, icon: "minus", tint: Brand.stone, text: Brand.ivory.opacity(0.7))
    }

    private func list(_ title: String, _ items: [String], icon: String, tint: Color, text: Color) -> some View {
        VStack(alignment: .leading, spacing: Space.m) {
            Text(title).font(.headline).foregroundStyle(Brand.ivory)
            ForEach(items, id: \.self) { item in
                HStack(alignment: .firstTextBaseline, spacing: Space.m) {
                    Image(systemName: icon).font(.footnote.weight(.semibold)).foregroundStyle(tint).frame(width: 18)
                    Text(item).font(.subheadline).foregroundStyle(text).fixedSize(horizontal: false, vertical: true)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func payments(_ t: DesignTotals) -> some View {
        VStack(alignment: .leading, spacing: Space.m) {
            Text("How you pay").font(.headline).foregroundStyle(Brand.ivory)
            VStack(spacing: 0) {
                ForEach(Array(t.payments.enumerated()), id: \.element.id) { i, p in
                    HStack(alignment: .firstTextBaseline, spacing: Space.m) {
                        Text("\(Int(p.pct.rounded()))%").font(.display(22, relativeTo: .title3)).foregroundStyle(Brand.brass)
                            .frame(minWidth: 48, alignment: .leading).lineLimit(1).minimumScaleFactor(0.8)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(p.label).font(.body).foregroundStyle(Brand.ivory).fixedSize(horizontal: false, vertical: true)
                            Text(p.when).font(.footnote).foregroundStyle(Brand.stone).fixedSize(horizontal: false, vertical: true)
                        }
                        Spacer(minLength: Space.s)
                        if !hand {
                            Text("about \(PriceBar.money((p.amount / 100).rounded() * 100))").font(.subheadline).foregroundStyle(Brand.ivory.opacity(0.8))
                                .multilineTextAlignment(.trailing).fixedSize(horizontal: false, vertical: true)
                        }
                    }
                    .padding(.horizontal, Space.m).padding(.vertical, Space.m)
                    .accessibilityElement(children: .combine)
                    if i < t.payments.count - 1 { Rectangle().fill(Brand.line).frame(height: 1) }
                }
            }
            .overlay(RoundedRectangle(cornerRadius: Radius.chip, style: .continuous).strokeBorder(Brand.line))
        }
    }
}

// MARK: - Turn it around

/// The room full screen, with Done and the Angle, Front and Top buttons (no gesture is needed).
private struct TurnAroundView: View {
    let area: Area
    let materials: Materials
    @Environment(\.dismiss) private var dismiss
    @State private var state = PanelStatusLine.loading
    @State private var current = "angle"
    private let panel = PlanPanel.shared

    enum PanelStatusLine { case loading, ready, failed }

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                Text(area.name).font(.display(22, relativeTo: .title3)).foregroundStyle(Brand.ivory).lineLimit(2)
                Spacer(minLength: Space.m)
                Button { dismiss() } label: { Text("Done").font(.body.weight(.semibold)).padding(.horizontal, Space.s).frame(minHeight: 44) }
                    .secondaryActionStyle()
            }
            .padding(.horizontal, Space.gutter).padding(.vertical, Space.s)

            ZStack {
                PlanPanelView(panel: panel)
                if state != .ready {
                    ZStack {
                        Color(PlanPanel.studio)
                        VStack(spacing: Space.xs) {
                            if state == .failed {
                                Text("The 3D view did not open").font(.footnote.weight(.semibold)).foregroundStyle(Brand.ink)
                                Button { Task { await show() } } label: {
                                    Text("Try again").font(.subheadline.weight(.semibold)).foregroundStyle(Brand.ivory)
                                        .padding(.horizontal, Space.xl).frame(minHeight: 44).background(Brand.ink, in: Capsule())
                                }
                                .buttonStyle(.plain)
                            } else {
                                ProgressView().tint(Brand.ink)
                                Text("Getting your 3D view ready").font(.footnote).foregroundStyle(Brand.ink.opacity(0.8))
                            }
                        }
                    }
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)

            HStack(spacing: Space.s) {
                ForEach([("angle", "Angle"), ("front", "Front"), ("top", "Top")], id: \.0) { id, label in
                    let on = current == id
                    Button { current = id; panel.setView(id) } label: {
                        Text(label).font(.subheadline.weight(.semibold))
                            .foregroundStyle(on ? Brand.ink : Brand.ivory.opacity(0.85))
                            .frame(maxWidth: .infinity).frame(minHeight: 44)
                            .background(on ? Brand.ivory : Color.clear, in: Capsule())
                            .overlay(Capsule().strokeBorder(on ? Brand.ivory : Brand.line))
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("\(label) view")
                    .accessibilityAddTraits(on ? .isSelected : [])
                }
            }
            .padding(.horizontal, Space.gutter).padding(.vertical, Space.m)
        }
        .background(Brand.ink.ignoresSafeArea())
        .preferredColorScheme(.dark)
        .task {
            DesignStills.shared.paused = true
            await show()
        }
        .onDisappear { DesignStills.shared.paused = false }
    }

    /// The room on the panel: once more after a pause if the page was not ready in time.
    private func show() async {
        state = .loading
        for attempt in 0..<2 {
            do {
                try await panel.show(area, materials)
                panel.setView(current)
                state = .ready
                return
            } catch {
                if Task.isCancelled { return }
                if attempt == 0 { try? await Task.sleep(for: .milliseconds(1500)) }
            }
        }
        state = .failed
    }
}

// MARK: - A drawing, bigger

/// A drawing full screen: pinch to zoom, or the Zoom in and Zoom out buttons; Close at the top.
private struct DrawingViewer: View {
    let title: String
    let svg: String
    @State private var image: UIImage
    @Environment(\.dismiss) private var dismiss
    @State private var zoom: CGFloat = 1
    @GestureState private var pinch: CGFloat = 1

    private let steps: [CGFloat] = [1, 1.5, 2, 3, 4]

    init(title: String, image: UIImage, svg: String) {
        self.title = title
        self.svg = svg
        _image = State(initialValue: image)
    }

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                Text(title).font(.display(20, relativeTo: .title3)).foregroundStyle(Brand.ivory).lineLimit(2).fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: Space.m)
                Button { dismiss() } label: { Text("Close").font(.body.weight(.semibold)).padding(.horizontal, Space.s).frame(minHeight: 44) }
                    .secondaryActionStyle()
            }
            .padding(.horizontal, Space.gutter).padding(.vertical, Space.s)

            GeometryReader { geo in
                let scale = min(4, max(1, zoom * pinch))
                ScrollView([.horizontal, .vertical]) {
                    Image(uiImage: image).resizable().scaledToFit()
                        .frame(width: geo.size.width * scale)
                        .frame(minWidth: geo.size.width, minHeight: geo.size.height)
                        .accessibilityLabel("\(title), drawing with sizes")
                }
                .scrollBounceBehavior(.basedOnSize)
                .gesture(MagnifyGesture().updating($pinch) { value, state, _ in state = value.magnification }
                    .onEnded { value in zoom = min(4, max(1, zoom * value.magnification)) })
            }

            HStack(spacing: Space.s) {
                zoomButton("minus", "Zoom out") { step(-1) }.disabled(zoom <= 1)
                Text("\(Int((zoom * 100).rounded()))%").font(.subheadline.monospacedDigit()).foregroundStyle(Brand.stone).frame(minWidth: 64)
                zoomButton("plus", "Zoom in") { step(1) }.disabled(zoom >= 4)
                Spacer(minLength: 0)
                Button { withAnimation(Motion.snappy) { zoom = 1 } } label: {
                    Text("Fit").font(.subheadline.weight(.semibold)).foregroundStyle(Brand.ivory).padding(.horizontal, Space.l).frame(minHeight: 44)
                        .overlay(Capsule().strokeBorder(Brand.line))
                }
                .buttonStyle(.plain)
                .disabled(zoom <= 1)
            }
            .padding(.horizontal, Space.gutter).padding(.vertical, Space.m)
        }
        .background(Brand.ink.ignoresSafeArea())
        .preferredColorScheme(.dark)
        .task {
            // sharper for zooming past 2x: the same drawing made again at 2400 px (the 1600 one shows meanwhile)
            if let data = try? await PlanPanel.shared.png(svg: svg, width: 2400), let big = UIImage(data: data) { image = big }
        }
    }

    private func zoomButton(_ icon: String, _ label: String, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: icon).font(.body.weight(.semibold)).foregroundStyle(Brand.ivory)
                .frame(width: 44, height: 44).overlay(Circle().strokeBorder(Brand.line))
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
    }

    private func step(_ d: Int) {
        let next: CGFloat = d > 0 ? (steps.first { $0 > zoom + 0.01 } ?? 4) : (steps.last { $0 < zoom - 0.01 } ?? 1)
        withAnimation(Motion.snappy) { zoom = next }
    }
}
