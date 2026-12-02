import SwiftUI

// Price my plans: edit one room's sizes in plain words, for all six kinds. The same fields, limits and words as
// the website's src/components/plans/AreaEditor.tsx. Every change goes straight to the flow (and its saved draft).

/// Rooms that often come more than once (the same vanity in 3 bathrooms).
private let countedKinds: [AreaKind] = [.kitchen, .vanity, .closet]
private let maxCount = 40

private let builtinWords: [(BuiltinSpec.Kind, String)] = [
    (.bookcase, "Bookcase"), (.media, "Media wall"), (.bench, "Bench"), (.desk, "Desk"), (.pantry, "Pantry"), (.mudroom, "Mudroom"),
]

struct AreaEditorView: View {
    let session: PlansSession
    let areaID: String
    @Environment(\.dismiss) private var dismiss
    @State private var prepared = false

    private var flow: PlanFlow { session.flow }
    private var area: Area? { flow.spec.areas.first { $0.id == areaID } }

    var body: some View {
        NavigationStack {
            ScrollView {
                if let area {
                    VStack(alignment: .leading, spacing: Space.xl) {
                        if let note = session.checkNote(area) {
                            CheckNote(lead: note.lead, rest: note.rest)
                        }
                        fields(area)
                        if countedKinds.contains(area.kind) { CountFields(area: area, set: set) }
                        NameField(value: area.name) { name in
                            var a = area
                            a.name = name
                            set(a)
                        }
                    }
                    .padding(.top, Space.l)
                    .padding(.bottom, Space.section)
                    .page()
                }
            }
            .scrollDismissesKeyboard(.interactively)
            .debugScroll()
            .background(Brand.ink)
            .navigationTitle(area?.name ?? "Room")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() }.fontWeight(.semibold) }
                ToolbarItemGroup(placement: .keyboard) {
                    Spacer()
                    Button("Done") { UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil) }
                }
            }
        }
        .onAppear {
            // Fill in anything a plan read left out, so every room can be laid out and priced.
            if !prepared, let a = area {
                prepared = true
                let done = session.completed(a)
                if done != a { flow.updateArea(done) }
            }
        }
    }

    private func set(_ a: Area) { flow.updateArea(a) }

    @ViewBuilder
    private func fields(_ a: Area) -> some View {
        switch a.kind {
        case .kitchen: if let k = a.kitchen { KitchenFields(k: k) { var n = a; n.kitchen = $0; set(n) } }
        case .vanity: if let v = a.vanity { VanityFields(v: v) { var n = a; n.vanity = $0; set(n) } }
        case .closet: if let c = a.closet { ClosetFields(c: c) { var n = a; n.closet = $0; set(n) } }
        case .paneling: if let p = a.paneling { PanelingFields(p: p) { var n = a; n.paneling = $0; set(n) } }
        case .builtin: if let b = a.builtin { BuiltinFields(b: b) { var n = a; n.builtin = $0; set(n) } }
        case .bar: if let b = a.bar { BarFields(b: b) { var n = a; n.bar = $0; set(n) } }
        }
    }
}

// MARK: - Pieces

private struct NameField: View {
    let value: String
    let onChange: (String) -> Void
    @State private var text = ""
    @State private var seeded = false

    var body: some View {
        VStack(alignment: .leading, spacing: Space.s) {
            FieldLabel("Room name")
            TextField("Kitchen", text: $text)
                .font(.body).foregroundStyle(Brand.ivory)
                .textInputAutocapitalization(.words)
                .autocorrectionDisabled()
                .padding(.horizontal, Space.m)
                .frame(minHeight: 48)
                .background(Color.white.opacity(0.04), in: RoundedRectangle(cornerRadius: Radius.chip, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: Radius.chip, style: .continuous).strokeBorder(Brand.line))
                .onChange(of: text) { _, t in
                    let clipped = String(t.prefix(60))
                    if clipped != t { text = clipped }
                    if clipped != value { onChange(clipped) }
                }
        }
        .onAppear { if !seeded { text = value; seeded = true } }
    }
}

/// "How many of these?" Just one, or more than one: then how many.
private struct CountFields: View {
    let area: Area
    let set: (Area) -> Void
    @State private var many = false
    @State private var seeded = false

    private var count: Int { max(1, min(maxCount, area.count ?? 1)) }

