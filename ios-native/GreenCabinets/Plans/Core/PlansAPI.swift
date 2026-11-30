import Foundation

// Price my plans: the app's client for the plan-read, plan-quote and plan-render functions.
// It mirrors the website's src/lib/plans/api.ts and readPlans.ts (same bodies, same error codes,
// same words), so a customer meets the same answers in the app and on the site.
// Send no Origin header: the functions treat a request without one as the app.

// MARK: - Errors

/// An error whose `words` can be shown to the customer as they are.
///
/// Codes. From plan-read: off, busy, limit, too-big, invalid, timeout, failed. From this client:
/// offline (could not reach the function), stopped (the task was cancelled), empty (no pages),
/// no-table (no price list, online or saved). From plan-quote and plan-render: too-many-tries,
/// busy-today, render-room-limit, render-design-limit, test-mode, upload-refused, no-plans, expired.
struct PlanError: Error, Equatable, Sendable, LocalizedError {
    var code: String
    var words: String
    /// The HTTP status, or 0 when nothing answered.
    var status: Int
    /// Set by `readPlans` when no page could be read: ready for `ProjectSpec.source` (`{pages, files, read: "failed"}`),
    /// like the website's `PlanReadError.source`. Nil for every other error.
    var source: SpecSource? = nil

    init(code: String, words: String? = nil, status: Int = 0) {
        self.code = code
        self.words = words ?? PlanError.defaultWords(code)
        self.status = status
    }

    var errorDescription: String? { words }

    static let busyWords = "Our plan reader is busy right now. Please type your sizes and send your plans with them. We will read the plans for you."
    static let offlineWords = "We could not reach Green Cabinets. Please check your connection and try again."

    /// No price list: nothing came from the network and nothing is saved. The price is confirmed by email.
    static let noTable = PlanError(code: "no-table", words: "We'll confirm the price by email.", status: 0)

    static func defaultWords(_ code: String) -> String {
        switch code {
        case "busy": return busyWords
        case "limit": return "You have read a lot of plans in the last hour. Please try again a little later, or type your sizes and send your plans with them."
        case "too-big": return "These pages are too big to send at once. Please send fewer pages."
        case "timeout": return "Reading took too long. Please try again with fewer pages."
        case "offline": return offlineWords
        case "stopped": return "Stopped."
        case "empty": return "Please add your plans first."
        case "too-many-tries": return "That is a lot of tries in a short time. Please wait a little and try again."
        case "upload-refused": return "This file could not be added to your design. Please send your design again."
        default: return "We could not read your plans right now. Please try again in a minute."
        }
    }
}

// MARK: - What the functions take and give

/// One plan page as the reader takes it: a JPEG as base64 (no `data:` prefix), its size, and the text on the page.
struct PageImage: Encodable, Equatable, Sendable {
    var index: Int
    var image: String
    var width: Int
    var height: Int
    var text: String?
}

extension PageImage {
    init(index: Int, jpeg: Data, width: Int, height: Int, text: String? = nil) {
        self.init(index: index, image: jpeg.base64EncodedString(), width: width, height: height, text: text)
    }
}

enum PlanRole: String, Codable, Sendable {
    case homeowner, designer, contractor
}

enum PlanFileKind: String, Codable, Sendable {
    case plan, marked, render3d, drawing
}

enum PlanPhotoView: String, Codable, Sendable {
    case angle, front
}

struct CustomerDetails: Codable, Equatable, Sendable {
    var name: String
    var email: String
    var phone: String?
    var address: String?
    var zip: String?
    var timing: String?
    var notes: String?
}

/// A file the customer will upload: at most 40 files, 25 MB each, 120 MB together.
struct UploadRequest: Codable, Equatable, Sendable {
    /// "application/pdf", "image/png", "image/jpeg" or "image/webp".
    var type: String
    var name: String
    var size: Int
    var kind: PlanFileKind

    init(name: String, type: String, size: Int, kind: PlanFileKind) {
        self.name = name
        self.type = type
        self.size = size
        self.kind = kind
    }
}

struct UploadTarget: Codable, Equatable, Sendable {
    var name: String
    var kind: PlanFileKind
    /// Storage path, `<id>/<kind>/<safe name>`.
    var path: String
    /// PUT the file here, once, within 60 minutes of create and before finalize.
    var signedUrl: String
    var token: String
}

/// The body of plan-quote `create`.
struct CreateInput: Encodable, Equatable, Sendable {
    /// Honeypot (always empty) and time on the form in ms (the server wants at least 3000).
    struct SpamGuard: Encodable, Equatable, Sendable {
        var hp: String = ""
        var elapsedMs: Int
        /// Same pace rule as the office email (Sender): never under 3.5 seconds.
        init(elapsed: TimeInterval) {
            elapsedMs = Int(max(elapsed, 3.5) * 1000)
        }
    }

