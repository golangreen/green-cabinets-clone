import SwiftUI
import UIKit

// Price my plans, step 3: the pickers. Door style, finish, countertop, handles and installation, in the website's
// order and words (MaterialPickers.tsx). Lead picks first, everything else one tap deeper in a sheet. Every option
// is a visible button of 44 pt or more.

// MARK: - The catalog

/// The engine's `catalog`, held in memory once loaded (it never changes while the app runs).
struct MaterialsCatalog {
    struct Tab: Identifiable { var id: String; var label: String; var blurb: String; var items: [FinishInfo] }

    var doors: [DoorInfo]
    var hardware: [HardwareInfo]
    var leadFinishes: [FinishInfo]
    var tabs: [Tab]
    var leadCounters: [FinishInfo]
    var counters: [FinishInfo]

    private struct Raw: Decodable {
        struct RawTab: Decodable { var id: String; var label: String; var blurb: String; var items: [FinishInfo?] }
        var doors: [DoorInfo]
        var hardware: [HardwareInfo]
        var leadFinishes: [FinishInfo?]
        var finishTabs: [RawTab]
        var leadCounters: [FinishInfo?]
        var counters: [FinishInfo?]
    }

    @MainActor private static var loaded: MaterialsCatalog?

    @MainActor
    static func load(_ engine: PlansEngine) -> MaterialsCatalog? {
        if let loaded { return loaded }
        guard let raw: Raw = try? engine.call("catalog") else { return nil }
        let made = MaterialsCatalog(
            doors: raw.doors, hardware: raw.hardware,
            leadFinishes: raw.leadFinishes.compactMap { $0 },
            tabs: raw.finishTabs.map { Tab(id: $0.id, label: $0.label, blurb: $0.blurb, items: $0.items.compactMap { $0 }) },
            leadCounters: raw.leadCounters.compactMap { $0 },
            counters: raw.counters.compactMap { $0 })
        loaded = made
        return made
    }

    /// Any finish or counter by id.
    func find(_ id: String) -> FinishInfo? {
        (leadFinishes + tabs.flatMap(\.items) + counters).first { $0.id == id }
    }

    /// describe.ts `stoneWords`.
    static func stoneWords(_ category: String?, name: String) -> String {
        let c = (category ?? "").trimmingCharacters(in: .whitespaces)
        let plain: String
        if c.range(of: "engineered", options: .caseInsensitive) != nil { plain = "Quartz" }
        else if c.range(of: "natural", options: .caseInsensitive) != nil { plain = "Natural stone" }
        else if c.range(of: "mineral", options: .caseInsensitive) != nil { plain = "Mineral stone" }
        else if c.range(of: "printed", options: .caseInsensitive) != nil { plain = "Printed stone" }
        else { plain = c.isEmpty ? "Stone" : c }
        let n = name.lowercased()
        if !n.isEmpty, n.contains(plain.lowercased()) || (!c.isEmpty && n.contains(c.lowercased())) { return "Countertop" }
        return plain
    }
}

// MARK: - Swatches

/// Small pictures already on the phone, so scrolling back never fetches again.
@MainActor private let swatchMemory: NSCache<NSString, UIImage> = {
    let c = NSCache<NSString, UIImage>()
    c.countLimit = 300
    return c
}()

private extension Color {
    init?(hex: String?) {
        guard let h = hex?.trimmingCharacters(in: CharacterSet(charactersIn: "# ")), h.count == 6, let v = UInt32(h, radix: 16) else { return nil }
        self.init(red: Double((v >> 16) & 255) / 255, green: Double((v >> 8) & 255) / 255, blue: Double(v & 255) / 255)
    }
}

/// A finish or stone as a square picture: the supplier's photo through the panel's cache, else its flat color.
struct FinishSwatchImage: View {
    let info: FinishInfo
    var width = 240
    @State private var image: UIImage?

