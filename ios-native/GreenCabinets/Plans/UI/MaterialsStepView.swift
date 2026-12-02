import SwiftUI

/// Step 3: choose materials, see them in 3D, watch the price (the website's MaterialsStep).
/// The 3D room stays on screen while the pickers scroll. On a wide screen (iPad) the room is on the left and the
/// pickers on the right; on an iPhone, or a Duo closed, they are stacked.
struct MaterialsStepView: View {
    let session: PlansSession
    @Environment(\.horizontalSizeClass) private var hSize
    @Environment(\.verticalSizeClass) private var vSize
    @State private var catalog: MaterialsCatalog?
    @State private var shown: Materials?
    @State private var panelState = PanelState.loading
    @State private var everyNote: EveryNote?
    private let panel = PlanPanel.shared

    enum PanelState { case loading, ready, failed }

    /// "Changed for every room": what changed out of sight, and how to take it back.
    struct EveryNote: Equatable {
        var roomID: String
        var text: String
        var before: PartialMaterials
        var patch: PartialMaterials
    }

    private struct ShowKey: Equatable { var area: Area; var materials: Materials }

    private var flow: PlanFlow { session.flow }
    private var areas: [Area] { flow.spec.areas }
    private var active: Area? { areas.first { $0.id == flow.activeAreaID } ?? areas.first }
    private var own: Bool { active?.materials != nil }
    private var sideBySide: Bool { hSize == .regular || vSize == .compact }

    /// What the pickers edit: this room's own set, or the shared one.
    private var editing: Materials {
        guard own, let m = active?.materials else { return flow.spec.materials }
        var all = flow.spec.materials
        if let v = m.door { all.door = v }
        if let v = m.finish { all.finish = v }
        if let v = m.counter { all.counter = v }
        if let v = m.hardware { all.hardware = v }
        return all
    }

    var body: some View {
        Group {
            if let active, let catalog {
                if sideBySide {
                    HStack(alignment: .top, spacing: Space.xl) {
                        VStack(spacing: Space.s) { roomTabs(active); panelBox; viewButtons }
                            .frame(maxWidth: .infinity)
                            .padding(.leading, Space.gutter)
                        ScrollView { pickers(active, catalog).padding(.trailing, Space.gutter).padding(.vertical, Space.l) }
                            .frame(maxWidth: .infinity)
                    }
                    .padding(.top, Space.s)
                } else {
                    VStack(spacing: 0) {
                        VStack(spacing: Space.s) { roomTabs(active); panelBox; viewButtons }
                            .padding(.horizontal, Space.gutter)
                            .padding(.bottom, Space.s)
                        Rectangle().fill(Brand.line).frame(height: 1)
                        ScrollView {
                            pickers(active, catalog).page().padding(.vertical, Space.l)
                        }
                        .debugScroll()
                    }
                }
            } else {
                ProgressView().tint(Brand.ivory).frame(maxWidth: .infinity, minHeight: 200)
            }
        }
        .task {
            if catalog == nil { catalog = MaterialsCatalog.load(flow.engine) }
            if flow.activeAreaID == nil || !areas.contains(where: { $0.id == flow.activeAreaID }) { flow.activeAreaID = areas.first?.id }
            resolveShown()
        }
        .task(id: flow.spec) {
            resolveShown()
            // the photos the high-quality pictures will want, fetched quietly after picks settle
            try? await Task.sleep(for: .milliseconds(500))
            guard !Task.isCancelled else { return }
            panel.warmPhotos(flow.spec)
        }
        .task(id: showKey) { await showPanel() }
    }

    private var showKey: ShowKey? {
        guard let active, let shown else { return nil }
        return ShowKey(area: active, materials: shown)
    }

    private func resolveShown() {
        guard let active else { return }
        struct Args: Encodable { var spec: ProjectSpec; var area: Area }
        shown = (try? flow.engine.call("materials", Args(spec: flow.spec, area: active))) ?? flow.spec.materials
    }

    /// Re-shows the room for every pick: after a short wait so quick taps run once, and once more if the page
    /// was not ready in time (a cold page load can take longer than 15 seconds).
    private func showPanel() async {
        guard let key = showKey else { return }
        try? await Task.sleep(for: .milliseconds(120))
        guard !Task.isCancelled else { return }
        for attempt in 0..<2 {
            do {
                try await panel.show(key.area, key.materials)
                panelState = .ready
                return
            } catch {
                if Task.isCancelled { return }
                if attempt == 1 { panelState = .failed } else if panelState != .ready { panelState = .loading }
            }
        }
    }