    let action = "create"
    /// Designs sent from the app are never asked to pay (the server's rule for channel "app").
    let channel = "app"
    var spec: ProjectSpec
    var read: PlanRead?
    var customer: CustomerDetails
    var role: PlanRole
    var spamGuard: SpamGuard
    var files: [UploadRequest]

    init(spec: ProjectSpec, read: PlanRead?, customer: CustomerDetails, role: PlanRole, guardElapsed: TimeInterval, files: [UploadRequest]) {
        self.spec = spec
        self.read = read
        self.customer = customer
        self.role = role
        self.spamGuard = SpamGuard(elapsed: guardElapsed)
        self.files = files
    }

    enum CodingKeys: String, CodingKey {
        case action, channel, spec, read, customer, role, files
        case spamGuard = "guard"
    }
}

struct CreateResult: Decodable, Equatable, Sendable {
    var id: String
    var viewToken: String
    /// The server's price for the design (`mid` rounded to whole hundreds). When `handPriced` is set, show no numbers.
    var customerPrice: CustomerPrice
    /// One per accepted file, in the order sent.
    var uploads: [UploadTarget]
    /// Names of files not accepted because the design went over 120 MB.
    var skipped: [String]?
}

/// Which emails have gone out once a design is sent.
struct Emailed: Equatable, Sendable {
    var receipt: Bool
    var owner: Bool
    /// The receipt was held back on purpose: do not retry for it. We have the design either way.
    var receiptLimited: Bool = false
    /// "recipient-limit" or "daily-cap" when `receiptLimited`.
    var receiptReason: String?
}

enum FinalizeOutcome: Equatable, Sendable {
    case done(Emailed)
    /// A second design with payments switched on (never for the app's channel, but the server may say it).
    case paymentNeeded
}

struct RenderResult: Decodable, Equatable, Sendable {
    var key: String
    var areaId: String
    var view: PlanPhotoView
    /// A signed link, valid for 1 day.
    var url: String
    var createdAt: String
    var model: String?
    var draft: Bool?
}

// MARK: - The client

struct PlansAPI: Sendable {
    var session: URLSession
    /// The functions root, ending in `/functions/v1/`.
    var base: URL
    /// The publishable key, sent as `apikey` and as the bearer.
    var key: String
    /// Where the sell table is kept between runs.
    var cacheURL: URL
    /// Seconds to wait before a retry (a dropped read, an upload; uploads wait this times the try number).
    var retryDelay: TimeInterval
    /// Multiplies every wait limit (1 in the app; the checks make it small to see a timeout quickly).
    var timeScale: Double

    /// The saved sell table is used without asking again for this long.
    static let tableFreshFor: TimeInterval = 24 * 3600

    static var defaultCacheURL: URL {
        FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("plans-sell-table.json")
    }

    init(session: URLSession = .shared, base: URL = SupabaseConfig.functionsBase, key: String = SupabaseConfig.publishableKey,
         cacheURL: URL = PlansAPI.defaultCacheURL, retryDelay: TimeInterval = 1, timeScale: Double = 1) {
        self.session = session
        self.base = base
        self.key = key
        self.cacheURL = cacheURL
        self.retryDelay = retryDelay
        self.timeScale = timeScale
    }

    // MARK: plan-read