    var body: some View {
        VStack(alignment: .leading, spacing: Space.l) {
            VStack(alignment: .leading, spacing: Space.s) {
                FieldLabel("How many of these?")
                ChoiceGrid(question: "How many of these?", options: [PlanChoice(value: false, title: "Just one"),
                                     PlanChoice(value: true, title: "More than one", hint: "The same sizes, more than once")],
                           value: many) { v in
                    many = v
                    write(v ? max(2, count) : 1)
                }
            }
            if many {
                StepperField(label: "How many?", value: max(2, count), range: 2...maxCount) { write($0) }
            }
        }
        .onAppear { if !seeded { many = count > 1; seeded = true } }
    }

    private func write(_ n: Int) {
        var a = area
        a.count = n > 1 ? n : nil
        set(a)
    }
}

private struct MoreDetails<Content: View>: View {
    @State private var open = false
    @ViewBuilder let content: Content

    var body: some View {
        VStack(alignment: .leading, spacing: Space.m) {
            Divider().overlay(Brand.line)
            Button { withAnimation(Motion.snappy) { open.toggle() } } label: {
                HStack {
                    Text("More details").font(.body).foregroundStyle(Brand.ivory.opacity(0.85))
                    Spacer()
                    Image(systemName: "chevron.down").rotationEffect(.degrees(open ? 180 : 0)).foregroundStyle(Brand.stone)
                }
                .frame(minHeight: 44)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityValue(open ? "Open" : "Closed")
            if open {
                VStack(alignment: .leading, spacing: Space.xl) { content }
            }
        }
    }
}

private struct WidthChoice: View {
    let label: String
    let value: Double
    let onChange: (Double) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: Space.s) {
            FieldLabel(label)
            ChoiceGrid(question: label, options: [PlanChoice(value: 30.0, title: "30 in", hint: "Standard"), PlanChoice(value: 36.0, title: "36 in", hint: "Wide")],
                       value: value, onChange: onChange)
        }
    }
}

// MARK: - Kitchen

private let wallNames: [KitchenSpec.Shape: [String]] = [
    .oneWall: ["Cabinet wall"],
    .L: ["Long wall", "Side wall"],
    .U: ["Left wall", "Back wall", "Right wall"],
    .galley: ["First wall", "Facing wall"],
]

/// Wall lengths for a shape: keep what is there, add sensible ones (AreaEditor.tsx `wallsFor`).
private func wallsFor(_ shape: KitchenSpec.Shape, _ walls: [Double]) -> [Double] {
    let n = shape == .oneWall ? 1 : shape == .U ? 3 : 2
    let longest = max(walls.max() ?? 0, 120)
    if shape == .U {
        if walls.count == 3 { return walls }
        if walls.count == 2 { return [walls[1], walls[0], walls[1]] }
        return [96, walls.first ?? 120, 96]
    }
    if walls.count >= n { return Array(walls.prefix(n)) }
    var out = walls
    while out.count < n { out.append(shape == .galley ? longest : 96) }
    return out
}

/// Top depth for an island or peninsula: 40 in leaves knee room for seats, 30 in without.
private func topDepth(_ seats: Bool) -> Double { seats ? 40 : 30 }

private struct KitchenFields: View {
    let k: KitchenSpec
    let set: (KitchenSpec) -> Void