    // MARK: 3D

    private func roomTabs(_ active: Area) -> some View {
        Group {
            if areas.count > 1 {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: Space.s) {
                        ForEach(areas) { a in
                            let on = a.id == active.id
                            Button { flow.activeAreaID = a.id; everyNote = nil } label: {
                                HStack(spacing: 6) {
                                    Text(a.name).font(.subheadline.weight(.semibold))
                                    if a.materials != nil { Circle().fill(Brand.brass).frame(width: 6, height: 6) }
                                }
                                .foregroundStyle(on ? Brand.ink : Brand.ivory.opacity(0.85))
                                .padding(.horizontal, Space.l).frame(minHeight: 44)
                                .background(on ? Brand.ivory : Color.clear, in: Capsule())
                                .overlay(Capsule().strokeBorder(on ? Brand.ivory : Brand.line))
                            }
                            .buttonStyle(.plain)
                            .accessibilityLabel(a.materials != nil ? "\(a.name), own choices" : a.name)
                            .accessibilityAddTraits(on ? .isSelected : [])
                        }
                    }
                }
            }
        }
    }

    private var panelBox: some View {
        ZStack {
            PlanPanelView(panel: panel)
            if panelState != .ready || !panel.status.ready {
                ZStack {
                    Color(PlanPanel.studio)
                    VStack(spacing: Space.s) {
                        if panelState == .failed {
                            Text("The 3D view did not open").font(.subheadline.weight(.semibold)).foregroundStyle(Brand.ink)
                            Button { Task { panelState = .loading; await showPanel() } } label: {
                                Text("Try again").font(.body.weight(.semibold)).foregroundStyle(Brand.ivory)
                                    .padding(.horizontal, Space.xl).frame(minHeight: 44)
                                    .background(Brand.ink, in: Capsule())
                            }
                            .buttonStyle(.plain)
                        } else {
                            ProgressView().tint(Brand.ink)
                            Text("Getting your 3D view ready").font(.subheadline).foregroundStyle(Brand.ink.opacity(0.8))
                        }
                    }
                    .padding(Space.l)
                }
                .transition(.opacity)
            }
        }
        .frame(maxWidth: .infinity)
        .frame(height: sideBySide ? nil : 200)
        .frame(minHeight: sideBySide ? 260 : nil)
        .clipShape(RoundedRectangle(cornerRadius: Radius.photo, style: .continuous))
        .animation(Motion.snappy, value: panelState)
    }

    private var viewButtons: some View {
        HStack(spacing: Space.s) {
            ForEach([("angle", "Angle"), ("front", "Front"), ("top", "Top")], id: \.0) { id, label in
                Button { panel.setView(id) } label: {
                    Text(label).font(.subheadline.weight(.semibold)).foregroundStyle(Brand.ivory)
                        .frame(maxWidth: .infinity, minHeight: 44)
                        .background(Color.white.opacity(0.05), in: Capsule())
                        .overlay(Capsule().strokeBorder(Brand.line))
                }
                .buttonStyle(.plain)
                .accessibilityLabel("\(label) view")
            }
        }
    }

    // MARK: Pickers

    private func pickers(_ active: Area, _ catalog: MaterialsCatalog) -> some View {
        let counterRooms = own ? (active.kind.hasCounter ? [active] : []) : areas.filter { $0.kind.hasCounter && $0.materials == nil }
        let handleRooms = own ? (active.kind == .paneling ? [] : [active]) : areas.filter { $0.kind != .paneling && $0.materials == nil }
        let unshared = areas.filter { $0.materials == nil }
        let counterNote: String? = !own && !counterRooms.isEmpty && counterRooms.count < unshared.count
            ? "For the \(counterRooms.map { $0.name.lowercased() }.joined(separator: ", "))." : nil
        let m = editing
        return VStack(alignment: .leading, spacing: Space.section) {
            SectionHeader(eyebrow: "Step 3", title: "Choose your materials",
                          subtitle: areas.count > 1 ? "One set for every room. You can change a single room too." : "Pick a door, a finish, a countertop and handles. The 3D view follows.")
            if areas.count > 1 { scope(active) }
            if let everyNote { everyRoomNote(everyNote) }
            DoorPicker(doors: catalog.doors, value: m.door) { set(PartialMaterials(door: $0), active) }
            FinishPicker(catalog: catalog, value: m.finish) { set(PartialMaterials(finish: $0), active) }
            if !counterRooms.isEmpty { CounterPicker(catalog: catalog, value: m.counter, note: counterNote) { set(PartialMaterials(counter: $0), active) } }
            if !handleRooms.isEmpty { HandlePicker(hardware: catalog.hardware, value: m.hardware) { set(PartialMaterials(hardware: $0), active) } }
            InstallPicker(value: flow.spec.install != false, adds: installAdds) { flow.setInstall($0) }
            VStack(spacing: Space.m) {
                Button { flow.goTo(.design) } label: { ActionLabel(title: "See my design", systemImage: "arrow.right") }
                    .primaryActionStyle()
                Button { flow.goTo(.check) } label: { ActionLabel(title: "Back to your rooms", systemImage: "chevron.left") }
                    .secondaryActionStyle()
            }
        }
    }

    private var installAdds: Double? {
        if case .range(let p) = session.priceState, p.handPriced == nil { return p.install?.amount }
        return nil
    }

    private func scope(_ active: Area) -> some View {
        VStack(alignment: .leading, spacing: Space.s) {
            Text("These choices are for").font(.subheadline.weight(.medium)).foregroundStyle(Brand.ivory)
            ChoiceGrid(question: "These choices are for",
                       options: [PlanChoice(value: false, title: "Every room"), PlanChoice(value: true, title: "This room only", hint: active.name)],
                       value: own) { one in
                flow.setAreaMaterials(id: active.id, one ? PartialMaterials() : nil)
                everyNote = nil
            }
        }
    }

    private func everyRoomNote(_ note: EveryNote) -> some View {
        VStack(alignment: .leading, spacing: Space.s) {
            Text("Changed for every room").font(.subheadline.weight(.semibold)).foregroundStyle(Brand.ivory)
            Text(note.text).font(.footnote).foregroundStyle(Brand.stone).fixedSize(horizontal: false, vertical: true)
            ActionRow {
                Button { flow.setMaterials(note.before); everyNote = nil } label: { ActionLabel(title: "Undo") }.secondaryActionStyle()
                Button {
                    flow.setMaterials(note.before)
                    flow.setAreaMaterials(id: note.roomID, note.patch)
                    everyNote = nil
                } label: { ActionLabel(title: "Just this room") }.secondaryActionStyle()
            }
        }
        .card()
        .accessibilityElement(children: .contain)
        .task(id: note) {
            try? await Task.sleep(for: .seconds(7))
            if !Task.isCancelled { everyNote = nil }
        }
    }

    /// One pick: this room's own set, or the shared one (and then say what else changed out of sight).
    private func set(_ patch: PartialMaterials, _ active: Area) {
        if own { return flow.setAreaMaterials(id: active.id, patch) }
        let shared = flow.spec.materials
        let others = areas.filter { $0.id != active.id && $0.materials == nil && touches($0.kind, patch) }
        var before = PartialMaterials()
        var changed = false
        if let v = patch.door { before.door = shared.door; changed = changed || v != shared.door }
        if let v = patch.finish { before.finish = shared.finish; changed = changed || v != shared.finish }
        if let v = patch.counter { before.counter = shared.counter; changed = changed || v != shared.counter }
        if let v = patch.hardware { before.hardware = shared.hardware; changed = changed || v != shared.hardware }
        flow.setMaterials(patch)
        guard changed, !others.isEmpty else { return }
        everyNote = EveryNote(
            roomID: active.id,
            text: others.count == 1 ? "The \(others[0].name.lowercased()) changed too." : "\(others.count) other rooms changed too.",
            before: before, patch: patch)
    }

    /// Does a change to these picks show in a room of this kind?
    private func touches(_ kind: AreaKind, _ patch: PartialMaterials) -> Bool {
        (patch.door != nil || patch.finish != nil)
            || (patch.counter != nil && kind.hasCounter)
            || (patch.hardware != nil && kind != .paneling)
    }
}
