import SwiftUI

/// Step 3 of My kitchen: what the job is and how to reach the person. One button
/// sends it to the office with everything collected in My kitchen.
struct SendView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    @AppStorage("contact.name") private var name = ""
    @AppStorage("contact.email") private var email = ""
    @AppStorage("contact.phone") private var phone = ""
    @State private var projectType = "Kitchen"
    @AppStorage("contact.role") private var role = "Homeowner"
    @State private var timing = "In 1 to 3 months"
    @State private var place = ""
    @State private var notes = ""
    @State private var sending = false
    @State private var error: String?
    @State private var showErrors = false
    @State private var sentRef: String?
    @State private var openedAt = Date()
    @FocusState private var focus: Field?

    private enum Field { case place, notes, name, email, phone }
    private static let types = ["Kitchen", "Bathroom vanity", "Closet", "Built-ins", "Commercial millwork", "Something else"]
    /// The three kinds of client on greencabinetsny.com
    private static let roles = ["Homeowner", "Designer or architect", "Building or business"]
    private static let timings = ["As soon as possible", "In 1 to 3 months", "In 3 to 6 months", "Just planning"]
    /// The office's message limit, with room for the project lines
    private static let noteLimit = 800

    private var nameError: String? { name.trimmingCharacters(in: .whitespaces).count < 2 ? "Add your name so we know who to reply to." : nil }
    private var emailError: String? {
        let e = email.trimmingCharacters(in: .whitespaces)
        return e.range(of: #"^[^@\s]+@[^@\s]+\.[^@\s]{2,}$"#, options: .regularExpression) == nil ? "Add an email like name@example.com." : nil
    }
    private var phoneError: String? {
        let digits = phone.filter(\.isNumber)
        return !phone.isEmpty && digits.count < 10 ? "Add the full number with area code, or leave it empty." : nil
    }

    var body: some View {
        Group {
            if let sentRef { sent(sentRef) } else { form }
        }
        .background(Brand.ink)
        .navigationTitle("Send it to us")
        .navigationBarTitleDisplayMode(.inline)
        .onAppear { openedAt = Date() }
        // Something added after a send starts the next request
        .onChange(of: model.basket.count) { old, new in if new > old { sentRef = nil } }
    }

    // MARK: Form

    private var form: some View {
        @Bindable var model = model
        return Form {
            Section {
                Text("A few details and how to reach you. We reply within 24 hours and book a free visit at your home.")
                    .secondaryText()
                    .fixedSize(horizontal: false, vertical: true)
                    .listRowBackground(Color.clear)
            }

            Section {
                Picker("What is it", selection: $projectType) { ForEach(Self.types, id: \.self) { Text($0) } }
                Picker("When", selection: $timing) { ForEach(Self.timings, id: \.self) { Text($0) } }
                TextField("Neighborhood or building", text: $place)
                    .textContentType(.addressCity)
                    .submitLabel(.next)
                    .focused($focus, equals: .place)
                    .onSubmit { focus = .notes }
                TextField("Anything we should know (optional)", text: $notes, axis: .vertical)
                    .lineLimit(3...8)
                    .focused($focus, equals: .notes)
                    .onChange(of: notes) { _, v in
                        if v.count > Self.noteLimit { notes = String(v.prefix(Self.noteLimit)) }
                    }
            } header: {
                Text("About the job")
            } footer: {
                if notes.count > Self.noteLimit - 100 {
                    Text("\(Self.noteLimit - notes.count) characters left").monospacedDigit()
                }
            }
            .listRowBackground(Brand.surface)

            goesWithIt

            Section {
                Picker("I'm a", selection: $role) { ForEach(Self.roles, id: \.self) { Text($0) } }
                field("Your name", text: $name, error: nameError, content: .name, keyboard: .default, f: .name, next: .email)
                    .textInputAutocapitalization(.words)
                field("Email", text: $email, error: emailError, content: .emailAddress, keyboard: .emailAddress, f: .email, next: .phone)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                field("Phone (optional)", text: $phone, error: phoneError, content: .telephoneNumber, keyboard: .phonePad, f: .phone, next: nil)
            } header: {
                Text("How to reach you")
            } footer: {
                Text("Only used to reply about your project.")
            }
            .listRowBackground(Brand.surface)

            Section {
                Button(action: send) {
                    HStack(spacing: Space.s) {
                        if sending { ProgressView().tint(Brand.ink) }
                        Text(sending ? "Sending…" : "Send to Green Cabinets").font(.body.weight(.semibold))
                    }
                    .frame(maxWidth: .infinity, minHeight: 34)
                }
                .primaryActionStyle()
                .disabled(sending)
                .listRowBackground(Color.clear)
                .listRowInsets(EdgeInsets())
                if let error {
                    Label(error, systemImage: "exclamationmark.triangle")
                        .font(.footnote)
                        .foregroundStyle(Brand.error)
                        .listRowBackground(Color.clear)
                        .accessibilityAddTraits(.isStaticText)
                }
            }

            Section("Rather talk?") {
                Button { model.textUs() } label: { Label("Text us", systemImage: "message") }
                Button { EmailUs.open() } label: { Label("Email us", systemImage: "envelope") }
            }
            .listRowBackground(Brand.surface)
        }
        .scrollContentBackground(.hidden)
        .pageMargins()
        .scrollDismissesKeyboard(.interactively)
        .debugScroll()
        .toolbar {
            // The phone keypad has no return key
            ToolbarItemGroup(placement: .keyboard) {
                Spacer()
                Button("Done") { focus = nil }.fontWeight(.semibold)
            }
        }
    }

    private func field(_ title: String, text: Binding<String>, error: String?, content: UITextContentType, keyboard: UIKeyboardType, f: Field, next: Field?) -> some View {
        VStack(alignment: .leading, spacing: Space.xs) {
            TextField(title, text: text)
                .textContentType(content)
                .keyboardType(keyboard)
                .submitLabel(next == nil ? .done : .next)
                .focused($focus, equals: f)
                .onSubmit { focus = next }
                .frame(minHeight: 32)
            if showErrors, let error {
                Text(error).font(.footnote).foregroundStyle(Brand.error)
            }
        }
        .accessibilityElement(children: .combine)
    }

    // MARK: What goes with it

    /// One plain line about what My kitchen sends along, and the way back to add more.
    private var goesWithIt: some View {
        let b = model.basket
        var parts: [String] = []
        if b.room != nil { parts.append("your kitchen plan") }
        let pics = b.items.filter { $0.kind != .scan }.count
        if pics > 0 { parts.append(pics == 1 ? "1 picture" : "\(pics) pictures") }
        if !b.lengths.isEmpty { parts.append(b.lengths.count == 1 ? "1 length" : "\(b.lengths.count) lengths") }
        if !b.picks.isEmpty { parts.append(b.picks.count == 1 ? "1 color" : "\(b.picks.count) colors") }
        let text = parts.isEmpty
            ? "Nothing from My kitchen yet. That's fine: we can plan it all at the visit."
            : "Also sending " + ListFormatter.localizedString(byJoining: parts) + " from My kitchen."
        return Section {
            Text(text).font(.subheadline).foregroundStyle(Brand.ivory)
                .fixedSize(horizontal: false, vertical: true)
            Button { model.planPath = [] } label: {
                Label(parts.isEmpty ? "Add your room or colors first" : "Back to My kitchen", systemImage: "chevron.left")
            }
        } header: {
            Text("Goes with it")
        } footer: {
            if b.items.count > 10 { Text("The first 10 pictures go with your request.") }
        }
        .listRowBackground(Brand.surface)
    }

    // MARK: Sending

    private func send() {
        showErrors = true
        guard nameError == nil, emailError == nil, phoneError == nil else {
            focus = nameError != nil ? .name : (emailError != nil ? .email : .phone)
            Haptics.warning()
            error = "Check the highlighted details above."
            return
        }
        error = nil
        sending = true
        focus = nil
        var details = ["Client: \(role)", "Timing: \(timing)"]
        if !place.trimmingCharacters(in: .whitespaces).isEmpty { details.append("Where: \(place)") }
        let req = Sender.Request(name: name.trimmingCharacters(in: .whitespaces), email: email.trimmingCharacters(in: .whitespaces),
                                 phone: phone, projectType: projectType, details: details,
                                 note: notes.trimmingCharacters(in: .whitespacesAndNewlines), basket: model.basket,
                                 unit: model.unit, elapsed: Date().timeIntervalSince(openedAt))
        Task {
            do {
                let ref = try await Sender.send(req)
                await MainActor.run {
                    sending = false
                    Haptics.success()
                    model.sentBasket = model.basket
                    model.basket = ProjectBasket()
                    model.lastSent = .now
                    notes = ""
                    place = ""
                    showErrors = false
                    withAnimation(Motion.ui(reduceMotion)) { sentRef = ref }
                }
            } catch {
                await MainActor.run {
                    sending = false
                    Haptics.warning()
                    self.error = (error as? LocalizedError)?.errorDescription ?? "That didn't go through. Check your connection and try again."
                }
            }
        }
    }

    private func sent(_ ref: String) -> some View {
        ScrollView {
        VStack(alignment: .leading, spacing: Space.l) {
            Image(systemName: "checkmark.circle.fill")
                .font(.system(size: 56))
                .foregroundStyle(Brand.brass)
                .symbolEffect(.bounce, value: ref)
                .accessibilityHidden(true)
            Text("It's with us.").heroTitle()
            Text("Reference \(ref).").font(.subheadline.monospaced()).foregroundStyle(Brand.stone)
            VStack(alignment: .leading, spacing: Space.l) {
                Text("What happens next").eyebrow()
                NextStep(n: 1, title: "We reply within 24 hours", text: "By email or text, to book a time that suits you.")
                NextStep(n: 2, title: "We come to you", text: "A free visit with door and finish samples. We measure every wall.")
                NextStep(n: 3, title: "You approve the drawing", text: "Nothing is cut until you do. We handle the building paperwork.")
            }
            .card()
            Button { model.planPath = [] } label: {
                ActionLabel(title: "Back to My kitchen")
            }
            .secondaryActionStyle()
            Spacer(minLength: 0)
        }
        .padding(Space.gutter)
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .contain)
        }
        .scrollIndicators(.hidden)
    }
}

/// A numbered step in "What happens next".
private struct NextStep: View {
    let n: Int
    let title: String
    let text: String

    var body: some View {
        HStack(alignment: .top, spacing: Space.m) {
            Text("\(n)")
                .font(.subheadline.weight(.bold))
                .foregroundStyle(Brand.ink)
                .frame(width: 28, height: 28)
                .background(Brand.brass, in: Circle())
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.headline).foregroundStyle(Brand.ivory)
                Text(text).secondaryText().fixedSize(horizontal: false, vertical: true)
            }
        }
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Step \(n). \(title). \(text)")
    }
}
