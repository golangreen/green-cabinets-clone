import SwiftUI
import PhotosUI

/// My kitchen: the one path through the app, in three steps.
///   1. Your room: type the sizes or scan it (then see new cabinets in 3D with a
///      price), add photos, measure a wall, scan a paper plan.
///   2. Your colors: the panels and stone you liked, and the way to pick more.
///   3. Send it to us.
/// Everything the tools make lands here, in plain sight, and only the next step
/// gets the brass button, so there is always one obvious thing to do.
struct MyKitchenView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var photoPicks: [PhotosPickerItem] = []
    @State private var viewing: PictureSet?

    private var b: ProjectBasket { model.basket }
    private var roomDone: Bool { b.room != nil || !b.items.isEmpty || !b.lengths.isEmpty }
    private var colorsDone: Bool { !b.picks.isEmpty }
    /// The step whose main button is brass
    private var next: Int { !roomDone ? 1 : (!colorsDone ? 2 : 3) }
    private var justSent: Bool { model.lastSent != nil && b.isEmpty }

    var body: some View {
        @Bindable var model = model
        NavigationStack(path: $model.planPath) {
            ScrollView {
                VStack(alignment: .leading, spacing: Space.xl) {
                    if justSent, let d = model.lastSent {
                        Label("Sent to Green Cabinets \(d.formatted(date: .abbreviated, time: .omitted)). We reply within 24 hours.",
                              systemImage: "checkmark.circle.fill")
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(Brand.brass)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    Text("Three steps. Skip any you like: we measure everything at the free visit anyway.")
                        .secondaryText()
                        .fixedSize(horizontal: false, vertical: true)

                    roomStep
                    colorsStep
                    sendStep
                }
                .page()
                .padding(.bottom, Space.section)
                .animation(Motion.ui(reduceMotion), value: next)
            }
            .scrollIndicators(.hidden)
            .debugScroll()
            .background(Brand.ink)
            .navigationTitle("My kitchen")
            .navigationDestination(for: String.self) { id in
                switch id {
                case "board": DesignBoardView()
                case "sizes": KitchenSizesView()
                case "send": SendView()
                default:
                    if let scan = model.scan(id) {
                        ScanResultView(scan: scan)
                    } else {
                        ContentUnavailableView("Room not found", systemImage: "viewfinder", description: Text("It may have been replaced by a newer one."))
                    }
                }
            }
        }
        .onChange(of: photoPicks) { _, picks in load(picks) }
        .fullScreenCover(item: $viewing) { PictureViewer(set: $0) }
    }

    // MARK: 1. Your room

    private var roomStep: some View {
        StepCard(n: 1, title: "Your room", text: "Show us the kitchen so we can plan the cabinets.", done: roomDone, next: next == 1) {
            VStack(alignment: .leading, spacing: Space.m) {
                madeSoFar

                if RoomCapture.isSupported {
                    Button { model.openRoomScan(several: false) } label: {
                        ActionLabel(title: b.room == nil ? "Scan the room" : "Scan it again", systemImage: "viewfinder")
                    }
                    .actionStyle(primary: next == 1)
                    NavigationLink(value: "sizes") { ActionLabel(title: "Type the sizes instead", systemImage: "ruler") }
                        .secondaryActionStyle()
                } else {
                    NavigationLink(value: "sizes") {
                        ActionLabel(title: b.room == nil ? "Type my kitchen's sizes" : "Change the sizes", systemImage: "ruler")
                    }
                    .actionStyle(primary: next == 1)
                }
                Text(RoomCapture.isSupported
                     ? "About two minutes. You get new cabinets on your walls in 3D, with a price."
                     : "Pick the shape, set each wall. You get new cabinets on your walls in 3D, with a price.")
                    .font(.footnote).foregroundStyle(Brand.stone)
                    .fixedSize(horizontal: false, vertical: true)

                PhotosPicker(selection: $photoPicks, maxSelectionCount: 6, matching: .images) {
                    ActionLabel(title: "Add photos of the room", systemImage: "photo.on.rectangle")
                }
                .secondaryActionStyle()
                otherWays

                Button { model.showSampleScan() } label: {
                    Label("Not sure? See an example kitchen", systemImage: "cube")
                        .font(.subheadline.weight(.semibold))
                        .frame(minHeight: 44)
                }
            }
        }
    }

    /// The tools that are handy for some people, one tap away instead of on every screen
    private var otherWays: some View {
        Menu {
            if Tools.arSupported {
                Button { model.openMeasure() } label: { Label("Measure a wall with the camera", systemImage: "ruler") }
            }
            if Tools.docScanSupported {
                Button { model.openDrawings() } label: { Label("Scan a paper plan or sketch", systemImage: "doc.viewfinder") }
            }
            if RoomCapture.supportsSeveral {
                Button { model.openRoomScan(several: true) } label: { Label("Scan several rooms in one walk", systemImage: "square.on.square") }
            }
        } label: {
            ActionLabel(title: "More ways to show us", systemImage: "ellipsis.circle")
        }
        .secondaryActionStyle()
        .disabled(!Tools.arSupported && !Tools.docScanSupported)
    }

    /// What's already here for step 1: the 3D plan, pictures, measured lengths, earlier rooms
    @ViewBuilder
    private var madeSoFar: some View {
        @Bindable var model = model
        if b.room != nil {
            Button {
                if let id = b.scanID, model.scan(id) != nil { model.planPath = [id] }
            } label: {
                HStack(spacing: Space.m) {
                    Image(systemName: "cube.transparent").font(.title3).foregroundStyle(Brand.brass).frame(width: 32)
                        .accessibilityHidden(true)
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Your kitchen plan").font(.headline).foregroundStyle(Brand.ivory)
                        if let line = b.roomLines.first(where: { $0.hasPrefix("New cabinets:") }) ?? b.roomLines.first {
                            Text(line.replacingOccurrences(of: "New cabinets: ", with: ""))
                                .font(.footnote).foregroundStyle(Brand.stone)
                                .lineLimit(2).multilineTextAlignment(.leading)
                        }
                    }
                    Spacer(minLength: Space.s)
                    Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(Brand.stone)
                        .accessibilityHidden(true)
                }
                .padding(Space.m)
                .background(Brand.raised, in: RoundedRectangle(cornerRadius: Radius.chip, style: .continuous))
            }
            .buttonStyle(PressableStyle(scale: 0.99))
        }
        if !b.items.isEmpty {
            ScrollView(.horizontal) {
                HStack(spacing: Space.m) {
                    ForEach(b.items) { a in
                        Thumb(attachment: a, open: { open(a) }) {
                            withAnimation(Motion.ui(reduceMotion)) { remove(a) }
                        }
                    }
                }
                .padding(.vertical, Space.xs)
            }
            .scrollIndicators(.hidden)
            .scrollClipDisabled()
        }
        if !b.lengths.isEmpty {
            VStack(spacing: 0) {
                ForEach($model.basket.lengths) { $l in
                    HStack(spacing: Space.m) {
                        TextField("Name it (sink wall, window...)", text: $l.name).font(.subheadline)
                        Text(model.unit.forText.length(l.meters)).font(.subheadline.weight(.semibold)).monospacedDigit()
                            .foregroundStyle(Brand.ivory)
                        Button {
                            let id = l.id
                            withAnimation(Motion.ui(reduceMotion)) { model.basket.lengths.removeAll { $0.id == id } }
                        } label: {
                            Image(systemName: "xmark.circle.fill").foregroundStyle(Brand.stone)
                                .frame(width: 44, height: 44)
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel("Remove this length")
                    }
                }
            }
        }
        // Earlier rooms, when there is more than the one in the plan
        let others = model.scans.filter { $0.id != b.scanID }
        if !others.isEmpty {
            DisclosureGroup {
                VStack(spacing: 0) {
                    ForEach(others) { s in
                        NavigationLink(value: s.id) {
                            HStack {
                                Text(s.typed != nil ? "Kitchen from typed sizes" : "Scanned room, \(s.room.walls.count) walls")
                                    .font(.subheadline).foregroundStyle(Brand.ivory)
                                Spacer()
                                Text(s.date.formatted(date: .abbreviated, time: .omitted)).font(.footnote).foregroundStyle(Brand.stone)
                            }
                            .frame(minHeight: 44)
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                    }
                }
            } label: {
                Text("Rooms you made before").font(.subheadline.weight(.semibold)).foregroundStyle(Brand.ivory)
            }
            .tint(Brand.brass)
        }
    }

    // MARK: 2. Your colors

    private var colorsStep: some View {
        StepCard(n: 2, title: "Your colors", text: "Pick a few you like. We bring the real samples to your home.", done: colorsDone, next: next == 2) {
            VStack(alignment: .leading, spacing: Space.m) {
                if !b.picks.isEmpty {
                    VStack(spacing: 0) {
                        ForEach(b.picks, id: \.self) { line in
                            HStack(spacing: Space.m) {
                                Image(systemName: line.hasPrefix("Countertop") ? "square.fill.on.square" : "swatchpalette")
                                    .foregroundStyle(Brand.brass).frame(width: 24)
                                    .accessibilityHidden(true)
                                // The supplier's code goes to the office, not on the client's screen
                                Text(line.replacingOccurrences(of: #"\s*\([^)]*\)$"#, with: "", options: .regularExpression))
                                    .font(.subheadline).foregroundStyle(Brand.ivory)
                                    .fixedSize(horizontal: false, vertical: true)
                                Spacer(minLength: Space.s)
                                Button { model.togglePick(line) } label: {
                                    Image(systemName: "xmark.circle.fill").foregroundStyle(Brand.stone)
                                        .frame(width: 44, height: 44)
                                }
                                .buttonStyle(.plain)
                                .accessibilityLabel("Take \(line) out")
                            }
                        }
                    }
                }
                Button { model.tab = .colors } label: {
                    ActionLabel(title: b.picks.isEmpty ? "Pick colors" : "Pick more colors", systemImage: "swatchpalette")
                }
                .actionStyle(primary: next == 2)
                Button { model.showColorMatch = true } label: {
                    ActionLabel(title: "Match a color from a photo", systemImage: "eyedropper.halffull")
                }
                .secondaryActionStyle()
                if Tools.arSupported {
                    Button { model.openCabinets() } label: {
                        ActionLabel(title: "See cabinets in my room", systemImage: "cube.transparent")
                    }
                    .secondaryActionStyle()
                }
            }
        }
    }

    // MARK: 3. Send it to us

    private var sendStep: some View {
        StepCard(n: 3, title: "Send it to us", text: "We reply within 24 hours and book a free visit at your home.", done: justSent, next: next == 3) {
            VStack(alignment: .leading, spacing: Space.m) {
                NavigationLink(value: "send") {
                    ActionLabel(title: "Send to Green Cabinets", systemImage: "paperplane")
                }
                .actionStyle(primary: next == 3)
                if !b.isEmpty || model.sentBasket != nil {
                    NavigationLink(value: "board") {
                        Label("Save or print it all on one page", systemImage: "printer")
                            .font(.subheadline.weight(.semibold))
                            .frame(minHeight: 44)
                    }
                }
                HStack(spacing: Space.l) {
                    Text("Rather talk?").font(.subheadline).foregroundStyle(Brand.stone)
                    Button("Text us") { model.textUs() }
                    Button("Email us") { EmailUs.open() }
                }
                .font(.subheadline.weight(.semibold))
                .frame(minHeight: 44)
            }
        }
    }

    // MARK: Pictures

    private func open(_ a: Attachment) {
        let items = b.items
        let imgs = items.compactMap { UIImage(data: $0.jpeg) }
        if let i = items.firstIndex(where: { $0.id == a.id }), imgs.count == items.count {
            viewing = PictureSet(images: imgs, titles: items.map(\.title), index: i)
        }
    }

    private func remove(_ a: Attachment) {
        model.basket.items.removeAll { $0.id == a.id }
        if !model.basket.items.contains(where: { $0.kind == .scan }) {
            model.basket.room = nil
            model.basket.roomLines = []
            model.basket.scanID = nil
        }
    }

    private func load(_ picks: [PhotosPickerItem]) {
        guard !picks.isEmpty else { return }
        Task {
            var images: [UIImage] = []
            for p in picks {
                if let d = try? await p.loadTransferable(type: Data.self), let img = UIImage(data: d) { images.append(img) }
            }
            await MainActor.run {
                model.add(images: images, kind: .photo, title: "Photo")
                photoPicks = []
            }
        }
    }
}

// MARK: - Step card

/// One step: its number (a check once done), what it is in one line, and its actions.
/// The next step to do has a brass number and a brass edge.
private struct StepCard<Content: View>: View {
    let n: Int
    let title: String
    let text: String
    let done: Bool
    let next: Bool
    @ViewBuilder let content: Content

    var body: some View {
        VStack(alignment: .leading, spacing: Space.l) {
            HStack(alignment: .top, spacing: Space.m) {
                ZStack {
                    Circle().fill(done || next ? Brand.brass : Color.clear)
                    Circle().strokeBorder(done || next ? Color.clear : Brand.stone.opacity(0.6), lineWidth: 1.5)
                    if done {
                        Image(systemName: "checkmark").font(.subheadline.weight(.bold)).foregroundStyle(Brand.ink)
                            .transition(.scale(scale: 0.9).combined(with: .opacity))
                    } else {
                        Text("\(n)").font(.headline).foregroundStyle(next ? Brand.ink : Brand.ivory)
                    }
                }
                .frame(width: 36, height: 36)
                .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 2) {
                    Text(title).cardTitle()
                    Text(text).secondaryText().fixedSize(horizontal: false, vertical: true)
                }
            }
            .accessibilityElement(children: .combine)
            .accessibilityLabel("Step \(n) of 3. \(title). \(text)")
            .accessibilityValue(done ? "Done" : (next ? "Next" : ""))
            .accessibilityAddTraits(.isHeader)
            content
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .card()
        .overlay(RoundedRectangle(cornerRadius: Radius.card, style: .continuous).strokeBorder(Brand.brass.opacity(next ? 0.7 : 0), lineWidth: 1.5))
    }
}

/// One picture in My kitchen: tap to see it large, the x takes it out.
struct Thumb: View {
    let attachment: Attachment
    let open: () -> Void
    let remove: () -> Void

    var body: some View {
        ZStack(alignment: .topTrailing) {
            if let img = UIImage(data: attachment.jpeg) {
                Image(uiImage: img).resizable().scaledToFill()
                    .frame(width: 96, height: 96)
                    .clipShape(RoundedRectangle(cornerRadius: Radius.chip, style: .continuous))
                    .contentShape(RoundedRectangle(cornerRadius: Radius.chip, style: .continuous))
                    .onTapGesture(perform: open)
                    .accessibilityAddTraits(.isButton)
                    .accessibilityHint("Opens it full screen, to save, print or share")
                    .contextMenu {
                        Button(action: open) { Label("Open", systemImage: "arrow.up.left.and.arrow.down.right") }
                        ShareLink(item: Image(uiImage: img), preview: SharePreview(attachment.title, image: Image(uiImage: img)))
                        Button(role: .destructive, action: remove) { Label("Remove", systemImage: "trash") }
                    } preview: {
                        Image(uiImage: img).resizable().aspectRatio(contentMode: .fit).frame(width: 340)
                    }
                    .accessibilityLabel(attachment.title)
            }
            Button(action: remove) {
                Image(systemName: "xmark")
                    .font(.caption.weight(.bold))
                    .foregroundStyle(Brand.ivory)
                    .frame(width: 26, height: 26)
                    .background(.black.opacity(0.7), in: Circle())
                    .frame(width: 44, height: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .offset(x: 10, y: -10)
            .accessibilityLabel("Remove \(attachment.title)")
        }
        .padding(.top, 10)
        .padding(.trailing, 10)
    }
}

extension View {
    /// Brass when it's the one thing to do next, glass otherwise.
    @ViewBuilder
    func actionStyle(primary: Bool) -> some View {
        if primary { primaryActionStyle() } else { secondaryActionStyle() }
    }
}