    var body: some View {
        let walls = wallsFor(k.shape, k.walls)
        let names = wallNames[k.shape] ?? []
        let app = k.appliances
        VStack(alignment: .leading, spacing: Space.xl) {
            VStack(alignment: .leading, spacing: Space.s) {
                FieldLabel("Shape of the cabinets")
                ChoiceGrid(question: "Shape of the cabinets", options: [PlanChoice(value: KitchenSpec.Shape.oneWall, title: "One wall"), PlanChoice(value: .L, title: "L shape"),
                                     PlanChoice(value: .U, title: "U shape"), PlanChoice(value: .galley, title: "Two walls facing")],
                           value: k.shape, visual: { AnyView(KitchenShapeIcon(shape: $0)) }) { shape in
                    var n = k
                    n.shape = shape
                    n.walls = wallsFor(shape, k.walls)
                    // A peninsula only fits one-wall and L kitchens.
                    if !(shape == .oneWall || shape == .L) { n.peninsula = nil }
                    set(n)
                }
            }

            ForEach(Array(walls.enumerated()), id: \.offset) { i, w in
                LengthField(label: "\(i < names.count ? names[i] : "Wall \(i + 1)"), cabinet length", value: w, min: 12, max: 600, measurable: true) { v in
                    var next = walls
                    next[i] = v
                    var n = k
                    n.walls = next
                    set(n)
                }
                .id("\(k.shape.rawValue)-\(i)")
            }

            VStack(alignment: .leading, spacing: Space.l) {
                YesNoField(label: "Is there an island?", value: k.island != nil) { on in
                    var n = k
                    n.island = on ? (k.island ?? IslandSpec(length: 96, depth: topDepth(true), seats: true)) : nil
                    set(n)
                }
                if let island = k.island {
                    LengthField(label: "Island length", value: island.length, min: 24, max: 240) { v in
                        var n = k
                        n.island?.length = v
                        set(n)
                    }
                    YesNoField(label: "Seats at the island?", value: island.seats) { seats in
                        var n = k
                        n.island?.seats = seats
                        n.island?.depth = topDepth(seats)
                        set(n)
                    }
                }
            }

            if k.shape == .oneWall || k.shape == .L {
                VStack(alignment: .leading, spacing: Space.l) {
                    YesNoField(label: "Is there a peninsula?", hint: "A counter that sticks out from the end of the cabinets, open on three sides.",
                               value: k.peninsula != nil) { on in
                        var n = k
                        n.peninsula = on ? (k.peninsula ?? IslandSpec(length: 72, depth: topDepth(true), seats: true)) : nil
                        set(n)
                    }
                    if let pen = k.peninsula {
                        LengthField(label: "Peninsula length", value: pen.length, min: 24, max: 180, hint: "From the wall cabinets to its open end.") { v in
                            var n = k
                            n.peninsula?.length = v
                            set(n)
                        }
                        YesNoField(label: "Seats at the peninsula?", value: pen.seats) { seats in
                            var n = k
                            n.peninsula?.seats = seats
                            n.peninsula?.depth = topDepth(seats)
                            set(n)
                        }
                    }
                }
            }

            VStack(alignment: .leading, spacing: Space.l) {
                YesNoField(label: "Cabinets on the wall above the counter?", value: k.uppers) { on in
                    var n = k
                    n.uppers = on
                    set(n)
                }
                if k.uppers {
                    VStack(alignment: .leading, spacing: Space.s) {
                        FieldLabel("How tall?")
                        ChoiceGrid(question: "How tall?", options: [PlanChoice(value: 30.0, title: "Shorter", hint: "30 in"), PlanChoice(value: 36.0, title: "Standard", hint: "36 in"),
                                             PlanChoice(value: 42.0, title: "Up to the ceiling", hint: "42 in")],
                                   value: k.upperHeight > 0 ? k.upperHeight : 36, columns: 1) { v in
                            var n = k
                            n.upperHeight = v
                            set(n)
                        }
                    }
                }
            }

            StepperField(label: "Tall pantry units", value: k.tallUnits, range: 0...4, format: { $0 == 0 ? "None" : String($0) }) { v in
                var n = k
                n.tallUnits = v
                set(n)
            }

            VStack(alignment: .leading, spacing: Space.s) {
                FieldLabel("In the kitchen", hint: "Tap to add or take away. We leave the right space for each one.")
                FlowChips(items: [("sink", "Sink", app.sink), ("dishwasher", "Dishwasher", app.dishwasher), ("range", "Stove", app.range),
                                  ("fridge", "Fridge", app.fridge), ("hood", "Hood", app.hood)]) { key in
                    var n = k
                    switch key {
                    case "sink": n.appliances.sink.toggle()
                    case "dishwasher": n.appliances.dishwasher.toggle()
                    case "range": n.appliances.range.toggle()
                    case "fridge": n.appliances.fridge.toggle()
                    default: n.appliances.hood.toggle()
                    }
                    set(n)
                }
            }

            MoreDetails {
                if app.range {
                    WidthChoice(label: "Stove width", value: app.rangeWidth ?? 30) { v in
                        var n = k
                        n.appliances.rangeWidth = v
                        set(n)
                    }
                }
                if app.fridge {
                    WidthChoice(label: "Fridge width", value: app.fridgeWidth ?? 36) { v in
                        var n = k
                        n.appliances.fridgeWidth = v
                        set(n)
                    }
                }
                LengthField(label: "Ceiling height", value: k.ceiling > 0 ? k.ceiling : 96, min: 84, max: 180) { v in
                    var n = k
                    n.ceiling = v
                    set(n)
                }
            }
        }
    }
}

