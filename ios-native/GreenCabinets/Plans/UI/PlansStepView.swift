import SwiftUI
import UniformTypeIdentifiers

/// Step 1: add your plans (or type your sizes). The website's PlansStep.
struct PlansStepView: View {
    let session: PlansSession
    @State private var importing = false
    @State private var showCamera = false
    @State private var askConsent = false
    @State private var note: String?
    @State private var busyAdding = false

    private var flow: PlanFlow { session.flow }
    private var files: [PlanFile] { flow.planFiles }
    private var hasRooms: Bool { !flow.spec.areas.isEmpty }
    private var readerOn: Bool { session.readerOn }
    private var canTakePhoto: Bool { UIImagePickerController.isSourceTypeAvailable(.camera) }

    var body: some View {
        VStack(alignment: .leading, spacing: Space.xl) {
            SectionHeader(eyebrow: "Step 1", title: "Add your plans", subtitle: readerOn ? nil : session.words.readerOff)

            if session.isReading { readingBanner }

            if hasRooms { savedRooms }

            addCard

            if let note {
                Text(note).font(.subheadline).foregroundStyle(Brand.ivory.opacity(0.85)).fixedSize(horizontal: false, vertical: true)
                    .accessibilityAddTraits(.updatesFrequently)
            }

            if !files.isEmpty { fileList }

            VStack(alignment: .leading, spacing: Space.s) {
                ForEach(["Free, no obligation", "Takes a few minutes", "Your plans are private"], id: \.self) { t in
                    BulletRow(text: t)
                }
                Text(readerOn ? session.words.privacy : PlansSession.privacyNoAI)
                    .font(.footnote).foregroundStyle(Brand.stone).fixedSize(horizontal: false, vertical: true)
                    .padding(.top, Space.xs)
            }

            if !files.isEmpty {
                SendAsTheyAreRow(session: session)
            }

            nextButtons
        }
        .fileImporter(isPresented: $importing, allowedContentTypes: [.pdf, .jpeg, .png, .heic, .image], allowsMultipleSelection: true) { result in
            if case .success(let urls) = result { add(urls: urls) }
        }
        .fullScreenCover(isPresented: $showCamera) {
            CameraPicker { image in
                showCamera = false
                if let data = image?.jpegData(compressionQuality: 0.9) { add(jpegPages: [data], name: "Plan photo") }
            }
            .ignoresSafeArea()
        }
        .alert("Before we read your plans", isPresented: $askConsent) {
            Button("Read my plans") {
                flow.consentAI = true
                session.startReading()
            }
            Button("Not now", role: .cancel) {}
        } message: {
            Text(PlansSession.consentLine)
        }
    }

    // MARK: Pieces

