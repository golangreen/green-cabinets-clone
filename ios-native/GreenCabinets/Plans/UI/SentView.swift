import SwiftUI

// Price my plans, after sending: thanks, what happens next, and the rooms as they were sent (the website's SentScreen).
// One brass button: Open my design. AI photos come quietly, only with the person's OK, and never show a failure.

/// The pictures on the Sent screen: a 3D still per room, and an AI photo when one is made.
@Observable @MainActor
final class SentPictures {
    enum Photo { case waiting, done(URL), failed }
    var stills: [String: UIImage] = [:]
    var photos: [String: Photo] = [:]
    @ObservationIgnored private var started = false

    /// The most rooms that get a photo, and how many are asked for at once.
    static let photoRooms = 8
    static let photosAtOnce = 2


    @ObservationIgnored private var queue: [Area] = []

    static func doneKey(_ id: String, _ area: String) -> String { "plans.renderDone.\(id).\(area)" }

    func start(session: PlansSession, info: SentInfo) async {
        guard !started else { return }
        started = true
        let flow = session.flow
        let areas = flow.spec.areas
        async let stills: Void = loadStills(flow: flow, areas: areas)
        if flow.consentAI {
            // a room is marked done only after its render ends (picture or a real failure), so a run that was cut off resumes
            let todo = areas.prefix(Self.photoRooms).filter { !UserDefaults.standard.bool(forKey: Self.doneKey(info.id, $0.id)) }
            await renderPhotos(session: session, info: info, areas: Array(todo))
        }
        await stills
    }

    private func loadStills(flow: PlanFlow, areas: [Area]) async {
        struct Args: Encodable { var spec: ProjectSpec; var area: Area }
        for area in areas {
            let materials: Materials = (try? flow.engine.call("materials", Args(spec: flow.spec, area: area))) ?? flow.spec.materials
            guard let shots = try? await PlanPanel.shared.roomStills(area, materials, width: 800, height: 500),
                  let image = UIImage(data: shots.angle) else { continue }
            stills[area.id] = image
        }
    }

    private func renderPhotos(session: PlansSession, info: SentInfo, areas: [Area]) async {
        for a in areas { photos[a.id] = .waiting }
        queue = areas
        await withTaskGroup(of: Void.self) { group in
            for _ in 0..<Self.photosAtOnce {
                group.addTask { [weak self] in
                    while let area = await self?.take() {
                        var result: RenderResult?
                        var cancelled = false
                        do throws(PlanError) {
                            result = try await session.api.renderPhoto(id: info.id, viewToken: info.viewToken, areaId: area.id, view: .angle)
                        } catch {
                            cancelled = Task.isCancelled || error.code == "stopped"
                        }
                        if cancelled { return }
                        await self?.finish(info.id, area.id, result)
                    }
                }
            }
        }
    }

    private func take() -> Area? { queue.isEmpty ? nil : queue.removeFirst() }

    private func finish(_ sentID: String, _ id: String, _ result: RenderResult?) {
        UserDefaults.standard.set(true, forKey: Self.doneKey(sentID, id))
        if let result, let url = URL(string: result.url) { photos[id] = .done(url) } else { photos[id] = .failed }
    }
}

struct SentView: View {
    let session: PlansSession
    let info: SentInfo
    @State private var pictures = SentPictures()

