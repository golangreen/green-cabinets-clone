import SwiftUI

/// Step 2: reading the plans (honest progress), then "Here is what we found". Every way reading can end is said
/// plainly: busy, failed, stopped by the app closing, read only in part, or finished while the person typed sizes.
/// The website's CheckStep.
struct CheckStepView: View {
    let session: PlansSession

    private var flow: PlanFlow { session.flow }

    var body: some View {
        if session.isReading && !session.inBackground {
            ReadingView(session: session)
        } else if flow.spec.areas.isEmpty && flow.readStatus == .failed {
            ReadErrorView(session: session)
        } else if flow.spec.areas.isEmpty && flow.readStatus == .stopped {
            ReadStoppedView(session: session)
        } else {
            FoundListView(session: session)
        }
    }
}

// MARK: - Reading

private struct ReadingView: View {
    let session: PlansSession

    var body: some View {
        let pct = Int((max(0.02, min(1, session.fraction)) * 100).rounded())
        VStack(alignment: .leading, spacing: Space.xl) {
            SectionHeader(eyebrow: "Step 2", title: "Reading your plans",
                          subtitle: "We look for every cabinet, vanity and closet, and measure them. Detailed plans can take a few minutes. You can keep this open while we work.")
            VStack(alignment: .leading, spacing: Space.m) {
                Text(session.message.isEmpty ? "Getting started" : session.message)
                    .font(.body.weight(.medium)).foregroundStyle(Brand.ivory).fixedSize(horizontal: false, vertical: true)
                ProgressView(value: Double(pct), total: 100).tint(Brand.brass)
                    .accessibilityLabel("Reading your plans").accessibilityValue("\(pct) percent")
                TimelineView(.periodic(from: .now, by: 1)) { ctx in
                    let secs = session.readStartedAt.map { max(0, Int(ctx.date.timeIntervalSince($0))) } ?? 0
                    VStack(alignment: .leading, spacing: Space.l) {
                        HStack {
                            Text("\(pct)%").font(.footnote).foregroundStyle(Brand.stone)
                            Spacer()
                            if secs >= 5 {
                                Text("Working for \(secs < 60 ? "\(secs) s" : "\(secs / 60) min \(secs % 60) s")")
                                    .font(.footnote).foregroundStyle(Brand.stone).accessibilityHidden(true)
                            }
                        }
                        if Double(secs) >= PlansSession.offerTypingAfter { offer }
                    }
                }
                Thumbs(session: session)
            }
            .card()
            Button { session.cancelReading() } label: { ActionLabel(title: "Cancel") }.secondaryActionStyle()
        }
    }

    private var offer: some View {
        VStack(alignment: .leading, spacing: Space.s) {
            Text("This is taking a while.").font(.body.weight(.semibold)).foregroundStyle(Brand.ivory)
            Text("You can type your sizes now. We keep reading, and tell you what we found.")
                .font(.subheadline).foregroundStyle(Brand.ivory.opacity(0.75)).fixedSize(horizontal: false, vertical: true)
            Button { session.openAddRoom(.whileReading, title: "What are we pricing?", askProject: true) } label: {
                ActionLabel(title: "Type your sizes while we read", systemImage: "ruler")
            }
            .primaryActionStyle()
        }
        .padding(Space.l)
        .background(Brand.brass.opacity(0.07), in: RoundedRectangle(cornerRadius: Radius.chip + 4, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: Radius.chip + 4, style: .continuous).strokeBorder(Brand.brass.opacity(0.4)))
    }
}

/// The first pages, as small pictures.
private struct Thumbs: View {
    let session: PlansSession

    var body: some View {
        let pages = session.flow.files.pages()
        if !pages.isEmpty {
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: Space.s), count: 3), spacing: Space.s) {
                ForEach(Array(pages.prefix(9)), id: \.self) { p in
                    PageThumb(store: session.flow.files, page: p)
                }
            }
            if pages.count > 9 {
                Text("+\(pages.count - 9) more").font(.footnote).foregroundStyle(Brand.stone)
            }
        }
    }
}

struct PageThumb: View {
    let store: PlanFileStore
    let page: PlanPageRef
    @State private var image: UIImage?

    var body: some View {
        Color(red: 0.96, green: 0.95, blue: 0.92)
            .aspectRatio(1, contentMode: .fit)
            .overlay {
                if let image { Image(uiImage: image).resizable().scaledToFit() }
            }
            .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 8, style: .continuous).strokeBorder(Brand.line))
            .accessibilityLabel("Page \(page.page + 1) of \(page.fileName)")
            .task {
                let s = store, p = page
                let data = await Task.detached { s.thumb(p) }.value
                image = UIImage(data: data)
            }
    }
}