    var body: some View {
        Color.clear
            .overlay {
                ZStack {
                    (Color(hex: info.hex) ?? Brand.raised)
                    if let image { Image(uiImage: image).resizable().scaledToFill() }
                }
            }
            .clipped()
            .task(id: info.id) { await load() }
            .accessibilityHidden(true)
    }

    private func load() async {
        guard let url = info.thumb ?? info.image else { return }
        let key = "\(width)|\(url)" as NSString
        if let hit = swatchMemory.object(forKey: key) { image = hit; return }
        guard let data = await PlanPanel.shared.swatchData(url, width: width), let made = UIImage(data: data) else { return }
        swatchMemory.setObject(made, forKey: key)
        image = made
    }
}

struct SwatchTile: View {
    let info: FinishInfo
    let selected: Bool
    var sub: String
    let pick: () -> Void

    var body: some View {
        Button(action: pick) {
            VStack(alignment: .leading, spacing: Space.xs) {
                FinishSwatchImage(info: info)
                    .aspectRatio(1, contentMode: .fit)
                    .clipShape(RoundedRectangle(cornerRadius: Radius.chip, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: Radius.chip, style: .continuous)
                        .strokeBorder(selected ? Brand.brass : Brand.line, lineWidth: selected ? 2.5 : 1))
                    .overlay(alignment: .topTrailing) {
                        if selected {
                            Image(systemName: "checkmark.circle.fill")
                                .font(.title3).foregroundStyle(Brand.ink, Brand.brass).padding(5)
                        }
                    }
                Text(info.name).font(.footnote.weight(.semibold)).foregroundStyle(Brand.ivory)
                    .lineLimit(2).fixedSize(horizontal: false, vertical: true).multilineTextAlignment(.leading)
                Text(sub).font(.caption2).foregroundStyle(Brand.stone)
                    .lineLimit(2).fixedSize(horizontal: false, vertical: true).multilineTextAlignment(.leading)
            }
            .frame(maxWidth: .infinity, alignment: .topLeading)
            .contentShape(Rectangle())
        }
        .buttonStyle(PressableStyle())
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(info.name), \(sub)")
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}

struct SwatchGrid: View {
    @Environment(\.dynamicTypeSize) private var typeSize
    let items: [FinishInfo]
    let value: String
    var columns = 3
    let sub: (FinishInfo) -> String
    let pick: (String) -> Void

    var body: some View {
        let n = typeSize.isAccessibilitySize ? max(2, columns - 2) : columns
        LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: Space.s, alignment: .top), count: n), alignment: .leading, spacing: Space.m) {
            ForEach(items) { f in
                SwatchTile(info: f, selected: f.id == value, sub: sub(f)) { pick(f.id) }
            }
        }
    }
}

// MARK: - Section title and cards

struct PickerTitle: View {
    let title: String
    var hint: String?

    init(_ title: String, hint: String? = nil) {
        self.title = title
        self.hint = hint
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title).font(.display(24, relativeTo: .title3)).foregroundStyle(Brand.ivory)
                .fixedSize(horizontal: false, vertical: true)
            if let hint {
                Text(hint).font(.footnote).foregroundStyle(Brand.stone).fixedSize(horizontal: false, vertical: true)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isHeader)
    }
}

/// A card with a drawing above its name, for doors and handles.
private struct DrawingCard<Visual: View>: View {
    let title: String
    var hint: String?
    let selected: Bool
    let pick: () -> Void
    @ViewBuilder let visual: Visual