    private var flow: PlanFlow { session.flow }
    private var handOnly: Bool { flow.isHandOnly }
    private var email: String { flow.contact.email.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var firstName: String { flow.contact.name.split(separator: " ").first.map(String.init) ?? "" }

    private var designURL: URL? {
        URL(string: "https://greencabinetsny.com" + SendRules.customerPageURL(id: info.id, viewToken: info.viewToken))
    }

    private var anyPhoto: Bool { pictures.photos.values.contains { if case .done = $0 { return true } else { return false } } }
    private var somePending: Bool { pictures.photos.values.contains { if case .done = $0 { return false } else { return true } } }

    var body: some View {
        VStack(alignment: .leading, spacing: Space.xl) {
            SectionHeader(eyebrow: "Sent", title: firstName.isEmpty ? "Thank you. Your design is with us." : "Thank you, \(firstName). Your design is with us.")

            VStack(alignment: .leading, spacing: Space.l) {
                Row(symbol: "envelope", title: info.emailed ? "Check your email." : "Your price comes by email.",
                    detail: info.emailed
                        ? (email.isEmpty ? "We sent a copy of your design to your email." : "We sent a copy of your design to \(email).")
                        : (email.isEmpty ? "Keep the link below to see your design now." : "We will write to \(email). Keep the link below to see your design now."))
                Row(symbol: "calendar.badge.clock", title: nextTitle, detail: nextDetail)
                if designURL != nil {
                    VStack(alignment: .leading, spacing: Space.s) {
                        Button { if let u = designURL { Tools.openWeb(u) } } label: { ActionLabel(title: "Open my design", systemImage: "arrow.right") }
                            .primaryActionStyle()
                        Text(info.emailed ? "Keep this link. It is private to you, and it is in your email too." : "Keep this link. It is private to you.")
                            .font(.footnote).foregroundStyle(Brand.stone).fixedSize(horizontal: false, vertical: true)
                    }
                }
            }
            .card()

            if !flow.spec.areas.isEmpty {
                VStack(alignment: .leading, spacing: Space.m) {
                    Text("What you sent").font(.title3.weight(.semibold)).foregroundStyle(Brand.ivory)
                    ForEach(flow.spec.areas) { area in SentRoom(area: area, still: pictures.stills[area.id], photo: pictures.photos[area.id]) }
                    if anyPhoto {
                        Text("Photo looks are made by Google's AI from your 3D view. The 3D view shows your exact materials.\(somePending ? " A photo version may follow by email." : "")")
                            .font(.footnote).foregroundStyle(Brand.stone).fixedSize(horizontal: false, vertical: true)
                    }
                }
            }

            Button { flow.startOver() } label: { ActionLabel(title: "Price another project", systemImage: "plus") }
                .secondaryActionStyle()
        }
        .task { await pictures.start(session: session, info: info) }
    }

    private var nextTitle: String {
        if handOnly { return "We price your plans by hand." }
        if session.priceHand != nil { return "We price this project by hand." }
        return "Your final price comes within 1 business day."
    }

    private var nextDetail: String {
        if handOnly { return "Your price comes within 1 business day." }
        if let reason = session.priceHand { return "\(reason) Your price comes within 1 business day." }
        return "We check every size and material by hand first."
    }

    private struct Row: View {
        let symbol: String
        let title: String
        let detail: String
        var body: some View {
            HStack(alignment: .top, spacing: Space.m) {
                Image(systemName: symbol).font(.body).foregroundStyle(Brand.brass)
                    .frame(width: 40, height: 40).background(Brand.brass.opacity(0.12), in: Circle())
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 2) {
                    Text(title).foregroundStyle(Brand.ivory)
                    Text(detail).font(.subheadline).foregroundStyle(Brand.ivory.opacity(0.8))
                }
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .accessibilityElement(children: .combine)
        }
    }
}

private struct SentRoom: View {
    let area: Area
    let still: UIImage?
    let photo: SentPictures.Photo?

    var body: some View {
        var photoURL: URL?
        if case .done(let u) = photo { photoURL = u }
        return VStack(alignment: .leading, spacing: 0) {
            ZStack(alignment: .topLeading) {
                Color(red: 20 / 255, green: 18 / 255, blue: 16 / 255)
                if let still { Image(uiImage: still).resizable().scaledToFill() }
                if let photoURL {
                    // a photo that cannot load leaves the 3D picture showing
                    AsyncImage(url: photoURL) { phase in
                        if let image = phase.image { image.resizable().scaledToFill() }
                    }
                }
                Text(photoURL != nil ? "Photo look" : "Exact materials, 3D")
                    .font(.caption).foregroundStyle(Brand.ivory.opacity(0.85))
                    .padding(.horizontal, Space.m).padding(.vertical, Space.xs + 2)
                    .background(Brand.ink.opacity(0.8), in: Capsule())
                    .padding(Space.m)
            }
            .aspectRatio(16 / 10, contentMode: .fit)
            .clipped()
            Text(area.name).foregroundStyle(Brand.ivory).padding(Space.m).frame(maxWidth: .infinity, alignment: .leading)
        }
        .background(Brand.surface)
        .clipShape(RoundedRectangle(cornerRadius: Radius.photo, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: Radius.photo, style: .continuous).strokeBorder(Brand.line))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(photoURL != nil ? "Photo-like rendering of the \(area.name.lowercased())" : "3D view of the \(area.name.lowercased()) in the materials you picked")
    }
}