// MARK: - Error and stopped

/// The reader's words for a failed read, without repeating the heading ("We could not read these plans").
func planReadFailWords(_ error: String?) -> String {
    let fallback = "This happens with some scans and very large sets."
    guard let error, !error.isEmpty else { return fallback }
    var rest = error
    if let r = rest.range(of: #"^we could not read these plans( this time)?\.\s*"#, options: [.regularExpression, .caseInsensitive]) {
        rest.removeSubrange(r)
    }
    rest = rest.trimmingCharacters(in: .whitespaces)
    if rest.isEmpty { return fallback }
    if rest.lowercased().hasPrefix("that happens") { rest = "This happens" + rest.dropFirst("that happens".count) }
    return rest
}

private struct ReadErrorView: View {
    let session: PlansSession
    private var flow: PlanFlow { session.flow }

    var body: some View {
        let busy = flow.readError?.code == "busy"
        let hasFiles = !flow.planFiles.isEmpty
        let body = busy
            ? "Type a few sizes instead. It takes about a minute. Or send your plans as they are and we price them by hand."
            : "\(planReadFailWords(flow.readError?.words)) Typing a few sizes takes about a minute\(hasFiles ? ", and your plans still come with your request" : "")."
        VStack(alignment: .leading, spacing: Space.xl) {
            SectionHeader(eyebrow: "Step 2", title: busy ? "Our plan reader is busy" : "We could not read these plans")
            VStack(alignment: .leading, spacing: Space.l) {
                Text(body).bodyText().fixedSize(horizontal: false, vertical: true)
                Button { session.openAddRoom(.instead, askProject: true) } label: { ActionLabel(title: "Type your sizes instead", systemImage: "ruler") }
                    .primaryActionStyle()
                if hasFiles && session.readerOn {
                    Button { session.startReading() } label: { ActionLabel(title: "Try again") }.secondaryActionStyle()
                }
                if hasFiles { SendAsTheyAreRow(session: session) }
            }
            .card()
        }
    }
}

private struct ReadStoppedView: View {
    let session: PlansSession

    var body: some View {
        let canRead = !session.flow.planFiles.isEmpty && session.readerOn
        VStack(alignment: .leading, spacing: Space.xl) {
            SectionHeader(eyebrow: "Step 2", title: "Reading stopped",
                          subtitle: "The app closed before we finished reading your plans. Read again?")
            VStack(spacing: Space.m) {
                if canRead {
                    Button { session.startReading() } label: { ActionLabel(title: "Read again", systemImage: "arrow.clockwise") }.primaryActionStyle()
                    Button { session.openAddRoom(.instead, askProject: true) } label: { ActionLabel(title: "Type your sizes instead", systemImage: "ruler") }
                        .secondaryActionStyle()
                } else {
                    Button { session.openAddRoom(.instead, askProject: true) } label: { ActionLabel(title: "Type your sizes instead", systemImage: "ruler") }
                        .primaryActionStyle()
                }
            }
            .card()
        }
    }
}

// MARK: - Found

private struct FoundListView: View {
    let session: PlansSession
    @State private var removing: Area?
    private var flow: PlanFlow { session.flow }