/// Pills you tap to turn on and off. They wrap onto more lines when the text is big.
private struct FlowChips: View {
    let items: [(key: String, label: String, on: Bool)]
    let toggle: (String) -> Void

    var body: some View {
        WrapLayout(spacing: Space.s) {
            ForEach(items, id: \.key) { item in
                Button { toggle(item.key) } label: {
                    HStack(spacing: Space.s) {
                        Image(systemName: item.on ? "checkmark.circle.fill" : "circle")
                            .foregroundStyle(item.on ? Brand.brass : Brand.stone.opacity(0.6)).accessibilityHidden(true)
                        Text(item.label).font(.body).foregroundStyle(item.on ? Brand.ivory : Brand.ivory.opacity(0.65))
                    }
                    .padding(.horizontal, Space.l)
                    .frame(minHeight: 44)
                    .background(item.on ? Brand.brass.opacity(0.12) : Color.clear, in: Capsule())
                    .overlay(Capsule().strokeBorder(item.on ? Brand.brass : Brand.line))
                }
                .buttonStyle(PressableStyle())
                .accessibilityAddTraits(item.on ? .isSelected : [])
            }
        }
    }
}

/// Lays children out in rows that wrap.
private struct WrapLayout: Layout {
    var spacing: CGFloat

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let maxW = proposal.width ?? .infinity
        var x: CGFloat = 0, y: CGFloat = 0, rowH: CGFloat = 0, width: CGFloat = 0
        for v in subviews {
            let s = v.sizeThatFits(.unspecified)
            if x > 0, x + s.width > maxW { x = 0; y += rowH + spacing; rowH = 0 }
            x += s.width + spacing
            rowH = max(rowH, s.height)
            width = max(width, x - spacing)
        }
        return CGSize(width: width, height: y + rowH)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var x = bounds.minX, y = bounds.minY, rowH: CGFloat = 0
        for v in subviews {
            let s = v.sizeThatFits(.unspecified)
            if x > bounds.minX, x + s.width > bounds.maxX { x = bounds.minX; y += rowH + spacing; rowH = 0 }
            v.place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(s))
            x += s.width + spacing
            rowH = max(rowH, s.height)
        }
    }
}

// MARK: - Other rooms

private struct VanityFields: View {
    let v: VanitySpec
    let set: (VanitySpec) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: Space.xl) {
            LengthField(label: "Width", value: v.width, unit: .inch, min: 12, max: 144) { w in
                var n = v
                n.width = w
                if w < 48 { n.sinks = 1 }
                set(n)
            }
            VStack(alignment: .leading, spacing: Space.s) {
                FieldLabel("Sinks")
                ChoiceGrid(question: "Sinks", options: [PlanChoice(value: 1, title: "One sink"),
                                     PlanChoice(value: 2, title: "Two sinks", hint: v.width < 48 ? "Needs 4 ft or more" : nil, disabled: v.width < 48)],
                           value: v.sinks) { s in
                    var n = v
                    n.sinks = s
                    set(n)
                }
            }
            VStack(alignment: .leading, spacing: Space.s) {
                FieldLabel("How it sits")
                ChoiceGrid(question: "How it sits", options: [PlanChoice(value: VanitySpec.Mount.floating, title: "Floating", hint: "Hung on the wall, floor shows below"),
                                     PlanChoice(value: .standing, title: "On the floor", hint: "Classic, down to the floor")],
                           value: v.mount, columns: 1) { m in
                    var n = v
                    n.mount = m
                    set(n)
                }
            }
            MoreDetails {
                LengthField(label: "Depth", value: v.depth, unit: .inch, min: 12, max: 30) { d in
                    var n = v
                    n.depth = d
                    set(n)
                }
            }
        }
    }
}

private struct ClosetFields: View {
    let c: ClosetSpec
    let set: (ClosetSpec) -> Void

