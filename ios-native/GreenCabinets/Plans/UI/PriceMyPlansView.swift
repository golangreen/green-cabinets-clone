import SwiftUI

/// The Price my plans tab: the builder. A step bar at the top, the step below, and the price at the bottom.
/// This task builds Plans and Check; Materials, Your design and Send come in later tasks and show a short
/// "coming" screen until then.
struct PriceMyPlansView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        PlansRoot()
    }
}

private struct PlansRoot: View {
    @Environment(AppModel.self) private var model
    private var session: PlansSession { model.plans }
    private var flow: PlanFlow { session.flow }

    var body: some View {
        @Bindable var session = model.plans
        NavigationStack {
            Group {
                if flow.step == .materials {
                    // its own scrolling: the 3D room stays in view above the pickers
                    MaterialsStepView(session: session)
                } else {
                    stepScroll
                }
            }
            .background(Brand.ink)
            .navigationTitle("Price my plans")
            .navigationBarTitleDisplayMode(.inline)
            .safeAreaInset(edge: .bottom, spacing: 0) {
                if flow.step != .plans || !flow.spec.areas.isEmpty { PriceBar(session: session) }
            }
        }
        .sheet(item: Binding(get: { session.editingAreaID.map(EditTarget.init) }, set: { session.editingAreaID = $0?.id })) { target in
            AreaEditorView(session: session, areaID: target.id)
        }
        .sheet(isPresented: $session.addRoomOpen) { AddRoomSheet(session: session) }
        .task {
            await debugSeed()
            await session.start()
            takeMeasureRequest()
        }
        .onChange(of: flow.spec) { _, _ in session.refreshPrice() }
        .onChange(of: model.pendingMeasure) { _, _ in takeMeasureRequest() }
        .onChange(of: model.tab) { _, tab in if tab == .plans { takeMeasureRequest() } }
    }

    private var stepScroll: some View {
        ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: Space.xl) {
                    StepBar(flow: flow).id("top")
                    Group {
                        switch flow.step {
                        case .plans: PlansStepView(session: session)
                        case .check: CheckStepView(session: session)
                        case .design: DesignStepView(session: session)
                        case .materials, .send: ComingStepView(session: session)
                        }
                    }
                    .id(flow.step)
                }
                .padding(.top, Space.l)
                .padding(.bottom, Space.section)
                .page()
            }
            .scrollDismissesKeyboard(.interactively)
            .debugScroll()
            .onChange(of: flow.step) { _, _ in withAnimation(Motion.snappy) { proxy.scrollTo("top", anchor: .top) } }
        }
    }

    private struct EditTarget: Identifiable { let id: String }

    /// The Measure quick action: open the measure tool for the first kitchen wall, or ask for a room first.
    private func takeMeasureRequest() {
        guard model.pendingMeasure else { return }
        model.pendingMeasure = false
        if let kitchen = flow.spec.areas.first(where: { $0.kind == .kitchen }) {
            flow.goTo(.check)
            guard Tools.arSupported else { session.editingAreaID = kitchen.id; return }
            Tools.openMeasure(unit: model.unit) { meters, _ in
                if let m = meters.first, m > 0, var done = Optional(session.completed(kitchen)), var k = done.kitchen, !k.walls.isEmpty {
                    k.walls[0] = min(600, max(12, PlanLength.inches(fromMeters: m)))
                    done.kitchen = k
                    flow.updateArea(done)
                }
                session.editingAreaID = kitchen.id
            }
        } else {
            flow.goTo(.check)
            session.openAddRoom(.normal, title: "Add a room first, then measure", askProject: true)
        }
    }

    /// Debug builds only, for screenshots and checks:
    ///   -plansSeed kitchen,vanity   type those rooms and open the Check step (home project)
    ///   -plansEdit kitchen          open that room's editor
    ///   -plansSeedFile              add a sample plan photo
    ///   -plansIsland   (with -plansSeed kitchen) an L-shaped kitchen with an island
    ///   -designTurn, -designZoom, -killPanel   on the Design step: open the room, open a drawing, kill the 3D page
    ///   -plansPick shaker,tafisa-muse,brass,none   set the shared materials; -plansStep materials   open that step
    ///   -plansReader on|off         pretend the reader is on or off (no network)
    private func debugSeed() async {
        #if DEBUG
        if DebugLaunch.value("-plansSeedFile") != nil || ProcessInfo.processInfo.arguments.contains("-plansSeedFile"),
           flow.planFiles.isEmpty, let data = UIImage(named: "photo-modern-white-kitchen-pendants")?.jpegData(compressionQuality: 0.9) {
            _ = try? await flow.addFile(jpegPages: [data], name: "Sample plan photo")
        }
        if let kinds = DebugLaunch.value("-plansSeed"), flow.spec.areas.isEmpty {
            for word in kinds.split(separator: ",") {
                if let kind = AreaKind(rawValue: String(word)) { flow.addArea(kind) }
            }
            flow.roomSource = .typed
            flow.setPlanSource(read: .typed, pages: flow.planFiles.isEmpty ? nil : flow.totalPages)
            flow.setProjectType(.home)
            flow.goTo(.check)
            session.refreshPrice()
        }
        // -plansPick door,finish,hardware,counter  set the shared picks (after -plansSeed); -plansStep materials  go there
        if let picks = DebugLaunch.value("-plansPick")?.split(separator: ",").map(String.init), picks.count == 4 {
            flow.setMaterials(PartialMaterials(door: Materials.Door(rawValue: picks[0]), finish: picks[1],
                                               counter: picks[3], hardware: Materials.Hardware(rawValue: picks[2])))
        }
        // -plansIsland  make the first kitchen an L with an island (after -plansSeed)
        if ProcessInfo.processInfo.arguments.contains("-plansIsland"),
           var kitchen = flow.spec.areas.first(where: { $0.kind == .kitchen }), var k = kitchen.kitchen, k.island == nil {
            k.shape = .L
            k.walls = [168, 120]
            k.island = IslandSpec(length: 96, depth: 40, seats: true)
            kitchen.kitchen = k
            flow.updateArea(session.completed(kitchen))
        }
        // -plansHand  three copies of the first room: priced by hand
        if ProcessInfo.processInfo.arguments.contains("-plansHand"), var first = flow.spec.areas.first, first.count != 8 {
            first.count = 8
            flow.updateArea(first)
        }
        if DebugLaunch.value("-plansStep") == "materials" { flow.goTo(.materials) }
        if DebugLaunch.value("-plansStep") == "design" { flow.goTo(.design) }
        // -plansThenDesign  after a pause, move on from Materials to Your design (a real step change)
        if ProcessInfo.processInfo.arguments.contains("-plansThenDesign") {
            try? await Task.sleep(for: .seconds(6))
            flow.goTo(.design)
        }
        if let kind = DebugLaunch.value("-plansEdit"), let area = flow.spec.areas.first(where: { $0.kind.rawValue == kind }) {
            session.editingAreaID = area.id
        }
        #endif
    }
}

/// Send is built in a later task. Until then, a way back to your design.
private struct ComingStepView: View {
    let session: PlansSession

    var body: some View {
        VStack(alignment: .leading, spacing: Space.xl) {
            SectionHeader(eyebrow: "Next", title: "Sending your design is coming next",
                          subtitle: "Your design is saved. This step opens in the next update of the app.")
            Button { session.flow.goTo(.design) } label: { ActionLabel(title: "Back to your design", systemImage: "chevron.left") }
                .primaryActionStyle()
        }
    }
}