    var body: some View {
        let areas = flow.spec.areas
        let empty = areas.isEmpty
        let fromPlans = flow.roomSource == .upload
        let nothingFound = empty && fromPlans && flow.readStatus == .done
        let filesHere = !flow.planFiles.isEmpty
        let tags = session.tags(areas)
        let typeUnanswered = flow.spec.projectType == nil
        let canGo = flow.canReach(.materials) && !typeUnanswered

        VStack(alignment: .leading, spacing: Space.xl) {
            SectionHeader(
                eyebrow: "Step 2",
                title: empty ? (nothingFound ? "We did not find cabinets yet" : "Add your rooms") : fromPlans ? "Here is what we found" : "Your rooms",
                subtitle: lede(empty: empty, nothingFound: nothingFound, fromPlans: fromPlans, filesHere: filesHere))

            notices

            // Not answered yet: asked above the rooms. Answered: below them, to change.
            if typeUnanswered && !empty { ProjectTypeChoice(flow: flow) }

            VStack(spacing: Space.l) {
                ForEach(areas) { area in
                    RoomCard(session: session, area: area, tag: tags[area.id] ?? "",
                             onEdit: { session.newAreaID = nil; session.editingAreaID = area.id },
                             onRemove: { removing = area })
                }
            }

            Button { session.openAddRoom(.normal, title: fromPlans ? "What did we miss?" : "What are we pricing?", askProject: empty) } label: {
                HStack(spacing: Space.s) {
                    Image(systemName: "plus").foregroundStyle(Brand.brass)
                    Text(empty ? "Add a room" : fromPlans ? "Add something we missed" : "Add another room").font(.body)
                        .foregroundStyle(Brand.ivory.opacity(0.9))
                }
                .frame(maxWidth: .infinity, minHeight: 64)
                .overlay(RoundedRectangle(cornerRadius: Radius.card, style: .continuous)
                    .strokeBorder(Brand.stone.opacity(0.5), style: StrokeStyle(lineWidth: 1, dash: [5, 4])))
                .contentShape(Rectangle())
            }
            .buttonStyle(PressableStyle())

            if empty && filesHere { SendAsTheyAreRow(session: session) }

            if empty && typeUnanswered { ProjectTypeChoice(flow: flow) }
            if !empty && !typeUnanswered { ProjectTypeChoice(flow: flow) }

            VStack(spacing: Space.m) {
                if !empty && typeUnanswered {
                    Text("First tell us: home or business?").font(.subheadline).foregroundStyle(Brand.stone).accessibilityAddTraits(.updatesFrequently)
                }
                Button { flow.goTo(.materials) } label: { ActionLabel(title: "Choose materials", systemImage: "arrow.right") }
                    .primaryActionStyle()
                    .disabled(!canGo)
                Button { flow.goTo(.plans) } label: { ActionLabel(title: "Back", systemImage: "chevron.left") }.secondaryActionStyle()
            }
        }
        .confirmationDialog(removing.map { "Remove \($0.name)?" } ?? "Remove this room?", isPresented: Binding(get: { removing != nil }, set: { if !$0 { removing = nil } }),
                            titleVisibility: .visible) {
            Button("Remove", role: .destructive) {
                if let r = removing { session.removeRoom(r.id) }
                removing = nil
            }
            Button("Keep it", role: .cancel) { removing = nil }
        }
    }

    private func lede(empty: Bool, nothingFound: Bool, fromPlans: Bool, filesHere: Bool) -> String {
        if empty {
            if nothingFound {
                return "Your plans may not show the cabinets, or they were hard to read. Add the rooms you want priced and type a few sizes.\(filesHere ? " Your plans still come with your request." : "")"
            }
            if !session.readerOn && filesHere {
                return "Tell us your rooms and sizes. We check every size against your plans before your final price, and your plans come with your request."
            }
            return "Tell us what you want built. Pick a room and type a few sizes."
        }
        return fromPlans ? "Please look it over. Fix any size with Edit sizes, and add anything we missed." : "Add every room you want priced. You can change sizes any time."
    }

    @ViewBuilder private var notices: some View {
        VStack(spacing: Space.m) {
            if session.isReading && session.inBackground {
                HStack(spacing: Space.m) {
                    ProgressView().tint(Brand.brass)
                    Text("Still reading your plans (\(Int((session.fraction * 100).rounded()))%). Keep typing; we will tell you what we find.")
                        .font(.subheadline).foregroundStyle(Brand.ivory.opacity(0.85)).fixedSize(horizontal: false, vertical: true)
                }
                .frame(maxWidth: .infinity, alignment: .leading).card(padding: Space.m)
            }
            if let p = session.pending {
                let names = p.read.areas.map(\.name).filter { !$0.isEmpty }
                VStack(alignment: .leading, spacing: Space.s) {
                    Text("We finished reading your plans.").font(.body.weight(.semibold)).foregroundStyle(Brand.ivory)
                    Text(names.isEmpty
                         ? "We did not find anything more to add. Your sizes are all set."
                         : "We found \(names.count == 1 ? "1 item" : "\(names.count) items"): \(names.prefix(6).joined(separator: ", "))\(names.count > 6 ? " and more" : ""). Add them to your list?")
                        .font(.subheadline).foregroundStyle(Brand.ivory.opacity(0.8)).fixedSize(horizontal: false, vertical: true)
                    ActionRow {
                        if !names.isEmpty {
                            Button { session.acceptPending() } label: { ActionLabel(title: "Add them") }.secondaryActionStyle()
                        }
                        Button { session.dismissPending() } label: { ActionLabel(title: names.isEmpty ? "OK" : "No thanks") }.secondaryActionStyle()
                    }
                }
                .padding(Space.l)
                .background(Brand.brass.opacity(0.07), in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: Radius.card, style: .continuous).strokeBorder(Brand.brass.opacity(0.4)))
            }
            if session.backgroundError != nil {
                VStack(alignment: .leading, spacing: Space.s) {
                    Text("We could not finish reading your plans. Your sizes are saved\(flow.planFiles.isEmpty ? "" : ", and your plans still come with your request").")
                        .font(.subheadline).foregroundStyle(Brand.ivory.opacity(0.85)).fixedSize(horizontal: false, vertical: true)
                    Button("OK") { session.dismissPending() }.secondaryActionStyle()
                }
                .card(padding: Space.m)
            }
            if let info = flow.readInfo, info.read < info.total {
                Text("We read \(info.read) of your \(info.total) pages. We will look at the rest by hand.")
                    .font(.subheadline).foregroundStyle(Brand.ivory.opacity(0.85)).fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, alignment: .leading).card(padding: Space.m)
            }
        }
    }
}