    var body: some View {
        let walls: [Double] = c.type == .reachIn ? [c.walls.first ?? 72] : (c.walls.isEmpty ? [72] : c.walls)
        VStack(alignment: .leading, spacing: Space.xl) {
            VStack(alignment: .leading, spacing: Space.s) {
                FieldLabel("Kind of closet")
                ChoiceGrid(question: "Kind of closet", options: [PlanChoice(value: ClosetSpec.Kind.reachIn, title: "Reach-in", hint: "Along one wall"),
                                     PlanChoice(value: .walkIn, title: "Walk-in", hint: "You step inside")],
                           value: c.type, columns: 1) { type in
                    var n = c
                    n.type = type
                    n.walls = type == .reachIn ? [walls[0]] : (c.walls.count > 1 ? c.walls : [walls[0], 60])
                    set(n)
                }
            }
            if c.type == .walkIn {
                StepperField(label: "Walls with storage", value: walls.count, range: 1...3) { count in
                    var next = Array(walls.prefix(count))
                    while next.count < count { next.append(60) }
                    var n = c
                    n.walls = next
                    set(n)
                }
            }
            ForEach(Array(walls.enumerated()), id: \.offset) { i, w in
                LengthField(label: walls.count > 1 ? "Wall \(i + 1), width" : "Width", value: w, min: 18, max: 360) { v in
                    var next = walls
                    next[i] = v
                    var n = c
                    n.walls = next
                    set(n)
                }
                .id("\(c.type.rawValue)-\(i)")
            }
            LengthField(label: "Height", value: c.height, min: 36, max: 144) { h in
                var n = c
                n.height = h
                set(n)
            }
            YesNoField(label: "Doors on the closet?", value: c.doors, yes: "With doors", no: "Open shelves") { d in
                var n = c
                n.doors = d
                set(n)
            }
        }
    }
}

private struct PanelingFields: View {
    let p: PanelingSpec
    let set: (PanelingSpec) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: Space.xl) {
            LengthField(label: "Wall length", value: p.length, min: 12, max: 720) { v in
                var n = p
                n.length = v
                set(n)
            }
            LengthField(label: "Height", value: p.height, min: 12, max: 180) { v in
                var n = p
                n.height = v
                set(n)
            }
            VStack(alignment: .leading, spacing: Space.s) {
                FieldLabel("Panel look")
                ChoiceGrid(question: "Panel look", options: [PlanChoice(value: PanelingSpec.Style.flat, title: "Flat", hint: "Smooth and simple"),
                                     PlanChoice(value: .shaker, title: "Framed", hint: "A frame on each panel"),
                                     PlanChoice(value: .fluted, title: "Fluted", hint: "Soft vertical grooves")],
                           value: p.style, columns: 1) { s in
                    var n = p
                    n.style = s
                    set(n)
                }
            }
        }
    }
}

private struct BuiltinFields: View {
    let b: BuiltinSpec
    let set: (BuiltinSpec) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: Space.xl) {
            VStack(alignment: .leading, spacing: Space.s) {
                FieldLabel("What is it?")
                ChoiceGrid(question: "What is it?", options: builtinWords.map { PlanChoice(value: $0.0, title: $0.1) }, value: b.type) { t in
                    var n = b
                    n.type = t
                    // A bench, a desk and a pantry have their own usual depth.
                    n.depth = t == .bench ? 18 : t == .desk ? 24 : t == .pantry ? 16 : b.depth
                    set(n)
                }
            }
            LengthField(label: "Length", value: b.length, min: 12, max: 480) { v in
                var n = b
                n.length = v
                set(n)
            }
            LengthField(label: "Height", value: b.height, min: 12, max: 144) { v in
                var n = b
                n.height = v
                set(n)
            }
            MoreDetails {
                LengthField(label: "Depth", value: b.depth, unit: .inch, min: 8, max: 36) { v in
                    var n = b
                    n.depth = v
                    set(n)
                }
            }
        }
    }
}

private struct BarFields: View {
    let b: BarSpec
    let set: (BarSpec) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: Space.xl) {
            LengthField(label: "Bar length", value: b.length, min: 36, max: 480) { v in
                var n = b
                n.length = v
                set(n)
            }
            YesNoField(label: "Seats at the bar?", value: b.seats) { s in
                var n = b
                n.seats = s
                set(n)
            }
            YesNoField(label: "Cabinets on the wall behind the bar?", value: b.backBar) { s in
                var n = b
                n.backBar = s
                set(n)
            }
        }
    }
}