    /// Is the plan reader switched on? Like the website's checkReader: only an explicit `{"reading": false}`
    /// says off. Any other answer, a network failure or a timeout counts as on (the read itself then says what went wrong).
    func readerOn() async -> Bool {
        let request = makeRequest("plan-read", body: Data(#"{"action":"status"}"#.utf8), timeout: 6)
        guard let (data, _) = try? await send(request, deadline: 6) else { return true }
        return Self.parse(data)?["reading"]?.bool != false
    }

    /// Sorts every page of a big set (small images) and says which are cabinet pages.
    func triage(_ pages: [PageImage]) async throws(PlanError) -> JSONValue {
        try await readCall(ReadBody(action: "triage", pages: pages, context: nil), deadline: 200)
    }

    /// Reads up to 8 large pages. `context` tells the reader what the other reads already found.
    func read(_ pages: [PageImage], context: String?) async throws(PlanError) -> JSONValue {
        try await readCall(ReadBody(action: "read", pages: pages, context: context), deadline: 330)
    }

    // MARK: plan-quote

    /// The unit sell prices the engine prices with. Kept in Caches/plans-sell-table.json and asked again
    /// when older than 24 hours. With no network (or no answer) the saved copy of any age is used;
    /// with none saved it throws `PlanError.noTable`.
    func sellTable() async throws(PlanError) -> JSONValue {
        let saved = loadSavedTable()
        if let saved, saved.age < Self.tableFreshFor { return saved.table }
        do {
            let table = try await fetchTable()
            saveTable(table)
            return table
        } catch {
            if let saved { return saved.table }
            throw .noTable
        }
    }

    func create(_ input: CreateInput) async throws(PlanError) -> CreateResult {
        try await quoteCall("plan-quote", input, deadline: 30)
    }

    /// PUTs a file to its signed link. "Already there" (409) counts as done. Network errors, 408, 429 and 5xx are
    /// tried 3 times in all; a link the database refused is final (`upload-refused`): send the design again.
    func upload(_ data: Data, to url: URL, contentType: String) async throws(PlanError) {
        let attempts = 3
        var lastStatus = 0
        for attempt in 0..<attempts {
            var request = URLRequest(url: url)
            request.httpMethod = "PUT"
            request.timeoutInterval = 120
            request.setValue(contentType, forHTTPHeaderField: "Content-Type")
            // The signed link carries its own token: the app's key is not sent to the storage host.
            do {
                let (body, response) = try await send(request, body: data, deadline: 900)
                let status = response.statusCode
                if (200..<300).contains(status) || status == 409 { return }
                lastStatus = status
                let text = status == 400 || status >= 500 ? String(decoding: body, as: UTF8.self) : ""
                if status == 400, text.range(of: "duplicate|already exists", options: [.regularExpression, .caseInsensitive]) != nil { return }
                if text.contains("P0001") {
                    throw PlanError(code: "upload-refused", words: "This file could not be added to your design. Please send your design again.", status: status)
                }
                if !(status == 408 || status == 429 || status >= 500) {
                    throw PlanError(
                        code: status == 413 ? "too-big" : "failed",
                        words: status == 413 ? "This file is too big. Each file can be up to 25 MB." : "We could not upload this file. Please check it is a PDF or a picture.",
                        status: status)
                }
            } catch let failure as Failure {
                if failure == .stopped { throw PlanError(code: "stopped", status: 0) }
                lastStatus = 0
            } catch let error as PlanError {
                throw error
            } catch {
                lastStatus = 0
            }
            if attempt < attempts - 1 { try? await Task.sleep(nanoseconds: UInt64(retryDelay * Double(attempt + 1) * 1e9)) }
        }
        throw PlanError(code: lastStatus == 0 ? "offline" : "failed", words: "We could not upload your files. Please check your connection and try again.", status: lastStatus)
    }

    /// After the uploads: marks the design sent and emails the customer and the office (once).
    /// `skipMissing` sends it even when some file did not upload.
    func finalize(id: String, viewToken: String, skipMissing: Bool = false) async throws(PlanError) -> FinalizeOutcome {
        let answer: JSONValue = try await quoteCall("plan-quote", QuoteBody(action: "finalize", id: id, viewToken: viewToken, skipMissing: skipMissing ? true : nil), deadline: 60)
        if answer["ok"]?.bool == false, answer["payment"]?["needed"]?.bool == true { return .paymentNeeded }
        guard answer["ok"]?.bool == true else { throw PlanError(code: "failed", words: Self.quoteWords(502), status: 502) }
        let emailed = answer["emailed"]
        return .done(Emailed(
            receipt: emailed?["receipt"]?.bool ?? false,
            owner: emailed?["owner"]?.bool ?? false,
            receiptLimited: answer["receiptLimited"]?.bool ?? false,
            receiptReason: answer["receiptReason"]?.string))
    }

    // MARK: plan-render

    /// Makes the AI photo of one room (after finalize). Can take up to a couple of minutes.
    func renderPhoto(id: String, viewToken: String, areaId: String, view: PlanPhotoView,
                     finishImage: String? = nil, counterImage: String? = nil, hardware: Materials.Hardware? = nil) async throws(PlanError) -> RenderResult {
        try await quoteCall("plan-render", RenderBody(id: id, viewToken: viewToken, areaId: areaId, view: view, finishImage: finishImage, counterImage: counterImage, hardware: hardware), deadline: 170)
    }

    // MARK: - Bodies

    private struct ReadBody: Encodable {
        var action: String
        var pages: [PageImage]
        var context: String?
    }

    private struct QuoteBody: Encodable {
        var action: String
        var id: String?
        var viewToken: String?
        var skipMissing: Bool?
    }

    private struct RenderBody: Encodable {
        var id: String
        var viewToken: String
        var areaId: String
        var view: PlanPhotoView
        var finishImage: String?
        var counterImage: String?
        var hardware: Materials.Hardware?
    }

    // MARK: - Talking to a function

    /// Why a request did not get an answer.
    private enum Failure: Error, Equatable {
        case stopped, timedOut, offline
    }

    private func makeRequest(_ function: String, body: Data, timeout: TimeInterval) -> URLRequest {
        var request = URLRequest(url: base.appendingPathComponent(function))
        request.httpMethod = "POST"
        request.timeoutInterval = timeout
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue(key, forHTTPHeaderField: "apikey")
        request.setValue("Bearer \(key)", forHTTPHeaderField: "Authorization")
        request.httpBody = body
        return request
    }

    private enum Raced: Sendable {
        case reply(Data, URLResponse)
        case late
    }

    /// Sends the request, and gives up after `deadline` seconds in all. (URLRequest.timeoutInterval only
    /// limits the silence between bytes, and the reader streams spaces to keep the line open.)
    private func send(_ request: URLRequest, body: Data? = nil, deadline: TimeInterval) async throws(Failure) -> (Data, HTTPURLResponse) {
        let raced: Raced
        do {
            raced = try await withThrowingTaskGroup(of: Raced.self) { group in
                group.addTask {
                    if let body {
                        let (data, response) = try await session.upload(for: request, from: body)
                        return .reply(data, response)
                    }
                    let (data, response) = try await session.data(for: request)
                    return .reply(data, response)
                }
                group.addTask {
                    try await Task.sleep(nanoseconds: UInt64(deadline * timeScale * 1e9))
                    return .late
                }
                defer { group.cancelAll() }
                guard let first = try await group.next() else { throw URLError(.unknown) }
                return first
            }
        } catch {
            if Task.isCancelled { throw .stopped }
            if let urlError = error as? URLError {
                if urlError.code == .cancelled { throw .stopped }
                if urlError.code == .timedOut { throw .timedOut }
            }
            throw .offline
        }
        guard case .reply(let data, let response) = raced else { throw .timedOut }
        guard let http = response as? HTTPURLResponse else { throw .offline }
        return (data, http)
    }

    /// The JSON object in an answer, or nil. Leading whitespace is fine: the reader streams spaces first.
    static func parse(_ data: Data) -> JSONValue? {
        guard let value = try? JSONValue.parse(data), case .object = value else { return nil }
        return value
    }

    // MARK: plan-read calls

    private static let readCodes = ["busy", "off", "limit", "too-big", "invalid", "timeout", "failed"]

    private static func codeFor(_ status: Int, tooMany: String) -> String {
        switch status {
        case 0: return "offline"
        case 413: return "too-big"
        case 429: return tooMany
        case 400: return "invalid"
        case 504, 524: return "timeout"
        default: return "failed"
        }
    }

    private static func readWords(_ status: Int) -> String {
        switch status {
        case 413: return PlanError.defaultWords("too-big")
        case 429: return PlanError.defaultWords("limit")
        case 504, 524: return PlanError.defaultWords("timeout")
        default: return "We could not read your plans right now. Please try again in a minute."
        }
    }

    /// A failed read, and whether the function itself said so (it already retried the model: we do not).
    private struct ReadFailure: Error {
        var error: PlanError
        var fromServer: Bool
    }

    /// Reads an answer exactly like readPlans.ts `callOnce`: an error is a non-2xx status, an answer that is
    /// not a JSON object, or an `error` text, which can come inside a 200 after the streamed spaces.
    private static func readAnswer(status: Int, body: Data) -> Result<JSONValue, ReadFailure> {
        let ok = (200..<300).contains(status)
        let object = parse(body)
        let message = object?["error"]?.string.flatMap { $0.isEmpty ? nil : $0 }
        if ok, let object, object["error"]?.string == nil { return .success(object) }
        // A 200 that carries an error says its own status; without one it counts as a bad gateway.
        let said = object?["status"].flatMap { $0.double ?? Double($0.string ?? "") }.flatMap { Int(exactly: $0) } ?? 0
        let failedStatus = !ok ? status : (said != 0 ? said : 502)
        let code = object?["code"]?.string.flatMap { readCodes.contains($0) ? $0 : nil }
        let words = code == "busy" ? (message ?? PlanError.busyWords) : (message ?? readWords(failedStatus))
        let error = PlanError(code: code ?? codeFor(failedStatus, tooMany: "limit"), words: words, status: failedStatus)
        return .failure(ReadFailure(error: error, fromServer: code != nil))
    }

    private func readOnce(_ body: Data, deadline: TimeInterval) async throws(ReadFailure) -> JSONValue {
        let request = makeRequest("plan-read", body: body, timeout: deadline)
        let reply: (Data, HTTPURLResponse)
        do {
            reply = try await send(request, deadline: deadline)
        } catch {
            switch error {
            case .stopped: throw ReadFailure(error: PlanError(code: "stopped"), fromServer: false)
            case .timedOut: throw ReadFailure(error: PlanError(code: "timeout", status: 504), fromServer: false)
            case .offline: throw ReadFailure(error: PlanError(code: "offline"), fromServer: false)
            }
        }
        switch Self.readAnswer(status: reply.1.statusCode, body: reply.0) {
        case .success(let value): return value
        case .failure(let failure): throw failure
        }
    }

    /// One call. Retried once, only when the function never answered with its own error: a dropped
    /// connection or a gateway error.
    private func readCall(_ body: some Encodable, deadline: TimeInterval) async throws(PlanError) -> JSONValue {
        let data: Data
        do {
            data = try JSONEncoder().encode(body)
        } catch {
            throw PlanError(code: "invalid", words: "We could not prepare these pages. Please try again.", status: 0)
        }
        do {
            return try await readOnce(data, deadline: deadline)
        } catch {
            let retry = !Task.isCancelled && !error.fromServer
                && (error.error.code == "offline" || (error.error.code == "failed" && error.error.status >= 500))
            guard retry else { throw error.error }
        }
        try? await Task.sleep(nanoseconds: UInt64(retryDelay * 1e9))
        do {
            return try await readOnce(data, deadline: deadline)
        } catch {
            throw error.error
        }
    }

    // MARK: plan-quote and plan-render calls

    private static func quoteWords(_ status: Int) -> String {
        switch status {
        case 429: return "That is a lot of tries in a short time. Please wait a little and try again."
        case 404: return "We could not find that design. Please check the link."
        case 413: return "That is too much in one go. Please send fewer pages."
        default: return "We could not reach Green Cabinets right now. Please try again in a minute."
        }
    }

    /// POSTs `body` to plan-quote or plan-render. A non-2xx answer becomes a PlanError with the server's
    /// own words and `code` (they are always safe to show).
    private func quoteCall<T: Decodable>(_ function: String, _ body: some Encodable, deadline: TimeInterval) async throws(PlanError) -> T {
        let data: Data
        do {
            data = try JSONEncoder().encode(body)
        } catch {
            throw PlanError(code: "invalid", words: "We could not prepare that. Please try again.", status: 0)
        }
        let reply: (Data, HTTPURLResponse)
        do {
            reply = try await send(makeRequest(function, body: data, timeout: deadline), deadline: deadline)
        } catch {
            switch error {
            case .stopped: throw PlanError(code: "stopped")
            case .timedOut: throw PlanError(code: "timeout", words: "That took too long. Please check your connection and try again.", status: 504)
            case .offline: throw PlanError(code: "offline")
            }
        }
        let status = reply.1.statusCode
        guard (200..<300).contains(status) else {
            let object = Self.parse(reply.0)
            let words = object?["error"]?.string.flatMap { $0.isEmpty ? nil : $0 } ?? Self.quoteWords(status)
            throw PlanError(code: object?["code"]?.string ?? Self.codeFor(status, tooMany: "too-many-tries"), words: words, status: status)
        }
        do {
            return try JSONDecoder().decode(T.self, from: reply.0)
        } catch {
            throw PlanError(code: "failed", words: Self.quoteWords(502), status: 502)
        }
    }

    // MARK: The sell table

    private func fetchTable() async throws(PlanError) -> JSONValue {
        let table: JSONValue = try await quoteCall("plan-quote", QuoteBody(action: "table"), deadline: 20)
        guard case .object(let units)? = table["units"], !units.isEmpty else { throw .noTable }
        return table
    }

    private func loadSavedTable() -> (table: JSONValue, age: TimeInterval)? {
        guard let data = try? Data(contentsOf: cacheURL),
              let table = try? JSONValue.parse(data), case .object(let units)? = table["units"], !units.isEmpty else { return nil }
        let modified = (try? FileManager.default.attributesOfItem(atPath: cacheURL.path)[.modificationDate]) as? Date
        return (table, modified.map { Date().timeIntervalSince($0) } ?? .infinity)
    }

    private func saveTable(_ table: JSONValue) {
        guard let data = try? JSONEncoder().encode(table) else { return }
        try? FileManager.default.createDirectory(at: cacheURL.deletingLastPathComponent(), withIntermediateDirectories: true)
        try? data.write(to: cacheURL, options: .atomic)
    }
}