    var body: some View {
        Button(action: pick) {
            VStack(spacing: Space.s) {
                visual.frame(height: 76)
                Text(title).font(.subheadline.weight(.semibold)).foregroundStyle(Brand.ivory)
                    .multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
                if let hint {
                    Text(hint).font(.caption2).foregroundStyle(Brand.stone)
                        .multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
                }
            }
            .padding(.horizontal, Space.s)
            .padding(.vertical, Space.m)
            .frame(maxWidth: .infinity, minHeight: 56)
            .background(selected ? Brand.brass.opacity(0.14) : Color.white.opacity(0.03),
                        in: RoundedRectangle(cornerRadius: Radius.chip, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: Radius.chip, style: .continuous)
                .strokeBorder(selected ? Brand.brass : Brand.line, lineWidth: selected ? 1.5 : 1))
            .overlay(alignment: .topTrailing) {
                if selected { Image(systemName: "checkmark.circle.fill").foregroundStyle(Brand.brass).padding(6) }
            }
        }
        .buttonStyle(PressableStyle())
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(hint.map { "\(title), \($0)" } ?? title)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}

// MARK: - Door style

/// DoorDrawing in MaterialPickers.tsx: a door front, with a frame for shaker styles, and a brass bar.
struct DoorDrawing: View {
    let style: Materials.Door

    var body: some View {
        Canvas { ctx, size in
            let s = min(size.width / 60, size.height / 80)
            let ox = (size.width - 60 * s) / 2, oy = (size.height - 80 * s) / 2
            func r(_ x: Double, _ y: Double, _ w: Double, _ h: Double) -> CGRect { CGRect(x: ox + x * s, y: oy + y * s, width: w * s, height: h * s) }
            let ivory = Color(red: 242 / 255, green: 236 / 255, blue: 226 / 255)
            ctx.fill(Path(roundedRect: r(4, 4, 52, 72), cornerRadius: 1.5 * s), with: .color(ivory.opacity(0.08)))
            ctx.stroke(Path(roundedRect: r(4, 4, 52, 72), cornerRadius: 1.5 * s), with: .color(ivory.opacity(0.75)), lineWidth: 1.5 * s)
            let frame: Double = style == .shaker ? 9 : style == .slimShaker ? 4.5 : 0
            if frame > 0 {
                let inner = r(4 + frame, 4 + frame, 52 - frame * 2, 72 - frame * 2)
                ctx.fill(Path(inner), with: .color(.black.opacity(0.25)))
                ctx.stroke(Path(inner), with: .color(ivory.opacity(0.55)), lineWidth: 1.2 * s)
            }
            ctx.fill(Path(roundedRect: r(45, 30, 2.6, 20), cornerRadius: 1.3 * s), with: .color(Brand.brass))
        }
        .frame(width: 56, height: 76)
        .accessibilityHidden(true)
    }
}

struct DoorPicker: View {
    let doors: [DoorInfo]
    let value: Materials.Door
    let pick: (Materials.Door) -> Void
    @Environment(\.horizontalSizeClass) private var hSize
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        VStack(alignment: .leading, spacing: Space.m) {
            PickerTitle("Door style")
            let layout = typeSize.isAccessibilitySize ? AnyLayout(VStackLayout(spacing: Space.s)) : AnyLayout(HStackLayout(alignment: .top, spacing: Space.s))
            layout {
                ForEach(doors) { d in
                    DrawingCard(title: d.name, hint: hSize == .regular ? d.blurb : nil, selected: d.id == value, pick: { pick(d.id) }) { DoorDrawing(style: d.id) }
                }
            }
        }
    }
}

// MARK: - Finish

struct FinishPicker: View {
    let catalog: MaterialsCatalog
    let value: String
    let pick: (String) -> Void
    @State private var open = false

    private var lead: [FinishInfo] {
        let list = catalog.leadFinishes
        if let cur = catalog.find(value), !catalog.leadFinishes.contains(where: { $0.id == value }) { return [cur] + list.prefix(7) }
        return list
    }

    var body: some View {
        let current = catalog.find(value)
        VStack(alignment: .leading, spacing: Space.m) {
            PickerTitle("Finish", hint: current.map { "\($0.name), \($0.brand == "Paint" ? "painted" : $0.brand). \($0.tierWords)." })
            SwatchGrid(items: lead, value: value, columns: 4, sub: { $0.brand }, pick: pick)
            Button { open = true } label: { ActionLabel(title: "See all finishes") }
                .secondaryActionStyle()
        }
        .sheet(isPresented: $open) {
            FinishSheet(catalog: catalog, value: value) { id in
                pick(id)
                open = false
            }
        }
    }
}

