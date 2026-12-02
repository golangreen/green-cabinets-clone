import SwiftUI

// Price my plans, step 5: who you are, then a calm dialog while everything is sent (the website's SendStep).
// One brass button: Send to Green Cabinets. The sending itself is `sendDesign` (Core/PlanSender.swift).

/// The words and checks of the contact form, the same as the website's SendStep.
enum SendWords {
    static let ordersEmail = "orders@greencabinetsny.com"
    static let privacy = "Your plans are private. Google's AI reads them to find the cabinets; only Green Cabinets sees your plans and details."
    static let privacyNoAI = "Your plans are private: only Green Cabinets sees your plans and details."
    static let photoAI = "When we make a photo look of your room, Google's AI makes it from your 3D view."
    static let paymentWords = "Your design is saved. Finish on our website."
    static let websiteURL = "https://greencabinetsny.com/price-my-plans"
    static let fallback = "Something stopped us from sending. Please check your connection and try again. Nothing is lost."

    struct Errors: Equatable {
        var name: String?
        var email: String?
        var address: String?
        var any: Bool { name != nil || email != nil || address != nil }
    }

    static func validEmail(_ s: String) -> Bool {
        s.trimmingCharacters(in: .whitespaces).range(of: #"^[^\s@]+@[^\s@]+\.[^\s@]{2,}$"#, options: .regularExpression) != nil
    }

    static func validate(_ c: ContactDraft) -> Errors {
        var e = Errors()
        if c.name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { e.name = "Please add your name." }
        let mail = c.email.trimmingCharacters(in: .whitespacesAndNewlines)
        if !validEmail(mail) { e.email = mail.isEmpty ? "Please add your email, so we can send your price." : "That email looks off. Please check it." }
        if c.address.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { e.address = "Please add the address or the ZIP code." }
        return e
    }

    static func hasSavedDetails(_ c: ContactDraft) -> Bool {
        [c.name, c.email, c.phone, c.address, c.notes].contains { !$0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
    }

    /// Plain words for a send that did not go through (never codes or tech words).
    static func errorWords(_ e: PlanError) -> String {
        let w = e.words.trimmingCharacters(in: .whitespacesAndNewlines)
        if w.isEmpty { return fallback }
        let techy = w.range(of: #"not ready|undefined|TypeError|exception|\b[a-z]+_[a-z_]+\b|^error\b|\{|\}"#, options: [.regularExpression, .caseInsensitive]) != nil
        return techy ? fallback : w
    }

    /// The orders email in a message as a tappable link.
    static func linked(_ text: String) -> AttributedString {
        let marked = text.replacingOccurrences(of: ordersEmail, with: "[\(ordersEmail)](mailto:\(ordersEmail))")
        return (try? AttributedString(markdown: marked)) ?? AttributedString(text)
    }
}

#if DEBUG
/// -plansSlowPictures: pictures that never finish, so a send can be stopped before it reaches the server.
struct SlowPictures: DesignPictures {
    func roomPictures(_ spec: ProjectSpec) async throws -> [NamedFile] { try await Task.sleep(for: .seconds(600)); return [] }
    func drawingPictures(_ spec: ProjectSpec) async throws -> [NamedFile] { [] }
    func markedPages(_ areas: [Area], store: PlanFileStore) async throws -> [NamedFile] { [] }
}
#endif

/// A send that is running or has stopped: what the dialog shows.
@Observable @MainActor
final class SendRun {
    var showing = false
    var stage = SendStage.views
    var fraction = 0.0
    var error: String?
    var payment = false
    var running: Bool { showing && error == nil }
    @ObservationIgnored var task: Task<Void, Never>?
    @ObservationIgnored private var runID = 0
    @ObservationIgnored private var bgTask = UIBackgroundTaskIdentifier.invalid

    /// Keep the screen awake and ask iOS for a little extra time while a send runs.
    private func begin() {
        UIApplication.shared.isIdleTimerDisabled = true
        if bgTask == .invalid {
            bgTask = UIApplication.shared.beginBackgroundTask(withName: "plans-send") { [weak self] in self?.endKeepAlive() }
        }
    }

    private func endKeepAlive() {
        UIApplication.shared.isIdleTimerDisabled = false
        if bgTask != .invalid { UIApplication.shared.endBackgroundTask(bgTask); bgTask = .invalid }
    }

    func start(session: PlansSession) {
        // one send at a time: a second tap while one runs just shows it again
        if task != nil && error == nil { showing = true; return }
        let flow = session.flow
        error = nil
        payment = false
        stage = .views
        fraction = 0.01
        showing = true
        runID += 1
        let id = runID
        begin()
        task = Task { [weak self] in
            guard let self else { return }
            defer { if self.runID == id { self.task = nil; self.endKeepAlive() } }
            let pictures: DesignPictures
            #if DEBUG
            pictures = ProcessInfo.processInfo.arguments.contains("-plansSlowPictures") ? SlowPictures() : PlanPanel.shared
            #else
            pictures = PlanPanel.shared
            #endif
            do throws(PlanError) {
                _ = try await sendDesign(flow: flow, api: session.api, pictures: pictures, read: flow.lastRead) { [weak self] stage, fraction in
                    guard let self, self.runID == id else { return }
                    self.stage = stage
                    self.fraction = fraction
                }
                guard self.runID == id else { return }
                self.showing = false
            } catch {
                guard self.runID == id else { return }
                if error.code == "payment" {
                    self.payment = true
                    self.error = SendWords.paymentWords
                } else if error.code == "stopped" {
                    self.showing = false
                } else {
                    self.error = SendWords.errorWords(error)
                }
            }
        }
    }

    /// Stop: the draft stays, and Send can be tapped again (a created design is resumed, not made twice).
    func stop() {
        runID += 1
        task?.cancel()
        task = nil
        endKeepAlive()
        showing = false
        error = nil
        payment = false
    }

    func close() {
        showing = false
        error = nil
        payment = false
    }
}

struct SendStepView: View {
    let session: PlansSession
    private var run: SendRun { session.sendRun }
    @State private var errors = SendWords.Errors()
    @State private var remembered = false
    @FocusState private var focus: Field?

    private enum Field: Hashable { case name, email, phone, address, notes }

    private var flow: PlanFlow { session.flow }
    private var handOnly: Bool { flow.isHandOnly }

    private var aiRead: Bool {
        let read = flow.spec.source?.read
        return read == .ai || read == .partial || (session.readerOn && read != .typed)
    }

    var body: some View {
        @Bindable var flow = session.flow
        VStack(alignment: .leading, spacing: Space.xl) {
            SectionHeader(eyebrow: "Step 5", title: handOnly ? "Send your plans to Green Cabinets" : "Send to Green Cabinets",
                          subtitle: handOnly
                            ? "Tell us where to send your price. We look at your plans by hand and reply within 1 business day."
                            : "Tell us where to send your price. We check every size by hand and reply within 1 business day.")

            if !flow.planFiles.isEmpty && !handOnly { attached }
            if handOnly || session.priceHand != nil { handNote }

            if remembered && SendWords.hasSavedDetails(flow.contact) {
                VStack(alignment: .leading, spacing: 0) {
                    Text("We kept your details from last time.").font(.footnote).foregroundStyle(Brand.stone)
                    Button("Not you? Clear my details") {
                        flow.contact = .empty
                        remembered = false
                        errors = SendWords.Errors()
                        focus = .name
                    }
                    .font(.footnote.weight(.semibold)).foregroundStyle(Brand.ivory).frame(minHeight: 44)
                }
                .fixedSize(horizontal: false, vertical: true)
            }

            VStack(alignment: .leading, spacing: Space.l) {
                ContactField(label: "Your name", text: $flow.contact.name, error: errors.name, focused: $focus, field: .name,
                             content: .name, next: .email)
                ContactField(label: "Email", hint: "Your price and design come here.", text: $flow.contact.email, error: errors.email,
                             focused: $focus, field: .email, content: .emailAddress, next: .phone)
                ContactField(label: "Phone", optional: true, hint: "For a quick text or call if a size needs checking.",
                             text: $flow.contact.phone, error: nil, focused: $focus, field: .phone, content: .telephoneNumber, next: .address)
                ContactField(label: "Address or ZIP code", hint: "Where the cabinets go.", text: $flow.contact.address, error: errors.address,
                             focused: $focus, field: .address, content: .fullStreetAddress, next: .notes)
            }

            VStack(alignment: .leading, spacing: Space.s) {
                FieldLabel("I am a")
                ChoiceGrid(question: "I am a", options: [
                    PlanChoice(value: PlanRole.homeowner, title: "Homeowner"),
                    PlanChoice(value: PlanRole.designer, title: "Designer or architect"),
                    PlanChoice(value: PlanRole.contractor, title: "Contractor or developer"),
                ], value: flow.contact.role, columns: 1) { flow.contact.role = $0 }
            }

            VStack(alignment: .leading, spacing: Space.s) {
                FieldLabel("When would you like to start? (optional)")
                ChoiceGrid(question: "When would you like to start", options: PlanTiming.allCases.map { PlanChoice(value: $0, title: $0.words) },
                           value: flow.contact.timing, columns: 1) { flow.contact.timing = flow.contact.timing == $0 ? nil : $0 }
            }

            VStack(alignment: .leading, spacing: Space.s) {
                FieldLabel("Anything else we should know? (optional)")
                TextField("Appliances you have, a finish you love, a date to plan around", text: $flow.contact.notes, axis: .vertical)
                    .lineLimit(3...6)
                    .focused($focus, equals: .notes)
                    .font(.body).foregroundStyle(Brand.ivory)
                    .padding(Space.m)
                    .frame(minHeight: 96, alignment: .topLeading)
                    .background(Color.white.opacity(0.04), in: RoundedRectangle(cornerRadius: Radius.chip, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: Radius.chip, style: .continuous)
                        .strokeBorder(focus == .notes ? Brand.brass : Brand.line, lineWidth: focus == .notes ? 1.5 : 1))
            }

            Text("Free, no obligation. \(aiRead ? SendWords.privacy : SendWords.privacyNoAI)\(flow.spec.areas.isEmpty ? "" : " " + SendWords.photoAI)")
                .font(.footnote).foregroundStyle(Brand.stone).fixedSize(horizontal: false, vertical: true)

            VStack(spacing: Space.m) {
                Button { submit() } label: { ActionLabel(title: "Send to Green Cabinets", systemImage: "paperplane") }
                    .primaryActionStyle()
                    .disabled(run.running || (handOnly && flow.planFiles.isEmpty))
                Button { flow.goTo(handOnly ? .check : .design) } label: {
                    ActionLabel(title: handOnly ? "Back to Check" : "Back to your design", systemImage: "chevron.left")
                }
                .secondaryActionStyle()
            }
        }
        .onAppear { remembered = SendWords.hasSavedDetails(session.flow.contact) }
        .task {
            // the supplier photos and pictures are made while the person types, so Send mostly just uploads
            if !flow.spec.areas.isEmpty { PlanPanel.shared.warmPhotos(flow.spec) }
            #if DEBUG
            if ProcessInfo.processInfo.arguments.contains("-plansAutoSend") {
                try? await Task.sleep(for: .seconds(DebugLaunch.value("-plansAutoSendAfter").flatMap(Double.init) ?? 4))
                if flow.sent == nil, !run.showing { submit() }
            }
            #endif
        }
        .sheet(isPresented: Binding(get: { run.showing }, set: { if !$0 { run.close() } })) {
            SendingDialog(run: run, onRetry: { submit() })
        }
    }

    private func submit() {
        let e = SendWords.validate(flow.contact)
        errors = e
        if e.any {
            focus = e.name != nil ? .name : e.email != nil ? .email : .address
            return
        }
        focus = nil
        if handOnly && flow.planFiles.isEmpty {
            run.error = "Please add your plans first, so we can price them."
            run.showing = true
            return
        }
        run.start(session: session)
    }

    private var attached: some View {
        HStack(alignment: .top, spacing: Space.m) {
            Image(systemName: "paperclip").foregroundStyle(Brand.brass).accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text(flow.planFiles.count == 1 ? "Your plan is attached" : "Your plans are attached").foregroundStyle(Brand.ivory)
                Text(fileNames).font(.footnote).foregroundStyle(Brand.stone)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .card()
    }

    private var fileNames: String {
        let names = flow.planFiles.map { $0.name }
        return names.count <= 3 ? names.joined(separator: ", ") : "\(names.prefix(2).joined(separator: ", ")) and \(names.count - 2) more"
    }

    private var handNote: some View {
        VStack(alignment: .leading, spacing: Space.xs) {
            Text(handOnly ? "We price your plans by hand" : "We price this project by hand").foregroundStyle(Brand.ivory)
            Text(handOnly
                 ? "We look at your plans ourselves and send your price. \(flow.planFiles.count == 1 ? "Your plan comes" : "Your plans come") with this request."
                 : "\(session.priceHand ?? "") Your final price comes within 1 business day.")
                .font(.subheadline).foregroundStyle(Brand.ivory.opacity(0.75))
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .card()
    }
}

extension PlansSession {
    /// The reason a project is priced by hand, nil when it is priced normally.
    var priceHand: String? {
        if case .range(let p) = priceState, let h = p.handPriced { return h.reason }
        return nil
    }
}

/// A labeled single-line field with the website's checks shown underneath.
private struct ContactField<F: Hashable>: View {
    let label: String
    var optional = false
    var hint: String?
    @Binding var text: String
    var error: String?
    var focused: FocusState<F?>.Binding
    let field: F
    let content: UITextContentType
    var next: F?

    var body: some View {
        let on = focused.wrappedValue == field
        VStack(alignment: .leading, spacing: Space.s) {
            Text(optional ? "\(label) (optional)" : label).font(.subheadline.weight(.medium)).foregroundStyle(Brand.ivory)
            TextField("", text: $text)
                .focused(focused, equals: field)
                .textContentType(content)
                .keyboardType(content == .emailAddress ? .emailAddress : content == .telephoneNumber ? .phonePad : .default)
                .textInputAutocapitalization(content == .emailAddress ? .never : content == .name ? .words : .sentences)
                .autocorrectionDisabled(content == .emailAddress || content == .name)
                .submitLabel(.next)
                .onSubmit { focused.wrappedValue = next }
                .font(.body).foregroundStyle(Brand.ivory)
                .padding(.horizontal, Space.m)
                .frame(minHeight: 48)
                .background(Color.white.opacity(0.04), in: RoundedRectangle(cornerRadius: Radius.chip, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: Radius.chip, style: .continuous)
                    .strokeBorder(error != nil ? Brand.error : (on ? Brand.brass : Brand.line), lineWidth: on || error != nil ? 1.5 : 1))
                .accessibilityLabel(label)
            if let error {
                Text(error).font(.footnote).foregroundStyle(Brand.error).fixedSize(horizontal: false, vertical: true)
            } else if let hint {
                Text(hint).font(.footnote).foregroundStyle(Brand.stone).fixedSize(horizontal: false, vertical: true)
            }
        }
    }
}

/// The calm dialog while everything is sent: five stages, or the words and buttons when it stopped.
private struct SendingDialog: View {
    let run: SendRun
    let onRetry: () -> Void

    private static let stages: [(SendStage, String)] = [
        (.views, "Saving your 3D views"), (.drawings, "Drawing your plans"), (.pages, "Marking your plan pages"),
        (.upload, "Sending everything to us"), (.finish, "Letting us know"),
    ]

    var body: some View {
        let at = Self.stages.firstIndex { $0.0 == run.stage } ?? 0
        VStack(alignment: .leading, spacing: Space.l) {
            Text(run.error != nil ? "We could not finish sending" : "Sending your design")
                .font(.title2.weight(.semibold)).foregroundStyle(Brand.ivory).fixedSize(horizontal: false, vertical: true)
            if let error = run.error {
                Text(SendWords.linked(error)).font(.body).foregroundStyle(Brand.ivory.opacity(0.8)).tint(Brand.brass)
                    .fixedSize(horizontal: false, vertical: true)
                VStack(spacing: Space.m) {
                    if run.payment {
                        Button { Tools.openWeb(URL(string: SendWords.websiteURL)!) } label: { ActionLabel(title: "Open", systemImage: "safari") }
                            .primaryActionStyle()
                    } else {
                        Button { onRetry() } label: { ActionLabel(title: "Try again", systemImage: "arrow.clockwise") }
                            .primaryActionStyle()
                    }
                    Button { run.close() } label: { ActionLabel(title: "Close") }.secondaryActionStyle()
                }
            } else {
                Text("This can take a minute or two. Please keep this app open.").font(.body).foregroundStyle(Brand.ivory.opacity(0.8))
                    .fixedSize(horizontal: false, vertical: true)
                GeometryReader { g in
                    ZStack(alignment: .leading) {
                        Capsule().fill(Color.white.opacity(0.1))
                        Capsule().fill(Brand.brass).frame(width: max(g.size.width * 0.03, g.size.width * run.fraction))
                    }
                }
                .frame(height: 8)
                .animation(Motion.snappy, value: run.fraction)
                .accessibilityElement()
                .accessibilityLabel("Sending your design")
                .accessibilityValue("\(Int(run.fraction * 100)) percent")
                VStack(alignment: .leading, spacing: Space.m) {
                    ForEach(Array(Self.stages.enumerated()), id: \.offset) { i, s in
                        HStack(spacing: Space.m) {
                            Group {
                                if i < at { Image(systemName: "checkmark").font(.footnote.weight(.bold)).foregroundStyle(Brand.brass) }
                                else if i == at { ProgressView().controlSize(.small).tint(Brand.brass) }
                                else { Circle().fill(Color.white.opacity(0.3)).frame(width: 6, height: 6) }
                            }
                            .frame(width: 22, height: 22)
                            Text(s.1).foregroundStyle(i <= at ? Brand.ivory : Brand.ivory.opacity(0.35))
                                .fixedSize(horizontal: false, vertical: true)
                            Spacer(minLength: 0)
                        }
                        .accessibilityElement(children: .combine)
                        .accessibilityValue(i < at ? "Done" : i == at ? "Working" : "Waiting")
                    }
                }
            }
            if run.error == nil {
                Button { run.stop() } label: { ActionLabel(title: "Stop") }.secondaryActionStyle()
            }
            Spacer(minLength: 0)
        }
        .padding(Space.xl)
        .frame(maxWidth: .infinity, alignment: .topLeading)
        .background(Brand.surface.ignoresSafeArea())
        .presentationDetents([.medium, .large])
        .presentationBackground(Brand.surface)
        .interactiveDismissDisabled(run.error == nil)
    }
}
