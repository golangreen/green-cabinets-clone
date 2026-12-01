import Foundation

// Price my plans: sending a design. The same files and steps as the website's src/components/plans/submit.ts
// `sendDesign`: pictures, then `create` (which lists the files and gives signed links), then each file is PUT
// (3 at a time), then `finalize`. No screen code here: PlanPanel makes the pictures (DesignPictures) and the
// Send step shows `progress`.

/// Where a send is, for the progress bar (submit.ts SendStage).
enum SendStage: String, Sendable {
    case views, drawings, pages, upload, finish
}

/// The send limits and the words for them, the same as the website's.
enum SendRules {
    /// The server takes 6 designs an hour, and 10 a day, from one internet connection.
    static let perHour = 6
    static let perDay = 10
    static let hour: TimeInterval = 3600
    static let day: TimeInterval = 86400

    static let maxFileBytes = 25 * 1024 * 1024
    static let maxFiles = 40
    static let maxTotalBytes = 120 * 1024 * 1024
    static let uploadsAtOnce = 3

    /// submit.ts LIMIT_WORDS.
    static let hourWords = "We have received several designs from this internet connection in the last hour. Please try again a little later, or email your plans to orders@greencabinetsny.com. Nothing is lost."
    static let dayWords = "We have received a lot of designs from this internet connection today. Please try again tomorrow, or email your plans to orders@greencabinetsny.com. Nothing is lost."

    /// How long a "not now" from the server is remembered.
    static func refusedFor(_ code: String) -> TimeInterval? {
        switch code {
        case "too-many-tries": return 10 * 60
        case "busy-today": return 30 * 60
        default: return nil
        }
    }

    /// submit.ts splitAddress: "11222" or "123 Main St, Brooklyn, NY 11222" into address and zip.
    static func splitAddress(_ text: String) -> (address: String?, zip: String?) {
        let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if t.isEmpty { return (nil, nil) }
        if t.range(of: #"^\d{5}(-\d{4})?$"#, options: .regularExpression) != nil { return (nil, String(t.prefix(10))) }
        var zip: String?
        if let r = t.range(of: #"\b(\d{5})(?:-\d{4})?\s*$"#, options: .regularExpression) {
            zip = String(t[r].prefix(5))
        }
        return (String(t.prefix(240)), zip)
    }

    /// The type a file goes up as: pdf, png, jpeg or webp (submit.ts typeOf).
    static func uploadType(name: String, type: String) -> String {
        if ["application/pdf", "image/png", "image/jpeg", "image/webp"].contains(type) { return type }
        let lower = name.lowercased()
        if lower.hasSuffix(".pdf") { return "application/pdf" }
        if lower.hasSuffix(".jpg") || lower.hasSuffix(".jpeg") { return "image/jpeg" }
        return "image/png"
    }

    /// submit.ts customerPageUrl: the key rides in the #fragment, so it never reaches a server log.
    static func customerPageURL(id: String, viewToken: String) -> String {
        let allowed = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.!~*'()")
        let enc = { (s: String) in s.addingPercentEncoding(withAllowedCharacters: allowed) ?? s }
        return "/price-my-plans/p/\(enc(id))#k=\(enc(viewToken))"
    }
}

/// The designs this phone sent, and the server's last "not now" (so a refused send is said at once).
/// Kept in the draft folder, so it survives a relaunch.
struct SendLog: Codable, Equatable, Sendable {
    struct Refused: Codable, Equatable, Sendable {
        var code: String
        var at: TimeInterval
        var words: String?
    }
    /// Seconds since 1970 of each design the server took (the last 30, none older than a day).
    var sent: [TimeInterval] = []
    var refused: Refused?

    static let fileName = "send-log.json"

    static func read(in folder: URL, now: Date = Date()) -> SendLog {
        let t = now.timeIntervalSince1970
        guard let data = try? Data(contentsOf: folder.appendingPathComponent(fileName)),
              var log = try? JSONDecoder().decode(SendLog.self, from: data) else { return SendLog() }
        log.sent = log.sent.filter { abs(t - $0) < SendRules.day }
        return log
    }

    func write(in folder: URL) {
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        guard let data = try? JSONEncoder().encode(self) else { return }
        try? data.write(to: folder.appendingPathComponent(Self.fileName), options: .atomic)
    }

    /// A design the server took (it counts toward the hour).
    static func noteSent(in folder: URL, now: Date = Date()) {
        var log = read(in: folder, now: now)
        log.sent = Array((log.sent + [now.timeIntervalSince1970]).suffix(30))
        log.write(in: folder)
    }

    /// The server said "not now": its words are kept, so the next try says the same.
    static func noteRefused(_ code: String, words: String?, in folder: URL, now: Date = Date()) {
        guard SendRules.refusedFor(code) != nil else { return }
        var log = read(in: folder, now: now)
        log.refused = Refused(code: code, at: now.timeIntervalSince1970, words: words.map { String($0.prefix(400)) })
        log.write(in: folder)
    }