    /// A read is still going: say so, and give a way back to it or a clean stop.
    private var readingBanner: some View {
        VStack(alignment: .leading, spacing: Space.m) {
            HStack(spacing: Space.m) {
                ProgressView().tint(Brand.brass)
                Text("Still reading your plans (\(Int((session.fraction * 100).rounded()))%).")
                    .font(.body).foregroundStyle(Brand.ivory).fixedSize(horizontal: false, vertical: true)
            }
            ActionRow {
                Button { flow.goTo(.check) } label: { ActionLabel(title: "See how it is going") }.secondaryActionStyle()
                Button { session.cancelReading() } label: { ActionLabel(title: "Stop reading") }.secondaryActionStyle()
            }
        }
        .padding(Space.l)
        .background(Brand.brass.opacity(0.06), in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: Radius.card, style: .continuous).strokeBorder(Brand.brass.opacity(0.4)))
    }

    private var savedRooms: some View {
        HStack(spacing: Space.m) {
            Text(flow.spec.areas.count == 1 ? "You have 1 room saved." : "You have \(flow.spec.areas.count) rooms saved.")
                .font(.body).foregroundStyle(Brand.ivory).fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
            Button { flow.goTo(.check) } label: { Text("Go back to your rooms").font(.subheadline.weight(.semibold)).multilineTextAlignment(.center) }
                .secondaryActionStyle()
        }
        .padding(Space.l)
        .background(Brand.brass.opacity(0.06), in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: Radius.card, style: .continuous).strokeBorder(Brand.brass.opacity(0.4)))
    }

    /// The buttons that add plans. With nothing added this is the main card; with files it is a row of buttons.
    private var addCard: some View {
        VStack(spacing: Space.l) {
            if files.isEmpty {
                Image(systemName: "doc.badge.plus").font(.system(size: 34, weight: .light)).foregroundStyle(Brand.brass)
                    .frame(width: 72, height: 72).background(Brand.brass.opacity(0.12), in: Circle()).accessibilityHidden(true)
                VStack(spacing: Space.xs) {
                    Text("Add your plans").font(.display(28, relativeTo: .title2)).foregroundStyle(Brand.ivory)
                    Text("PDF, JPG or PNG. Big sets are fine.").secondaryText()
                }
                .multilineTextAlignment(.center)
            }
            VStack(spacing: Space.m) {
                // One brass button: the next step. With no plans yet, that is adding them (or typing sizes when reading is off).
                if files.isEmpty && readerOn {
                    Button { importing = true } label: { ActionLabel(title: "Add plans", systemImage: "doc") }.primaryActionStyle()
                } else {
                    Button { importing = true } label: { ActionLabel(title: files.isEmpty ? "Add plans" : "Add more plans", systemImage: "doc") }
                        .secondaryActionStyle()
                }
                if Tools.docScanSupported {
                    Button { scan() } label: { ActionLabel(title: "Scan paper plans", systemImage: "doc.viewfinder") }.secondaryActionStyle()
                }
                if canTakePhoto {
                    Button { showCamera = true } label: { ActionLabel(title: "Take a photo", systemImage: "camera") }.secondaryActionStyle()
                }
            }
            .disabled(busyAdding)
        }
        .frame(maxWidth: .infinity)
        .padding(Space.l)
        .background(Color.white.opacity(0.02), in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: Radius.card, style: .continuous).strokeBorder(Brand.line, style: StrokeStyle(lineWidth: 1, dash: [5, 4])))
    }

    private var fileList: some View {
        VStack(spacing: 0) {
            ForEach(Array(files.enumerated()), id: \.element.id) { i, f in
                HStack(spacing: Space.m) {
                    Image(systemName: f.type == "application/pdf" ? "doc.text" : "photo").foregroundStyle(Brand.brass).frame(width: 28)
                        .accessibilityHidden(true)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(f.name).font(.body).foregroundStyle(Brand.ivory).lineLimit(2)
                        Text("\(f.type == "application/pdf" ? (f.pageCount == 1 ? "1 page" : "\(f.pageCount) pages") : "Photo") · \(Self.sizeWords(f.size))")
                            .font(.footnote).foregroundStyle(Brand.stone)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    Button { flow.removeFile(id: f.id) } label: {
                        Image(systemName: "xmark").font(.body.weight(.semibold)).foregroundStyle(Brand.ivory.opacity(0.7)).frame(width: 44, height: 44)
                    }
                    .buttonStyle(PressableStyle())
                    .accessibilityLabel("Remove \(f.name)")
                }
                .padding(.leading, Space.l)
                .padding(.trailing, Space.xs)
                .padding(.vertical, Space.xs)
                if i < files.count - 1 { Divider().overlay(Brand.line) }
            }
        }
        .background(Brand.surface, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: Radius.card, style: .continuous).strokeBorder(Brand.line))
        .accessibilityLabel("Your files")
    }

    /// The next step. Reader on and plans added: Read my plans. Reader off: Type my sizes instead. Plans never read: type sizes.
    @ViewBuilder private var nextButtons: some View {
        VStack(spacing: Space.m) {
            if readerOn && !files.isEmpty {
                Button { readTapped() } label: { ActionLabel(title: "Read my plans", systemImage: "text.magnifyingglass") }.primaryActionStyle()
                    .disabled(session.isReading)
                Button { session.openAddRoom(.normal, askProject: true) } label: { ActionLabel(title: "Type my sizes instead", systemImage: "ruler") }
                    .secondaryActionStyle()
            } else if !readerOn {
                Button { session.openAddRoom(.normal, askProject: true) } label: { ActionLabel(title: "Type my sizes instead", systemImage: "ruler") }
                    .primaryActionStyle()
            } else {
                Text("No plans yet?").secondaryText()
                Button { session.openAddRoom(.normal, askProject: true) } label: { ActionLabel(title: "Type my sizes instead", systemImage: "ruler") }
                    .secondaryActionStyle()
            }
        }
    }

    // MARK: Actions

    private func readTapped() {
        if flow.consentAI { session.startReading() } else { askConsent = true }
    }

    private func scan() {
        Tools.scanDocuments { images in
            let pages = images.compactMap { $0.jpegData(compressionQuality: 0.9) }
            if !pages.isEmpty { add(jpegPages: pages, name: "Scanned plans") }
        }
    }

    private func add(jpegPages: [Data], name: String) {
        busyAdding = true
        Task {
            defer { busyAdding = false }
            do {
                try await flow.addFile(jpegPages: jpegPages, name: name)
                note = nil
            } catch {
                note = error.words
            }
        }
    }

    private func add(urls: [URL]) {
        busyAdding = true
        Task {
            defer { busyAdding = false }
            var message: String?
            for url in urls {
                if flow.planFiles.count >= PlanFileStore.maxFiles { message = PlanFileStore.tooManyWords; break }
                let scoped = url.startAccessingSecurityScopedResource()
                defer { if scoped { url.stopAccessingSecurityScopedResource() } }
                do {
                    try await flow.addFile(url: url)
                } catch {
                    message = error.words
                }
            }
            note = message
        }
    }

    static func sizeWords(_ bytes: Int) -> String {
        if bytes < 1024 * 1024 { return "\(max(1, Int((Double(bytes) / 1024).rounded()))) KB" }
        let mb = Double(bytes) / 1024 / 1024
        return mb < 10 ? String(format: "%.1f MB", mb) : "\(Int(mb.rounded())) MB"
    }
}

private extension Error {
    var words: String { (self as? PlanError)?.words ?? PlanFileStore.saveWords }
}

/// "Send my plans as they are": no rooms or sizes needed, we price the plans by hand.
struct SendAsTheyAreRow: View {
    let session: PlansSession
    var hint = "We price them by hand. No sizes needed."

    var body: some View {
        Button {
            session.clearReadError()
            session.flow.sendPlansAsTheyAre()
        } label: {
            HStack(spacing: Space.m) {
                Image(systemName: "paperplane").font(.body.weight(.medium)).foregroundStyle(Brand.brass)
                    .frame(width: 44, height: 44).background(Brand.brass.opacity(0.12), in: Circle()).accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 2) {
                    Text("Send my plans as they are").font(.body.weight(.semibold)).foregroundStyle(Brand.ivory)
                    Text(hint).font(.footnote).foregroundStyle(Brand.stone).fixedSize(horizontal: false, vertical: true)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .padding(Space.m)
            .frame(minHeight: 64)
            .background(Color.white.opacity(0.02), in: RoundedRectangle(cornerRadius: Radius.chip + 4, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: Radius.chip + 4, style: .continuous).strokeBorder(Brand.line))
        }
        .buttonStyle(PressableStyle())
    }
}