private struct FinishSheet: View {
    let catalog: MaterialsCatalog
    let value: String
    let pick: (String) -> Void
    @Environment(\.dismiss) private var dismiss
    @Environment(\.horizontalSizeClass) private var hSize
    @State private var tab: String

    init(catalog: MaterialsCatalog, value: String, pick: @escaping (String) -> Void) {
        self.catalog = catalog
        self.value = value
        self.pick = pick
        _tab = State(initialValue: catalog.tabs.first { $0.items.contains { $0.id == value } }?.id ?? catalog.tabs.first?.id ?? "")
    }

    var body: some View {
        let active = catalog.tabs.first { $0.id == tab } ?? catalog.tabs.first
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: Space.l) {
                    Text("Tap one to use it. The 3D view and price follow.").font(.subheadline).foregroundStyle(Brand.stone)
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: Space.s) {
                            ForEach(catalog.tabs) { t in
                                let on = t.id == tab
                                Button { tab = t.id } label: {
                                    Text(t.label).font(.subheadline.weight(.semibold))
                                        .foregroundStyle(on ? Brand.ink : Brand.ivory.opacity(0.85))
                                        .padding(.horizontal, Space.l).frame(minHeight: 44)
                                        .background(on ? Brand.ivory : Color.clear, in: Capsule())
                                        .overlay(Capsule().strokeBorder(on ? Brand.ivory : Brand.line))
                                }
                                .buttonStyle(.plain)
                                .accessibilityAddTraits(on ? .isSelected : [])
                            }
                        }
                    }
                    if let active {
                        Text(active.blurb).font(.subheadline).foregroundStyle(Brand.stone).fixedSize(horizontal: false, vertical: true)
                        SwatchGrid(items: active.items, value: value, columns: hSize == .regular ? 5 : 3,
                                   sub: { active.id == "More" ? "\($0.brand) · \($0.tierWords)" : $0.tierWords }, pick: pick)
                    }
                }
                .padding(.horizontal, Space.gutter)
                .padding(.vertical, Space.l)
            }
            .background(Brand.ink)
            .navigationTitle("All finishes")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        }
        .preferredColorScheme(.dark)
    }
}

// MARK: - Countertop

struct CounterPicker: View {
    let catalog: MaterialsCatalog
    let value: String
    var note: String?
    let pick: (String) -> Void
    @State private var open = false

    private var lead: [FinishInfo] {
        let list = catalog.leadCounters
        if value != "none", value != "own", let cur = catalog.find(value), !list.contains(where: { $0.id == value }) { return [cur] + list.prefix(5) }
        return list
    }

    private func words(_ f: FinishInfo) -> String { MaterialsCatalog.stoneWords(f.category, name: f.name) }

    var body: some View {
        VStack(alignment: .leading, spacing: Space.m) {
            PickerTitle("Countertop", hint: note ?? "Quartz and natural stone from Raphael Stone.")
            SwatchGrid(items: lead, value: value, columns: 3, sub: words, pick: pick)
            ChoiceGrid(question: "Countertop",
                       options: [PlanChoice(value: "none", title: "No countertop"), PlanChoice(value: "own", title: "I have my own")],
                       value: value == "none" || value == "own" ? value : nil, onChange: pick)
            Button { open = true } label: { ActionLabel(title: "See all countertops") }
                .secondaryActionStyle()
        }
        .sheet(isPresented: $open) {
            NavigationStack {
                ScrollView {
                    VStack(alignment: .leading, spacing: Space.l) {
                        Text("Raphael Stone quartz and natural stone. Tap one to use it.").font(.subheadline).foregroundStyle(Brand.stone)
                        SwatchGrid(items: catalog.counters, value: value, columns: 3, sub: words) { id in
                            pick(id)
                            open = false
                        }
                    }
                    .padding(.horizontal, Space.gutter).padding(.vertical, Space.l)
                }
                .background(Brand.ink)
                .navigationTitle("All countertops")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { open = false } } }
            }
            .preferredColorScheme(.dark)
        }
    }
}