    /// A limit the server is known to say no to right now (checked before any slow work), or nil.
    static func knownLimit(in folder: URL, now: Date = Date()) -> PlanError? {
        let t = now.timeIntervalSince1970
        let log = read(in: folder, now: now)
        if let r = log.refused, let span = SendRules.refusedFor(r.code), t - r.at >= 0, t - r.at < span {
            let words: String
            if let w = r.words, w.contains("orders@greencabinetsny.com") {
                words = w.range(of: "nothing is lost", options: .caseInsensitive) != nil ? w : "\(w.trimmingCharacters(in: .whitespacesAndNewlines)) Nothing is lost."
            } else {
                words = r.code == "busy-today" ? SendRules.dayWords : SendRules.hourWords
            }
            return PlanError(code: r.code, words: words, status: 429)
        }
        if log.sent.filter({ t - $0 < SendRules.hour }).count >= SendRules.perHour {
            return PlanError(code: "too-many-tries", words: SendRules.hourWords, status: 429)
        }
        if log.sent.count >= SendRules.perDay {
            return PlanError(code: "too-many-tries", words: SendRules.dayWords, status: 429)
        }
        return nil
    }
}

/// One file waiting to go up.
private struct SendItem: Sendable {
    var name: String
    var kind: PlanFileKind
    var type: String
    var data: Data
}

/// Sends the design. Throws a `PlanError` whose `words` are safe to show. Code `payment` means the design is saved
/// with us and waits for payment (`flow.pendingPayment` holds its id and key). On success `flow.setSent` has run.
///
/// `read` is what the plan reader found, kept with the design for the owner (the website's `lastRead`); nil is fine.
@MainActor
func sendDesign(flow: PlanFlow, api: PlansAPI, pictures: DesignPictures, read: PlanRead? = nil,
                now: @escaping @Sendable () -> Date = { Date() },
                progress: @MainActor (SendStage, Double) -> Void) async throws(PlanError) -> SentInfo {
    try await sendDesign(flow: flow, api: api, pictures: pictures, read: read, now: now, progress: progress, fresh: false)
}

@MainActor
private func sendDesign(flow: PlanFlow, api: PlansAPI, pictures: DesignPictures, read: PlanRead?,
                        now: @escaping @Sendable () -> Date,
                        progress: @MainActor (SendStage, Double) -> Void, fresh: Bool) async throws(PlanError) -> SentInfo {
    // A limit we already know about: say so now, before any slow work.
    if let known = SendLog.knownLimit(in: flow.folder, now: now()) { throw known }
    // The draft is on disk before the first network call, so a kill mid-send never loses it.
    flow.save()

    let spec = flow.spec
    progress(.views, 0.02)
    let views = (try? await pictures.roomPictures(spec)) ?? []
    try stopIfCancelled()
    progress(.drawings, 0.30)
    let drawings = (try? await pictures.drawingPictures(spec)) ?? []
    try stopIfCancelled()
    progress(.pages, 0.42)
    let marked = (try? await pictures.markedPages(spec.areas, store: flow.files)) ?? []
    try stopIfCancelled()
    progress(.pages, 0.45)

    // The plan originals (the ones over 25 MB are left out, and named in the notes).
    var skippedFiles: [String] = []
    var plans: [NamedFile] = []
    for file in flow.planFiles {
        if file.size > SendRules.maxFileBytes {
            skippedFiles.append(file.name)
            continue
        }
        guard let data = try? Data(contentsOf: flow.files.original(id: file.id)) else { continue }
        plans.append(NamedFile(name: file.name, kind: "plan", type: file.type, data: data))
    }

    // Most useful first, within the server's limits: 25 MB a file, 40 files, 120 MB together.
    var items: [SendItem] = []
    var total = 0
    for f in views + marked + plans + drawings {
        if f.data.isEmpty || f.data.count > SendRules.maxFileBytes { continue }
        if items.count >= SendRules.maxFiles || total + f.data.count > SendRules.maxTotalBytes { break }
        items.append(SendItem(name: f.name, kind: PlanFileKind(rawValue: f.kind) ?? .drawing,
                              type: SendRules.uploadType(name: f.name, type: f.type), data: f.data))
        total += f.data.count
    }

    let contact = flow.contact
    let addr = SendRules.splitAddress(contact.address)
    var noteParts = [contact.notes.trimmingCharacters(in: .whitespacesAndNewlines)]
    if !skippedFiles.isEmpty { noteParts.append("(Plan files too big to attach: \(skippedFiles.joined(separator: ", ")))") }
    let notes = String(noteParts.filter { !$0.isEmpty }.joined(separator: "\n\n").prefix(2000))
    let phone = contact.phone.trimmingCharacters(in: .whitespacesAndNewlines)
    let customer = CustomerDetails(
        name: contact.name.trimmingCharacters(in: .whitespacesAndNewlines),
        email: contact.email.trimmingCharacters(in: .whitespacesAndNewlines),
        phone: phone.isEmpty ? nil : phone,
        address: addr.address, zip: addr.zip,
        timing: contact.timing?.words,
        notes: notes.isEmpty ? nil : notes)

    // A read too big to carry along is left out (the website's 380 000 character rule).
    var carriedRead = read
    if let r = carriedRead, let data = try? JSONEncoder().encode(r), data.count > 380_000 { carriedRead = nil }

    progress(.upload, 0.46)
    let elapsed = flow.startedAt.map { now().timeIntervalSince($0) } ?? 0
    let input = CreateInput(
        spec: spec, read: carriedRead, customer: customer, role: contact.role, guardElapsed: elapsed,
        files: items.map { UploadRequest(name: $0.name, type: $0.type, size: $0.data.count, kind: $0.kind) })
    let created: CreateResult
    do {
        created = try await api.create(input)
    } catch {
        // "Not now" from the server is remembered, so the next try says so at once.
        SendLog.noteRefused(error.code, words: error.words, in: flow.folder, now: now())
        throw error
    }
    SendLog.noteSent(in: flow.folder, now: now())

    // The server returns one signed link per accepted file, in order.
    var jobs: [(target: UploadTarget, item: SendItem)] = []
    for (i, target) in created.uploads.enumerated() where i < items.count { jobs.append((target, items[i])) }

    var done = 0
    func report() {
        progress(.upload, 0.48 + Double(done) / Double(max(1, jobs.count)) * 0.44)
    }
    report()

    // Three at a time. Each upload tries 3 times itself and counts 409 as done.
    var failed: [(target: UploadTarget, item: SendItem)] = []
    var refused = false
    var stopped = false
    var next = 0
    await withTaskGroup(of: (Int, PlanError?).self) { group in
        func start(_ i: Int) {
            let job = jobs[i]
            group.addTask {
                guard let url = URL(string: job.target.signedUrl) else { return (i, PlanError(code: "failed")) }
                do throws(PlanError) {
                    try await api.upload(job.item.data, to: url, contentType: job.item.type)
                    return (i, nil)
                } catch {
                    return (i, error)
                }
            }
        }
        while next < min(SendRules.uploadsAtOnce, jobs.count) { start(next); next += 1 }
        while let (i, error) = await group.next() {
            if let error {
                failed.append(jobs[i])
                if error.code == "upload-refused" { refused = true }
                if error.code == "stopped" { stopped = true }
            }
            done += 1
            report()
            if next < jobs.count && !stopped { start(next); next += 1 }
        }
    }
    if stopped || Task.isCancelled { throw PlanError(code: "stopped") }

    progress(.finish, 0.95)
    // Plans and views matter most: if a drawing alone failed, the design still goes.
    let mustHave = failed.filter { $0.item.kind != .drawing }
    if !mustHave.isEmpty {
        if refused {
            // An old or used upload link: start over once with a fresh send.
            if !fresh { return try await sendDesign(flow: flow, api: api, pictures: pictures, read: read, now: now, progress: progress, fresh: true) }
            throw PlanError(code: "upload-refused", words: "Some files could not be added to your design. Please press Try again to send it fresh. Nothing is lost.")
        }
        throw PlanError(code: "offline", words: "Some files did not finish sending. Please check your connection and try again. Nothing is lost.")
    }

    // Finalize: tried twice for a dropped connection; a "no" the server meant is final.
    var outcome: FinalizeOutcome?
    var lastError = PlanError(code: "failed")
    for attempt in 0..<2 {
        do {
            outcome = try await api.finalize(id: created.id, viewToken: created.viewToken, skipMissing: !failed.isEmpty)
            break
        } catch {
            lastError = error
            let s = error.status
            if s >= 400 && s < 500 && s != 408 && s != 429 { break }
            if attempt == 0 { try? await Task.sleep(nanoseconds: UInt64(api.retryDelay * 0.6 * 1e9)) }
        }
    }
    guard let outcome else { throw lastError }
    progress(.finish, 1)

    switch outcome {
    case .paymentNeeded:
        flow.pendingPayment = PendingPayment(id: created.id, viewToken: created.viewToken)
        flow.save()
        throw PlanError(code: "payment", words: "This design waits for payment.")
    case .done(let emailed):
        let info = SentInfo(id: created.id, viewToken: created.viewToken, customerPrice: created.customerPrice, emailed: emailed.receipt)
        flow.setSent(info)
        return info
    }
}

@MainActor
private func stopIfCancelled() throws(PlanError) {
    if Task.isCancelled { throw PlanError(code: "stopped") }
}