// MARK: - A room

private struct RoomCard: View {
    let session: PlansSession
    let area: Area
    let tag: String
    let onEdit: () -> Void
    let onRemove: () -> Void
    @State private var crop: UIImage?

    private var needsCheck: Bool {
        (area.check ?? "").isEmpty == false || (area.confidence.map { $0 < 0.6 } ?? false)
    }

    var body: some View {
        let d = session.describe(area)
        let note = needsCheck ? (d.check ?? PlanDescribed.Note(lead: "Please check this size.", rest: "")) : nil
        VStack(alignment: .leading, spacing: 0) {
            if let crop {
                Image(uiImage: crop).resizable().scaledToFit()
                    .frame(maxWidth: .infinity).frame(maxHeight: 220)
                    .background(Color.white)
                    .accessibilityLabel("Where we found the \(area.name.lowercased()) on your plan")
            }
            VStack(alignment: .leading, spacing: Space.m) {
                HStack(alignment: .top, spacing: Space.m) {
                    Image(systemName: planKindSymbol(area.kind)).font(.body.weight(.medium)).foregroundStyle(Brand.brass)
                        .frame(width: 40, height: 40).background(Brand.brass.opacity(0.12), in: Circle()).accessibilityHidden(true)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(area.name).cardTitle().fixedSize(horizontal: false, vertical: true).accessibilityAddTraits(.isHeader)
                        if area.sources?.isEmpty == false {
                            Text("Marked \(tag) on your plan").font(.caption.weight(.semibold)).tracking(1).textCase(.uppercase).foregroundStyle(Brand.brass)
                        }
                    }
                }
                Text(d.summary).bodyText().fixedSize(horizontal: false, vertical: true)
                if let note { CheckNote(lead: note.lead, rest: note.rest) }
                ActionRow {
                    Button(action: onEdit) { ActionLabel(title: "Edit sizes", systemImage: "pencil") }.secondaryActionStyle()
                    Button(role: .destructive, action: onRemove) { ActionLabel(title: "Remove", systemImage: "trash") }
                        .secondaryActionStyle().tint(Brand.error)
                }
            }
            .padding(Space.l)
        }
        .background(Brand.surface, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
        .clipShape(RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: Radius.card, style: .continuous).strokeBorder(needsCheck ? Brand.brass.opacity(0.5) : Brand.line))
        .accessibilityElement(children: .contain)
        .task(id: cropKey) { await loadCrop() }
    }

    private var cropKey: String {
        guard let s = area.sources?.first else { return "" }
        return "\(s.page):\(s.box.map { String($0) }.joined(separator: ","))"
    }

    private func loadCrop() async {
        guard let src = area.sources?.first else { crop = nil; return }
        let store = session.flow.files
        let ref = store.pages().first { $0.index == src.page }
        guard let ref else { crop = nil; return }
        let jpeg: Data? = await Task.detached { try? store.jpeg(ref, longSide: 1600, quality: 0.85).data }.value
        guard let jpeg else { return }
        do {
            let out = try await PlanPanel.shared.cropArea(jpeg: jpeg, box: src.box, options: PlanPanel.CropOptions(maxSide: 960))
            crop = UIImage(data: out)
        } catch {
            crop = nil
        }
    }
}