// MARK: - Handles

struct HandleDrawing: View {
    let id: Materials.Hardware
    let hex: String

    var body: some View {
        Canvas { ctx, size in
            let s = min(size.width / 60, size.height / 44)
            let ox = (size.width - 60 * s) / 2, oy = (size.height - 44 * s) / 2
            func r(_ x: Double, _ y: Double, _ w: Double, _ h: Double) -> CGRect { CGRect(x: ox + x * s, y: oy + y * s, width: w * s, height: h * s) }
            let ivory = Color(red: 242 / 255, green: 236 / 255, blue: 226 / 255)
            ctx.fill(Path(roundedRect: r(3, 3, 54, 38), cornerRadius: 2 * s), with: .color(ivory.opacity(0.08)))
            ctx.stroke(Path(roundedRect: r(3, 3, 54, 38), cornerRadius: 2 * s), with: .color(ivory.opacity(0.5)), lineWidth: 1.2 * s)
            if id == .push {
                var p = Path()
                p.move(to: CGPoint(x: ox + 30 * s, y: oy + 16 * s)); p.addLine(to: CGPoint(x: ox + 30 * s, y: oy + 28 * s))
                p.move(to: CGPoint(x: ox + 24 * s, y: oy + 22 * s)); p.addLine(to: CGPoint(x: ox + 36 * s, y: oy + 22 * s))
                ctx.stroke(p, with: .color(ivory.opacity(0.35)), style: StrokeStyle(lineWidth: 1.2 * s, dash: [2 * s, 2 * s]))
            } else {
                let bar = Path(roundedRect: r(16, 10, 28, 4), cornerRadius: 2 * s)
                ctx.fill(bar, with: .color(Color(hex: hex) ?? Brand.brass))
                if id == .black { ctx.stroke(bar, with: .color(ivory.opacity(0.4)), lineWidth: 0.8 * s) }
            }
        }
        .frame(width: 64, height: 46)
        .accessibilityHidden(true)
    }
}

struct HandlePicker: View {
    let hardware: [HardwareInfo]
    let value: Materials.Hardware
    let pick: (Materials.Hardware) -> Void
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        VStack(alignment: .leading, spacing: Space.m) {
            PickerTitle("Handles")
            let n = typeSize.isAccessibilitySize ? 1 : 2
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: Space.s, alignment: .top), count: n), spacing: Space.s) {
                ForEach(hardware) { h in
                    DrawingCard(title: h.name, hint: h.blurb, selected: h.id == value, pick: { pick(h.id) }) { HandleDrawing(id: h.id, hex: h.hex) }
                }
            }
        }
    }
}

// MARK: - Installation

struct InstallPicker: View {
    let value: Bool
    /// What installation adds to the price, whole dollars; nil when there is no instant price.
    var adds: Double?
    let pick: (Bool) -> Void

    /// sell.ts `roundPrice`.
    static func roundPrice(_ v: Double) -> Double {
        guard v > 0 else { return 0 }
        let step: Double = v < 10_000 ? 100 : v < 50_000 ? 250 : 1000
        return (v / step).rounded() * step
    }

    var body: some View {
        let addsWords = adds.flatMap { $0 > 0 ? "Adds about \(PriceBar.money(Self.roundPrice($0)))" : nil } ?? "Our crew sets every cabinet"
        VStack(alignment: .leading, spacing: Space.m) {
            PickerTitle("Installation")
            ChoiceGrid(question: "Installation",
                       options: [PlanChoice(value: true, title: "We install it", hint: addsWords),
                                 PlanChoice(value: false, title: "Delivery only", hint: "Your own installer")],
                       value: value, onChange: pick)
        }
    }
}
