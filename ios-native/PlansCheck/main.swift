// Price my plans: checks for the UI-free core in GreenCabinets/Plans/Core.
//
//   ios-native/scripts/plans-check.sh            offline checks (fixtures and stubbed network)
//   ios-native/scripts/plans-check.sh --live     also asks the real functions (status and table only)
//
// Prints "PASS n" and exits 0, or "FAIL <check>: <reason>" for the first failure and exits 1.
// Never prints the sell table's values: only counts.
import Foundation

struct Failure: Error, CustomStringConvertible {
    let description: String
    init(_ description: String) { self.description = description }
}

func expect(_ ok: Bool, _ message: @autoclosure () -> String) throws {
    if !ok { throw Failure(message()) }
}

func expectEqual<T: Equatable>(_ a: T, _ b: T, _ what: String) throws {
    if a != b { throw Failure("\(what): got \(a), wanted \(b)") }
}

// ---------------------------------------------------------------- a stub network

/// A URLProtocol that answers every request from `handler` (or fails it), and keeps a log.
final class Stub: URLProtocol {
    struct Reply {
        var status: Int = 200
        var body: Data = Data()
        var failure: URLError.Code?
        /// Never answers (until the request is cancelled).
        var hang = false
        init(status: Int = 200, body: String = "", failure: URLError.Code? = nil, hang: Bool = false) {
            self.status = status
            self.body = Data(body.utf8)
            self.failure = failure
            self.hang = hang
        }
    }
    struct Seen {
        var request: URLRequest
        var body: Data
    }

    private static let lock = NSLock()
    nonisolated(unsafe) private static var handler: ((Seen) -> Reply)?
    nonisolated(unsafe) private static var seen: [Seen] = []

    static func install(_ handler: @escaping (Seen) -> Reply) {
        lock.lock(); defer { lock.unlock() }
        self.handler = handler
        seen = []
    }
    static var log: [Seen] {
        lock.lock(); defer { lock.unlock() }
        return seen
    }
    static func session() -> URLSession {
        let cfg = URLSessionConfiguration.ephemeral
        cfg.protocolClasses = [Stub.self]
        return URLSession(configuration: cfg)
    }

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() {
        var body = request.httpBody ?? Data()
        if body.isEmpty, let stream = request.httpBodyStream {
            stream.open()
            defer { stream.close() }
            var buffer = [UInt8](repeating: 0, count: 64 * 1024)
            while stream.hasBytesAvailable {
                let n = stream.read(&buffer, maxLength: buffer.count)
                if n <= 0 { break }
                body.append(buffer, count: n)
            }
        }
        let item = Seen(request: request, body: body)
        Stub.lock.lock()
        Stub.seen.append(item)
        let h = Stub.handler
        Stub.lock.unlock()
        let reply = h?(item) ?? Reply(failure: .notConnectedToInternet)
        if reply.hang { return }
        if let code = reply.failure {
            client?.urlProtocol(self, didFailWithError: URLError(code))
            return
        }
        let resp = HTTPURLResponse(url: request.url!, statusCode: reply.status, httpVersion: "HTTP/1.1", headerFields: nil)!
        client?.urlProtocol(self, didReceive: resp, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: reply.body)
        client?.urlProtocolDidFinishLoading(self)
    }
    override func stopLoading() {}
}

/// The error a PlansAPI call throws, or a failure when it does not throw one.
func planError(_ what: String, _ body: () async throws -> Void) async throws -> PlanError {
    do {
        try await body()
    } catch let e as PlanError {
        return e
    }
    throw Failure("\(what) did not throw")
}

/// The one item a check expects (one request the stub saw, one room ...).
func expectOne<T>(_ items: [T]) throws -> T {
    guard items.count == 1, let one = items.first else { throw Failure("wanted exactly one, got \(items.count)") }
    return one
}

/// A counter the stub's handler can use from its loading thread.
final class Counter: @unchecked Sendable {
    private let lock = NSLock()
    private var n = 0
    /// The count so far, without counting.
    func peek() -> Int {
        lock.lock(); defer { lock.unlock() }
        return n
    }
    /// The count before this call.
    func next() -> Int {
        lock.lock(); defer { lock.unlock() }
        n += 1
        return n - 1
    }
}

func json(_ text: String) throws -> JSONValue {
    try JSONDecoder().decode(JSONValue.self, from: Data(text.utf8))
}

func jsonOf<T: Encodable>(_ value: T) throws -> JSONValue {
    try JSONDecoder().decode(JSONValue.self, from: JSONEncoder().encode(value))
}

/// Where two JSON values first differ, as a path like `kitchen.cabinets[1].qty`, or nil when they are equal.
func firstDifference(_ a: JSONValue, _ b: JSONValue, _ path: String = "") -> String? {
    switch (a, b) {
    case (.object(let x), .object(let y)):
        for key in Set(x.keys).union(y.keys).sorted() {
            switch (x[key], y[key]) {
            case (let l?, let r?): if let d = firstDifference(l, r, path.isEmpty ? key : "\(path).\(key)") { return d }
            case (.some, nil): return "\(path.isEmpty ? key : "\(path).\(key)") is missing after"
            default: return "\(path.isEmpty ? key : "\(path).\(key)") appeared"
            }
        }
        return nil
    case (.array(let x), .array(let y)):
        if x.count != y.count { return "\(path) has \(x.count) items, then \(y.count)" }
        for (i, pair) in zip(x, y).enumerated() {
            if let d = firstDifference(pair.0, pair.1, "\(path)[\(i)]") { return d }
        }
        return nil
    default:
        return a == b ? nil : "\(path): \(a) became \(b)"
    }
}

/// Decodes `text` as T, encodes it back and wants the same JSON (nothing dropped, nothing added).
func roundTrip<T: Codable>(_ type: T.Type, _ text: String, _ what: String) throws {
    let value = try JSONDecoder().decode(T.self, from: Data(text.utf8))
    if let d = firstDifference(try json(text), try jsonOf(value)) { throw Failure("\(what): round trip changed the JSON at \(d)") }
}

struct PriceArgs: Encodable {
    var spec: ProjectSpec
    var table: JSONValue
}

// ---------------------------------------------------------------- the checks

@main
@MainActor
struct PlansCheck {
    static var passed = 0

    static func check(_ name: String, _ body: () async throws -> Void) async {
        do {
            try await body()
            passed += 1
        } catch {
            print("FAIL \(name): \(error)")
            exit(1)
        }
    }

    static func main() async {
        let args = CommandLine.arguments
        // The memory check makes its big PDF in a child process (see PlanFilesChecks.swift).
        if args.count == 3, args[1] == "--make-big-pdf" { makeBigPDFAndExit(args[2]) }
        guard args.count >= 2 else {
            print("usage: plans-check <path to plans-engine.js> [--live]")
            exit(2)
        }
        let enginePath = URL(fileURLWithPath: args[1])
        let live = args.dropFirst(2).contains("--live")
        let fixtures = URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("fixtures")
        func fixture(_ name: String) throws -> Data { try Data(contentsOf: fixtures.appendingPathComponent(name)) }

        let temp = FileManager.default.temporaryDirectory.appendingPathComponent("plans-check-\(UUID().uuidString)")
        try? FileManager.default.createDirectory(at: temp, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: temp) }
        func freshCache() -> URL { temp.appendingPathComponent("\(UUID().uuidString)/plans-sell-table.json") }

        func api(_ cache: URL? = nil, timeScale: Double = 1) -> PlansAPI {
            PlansAPI(session: Stub.session(), base: URL(string: "https://example.test/functions/v1/")!, key: "test-key", cacheURL: cache ?? freshCache(), retryDelay: 0, timeScale: timeScale)
        }
        let onePage = [PageImage(index: 0, jpeg: Data([0xFF, 0xD8, 0xFF]), width: 10, height: 20, text: nil)]

        // ------------------------------------------------------------ the engine

        var loaded: PlansEngine?
        await check("engine loads the bundle") {
            loaded = try PlansEngine(scriptURL: enginePath)
        }
        guard let engine = loaded else { exit(1) }

        await check("engine without a script file throws") {
            do {
                _ = try PlansEngine(scriptURL: temp.appendingPathComponent("missing.js"))
                throw Failure("did not throw")
            } catch is PlansEngineError {}
        }

        await check("version has a commit") {
            let v: JSONValue = try engine.call("version")
            guard case .string(let commit)? = v["commit"] else { throw Failure("no commit in \(v)") }
            try expect(!commit.isEmpty, "commit is empty")
        }

        await check("makeArea kitchen has walls") {
            let area: Area = try engine.call("makeArea", ["kind": "kitchen"])
            try expectEqual(area.kind, .kitchen, "kind")
            try expect(!(area.kitchen?.walls.isEmpty ?? true), "kitchen.walls is empty")
        }

        await check("unknown call is a script error") {
            do {
                let _: JSONValue = try engine.call("noSuchCall")
                throw Failure("did not throw")
            } catch PlansEngineError.script(let message) {
                try expect(!message.isEmpty, "empty message")
            }
        }

        await check("wrong result type is a decode error") {
            do {
                let _: Area = try engine.call("version")
                throw Failure("did not throw")
            } catch PlansEngineError.decode {}
        }

        await check("layout of a kitchen has runs and checks") {
            let area: Area = try engine.call("makeArea", ["kind": "kitchen"])
            let layout: AreaLayout = try engine.call("layout", ["area": area])
            try expectEqual(layout.areaId, area.id, "areaId")
            try expect(!layout.runs.isEmpty, "no runs")
            try expect(!layout.checks.isEmpty, "no checks")
            try expect(layout.runs.allSatisfy { $0.length > 0 }, "a run has no length")
        }

        await check("drawings come back as svg") {
            let spec = try JSONDecoder().decode(ProjectSpec.self, from: fixture("spec-kitchen-vanity.json"))
            struct Args: Encodable { var area: Area; var spec: ProjectSpec }
            let drawings: [Drawing] = try engine.call("drawings", Args(area: spec.areas[0], spec: spec))
            try expect(drawings.count >= 2, "wanted a plan and an elevation, got \(drawings.count)")
            try expect(drawings.allSatisfy { $0.svg.contains("<svg") && $0.width > 0 && $0.height > 0 }, "a drawing is not an svg")
        }

        await check("catalog and finish decode") {
            let catalog: Catalog = try engine.call("catalog")
            try expectEqual(catalog.doors.count, 3, "doors")
            try expectEqual(catalog.hardware.count, 4, "hardware")
            try expect(!catalog.finishTabs.isEmpty && !catalog.counters.isEmpty && !catalog.paints.isEmpty, "empty catalog lists")
            try expect(catalog.finishTabs.allSatisfy { !$0.items.isEmpty }, "an empty finish tab")
            let finish: FinishInfo? = try engine.call("finish", ["id": "shinnoki-s4-pure-walnut"])
            try expectEqual(finish?.name, "Pure Walnut", "finish name")
            try expectEqual(finish?.woodgrain, true, "woodgrain")
            let none: FinishInfo? = try engine.call("finish", ["id": "no-such-finish"])
            try expect(none == nil, "an unknown finish should be nil")
        }

        // ------------------------------------------------------------ types

        await check("round trip: a reader-shaped kitchen keeps every field") {
            try roundTrip(Area.self, """
            {"id":"k2","kind":"kitchen","name":"Typical unit kitchen",
             "kitchen":{"shape":"U","walls":[120,96.5,120],"uppers":true,"upperHeight":42,"ceiling":108,"tallUnits":2,
               "island":{"length":72,"depth":36,"seats":true},
               "peninsula":{"length":48,"depth":30,"seats":false},
               "appliances":{"sink":true,"dishwasher":true,"range":true,"rangeWidth":36,"fridge":true,"fridgeWidth":42,"hood":true},
               "cabinets":[
                 {"code":"SB36","kind":"base","width":36,"height":34.5,"depth":24,"qty":1,"label":"Sink base 36 in","confidence":0.4},
                 {"code":"W3036","kind":"wall","width":36,"qty":2},
                 {"code":"TP302494.8","kind":"tall","width":30,"height":94.8,"qty":1}]},
             "materials":{"door":"slim-shaker","counter":"own"},
             "sources":[{"page":3,"box":[120,80,640.5,420]},{"page":4,"box":[0,0,1000,1000]}],
             "confidence":0.85,"check":"Please check the island length","notes":"From the finish schedule","count":8}
            """, "kitchen")
        }

        await check("round trip: every other room kind") {
            try roundTrip(Area.self, """
            {"id":"v1","kind":"vanity","name":"Primary bath vanity","vanity":{"width":60,"depth":21,"sinks":2,"mount":"standing","height":34.5},
             "sources":[{"page":0,"box":[1,2,3,4]}],"confidence":1,"check":"Please check the width","count":3}
            """, "vanity")
            try roundTrip(Area.self, """
            {"id":"c1","kind":"closet","name":"Hall closet","closet":{"type":"walk-in","walls":[72,60,72],"height":96,"doors":false},
             "materials":{"door":"slab","finish":"tafisa-muse","counter":"none","hardware":"push"}}
            """, "closet")
            try roundTrip(Area.self, """
            {"id":"p1","kind":"paneling","name":"Wall paneling","paneling":{"length":144,"height":96,"style":"fluted"},"notes":"Behind the sofa"}
            """, "paneling")
            try roundTrip(Area.self, """
            {"id":"b1","kind":"builtin","name":"Bookcase","builtin":{"type":"mudroom","length":96,"height":90,"depth":18}}
            """, "builtin")
            try roundTrip(Area.self, """
            {"id":"r1","kind":"bar","name":"Bar","bar":{"length":120,"backBar":true,"seats":true},"materials":{"hardware":"black"}}
            """, "bar")
        }

        await check("round trip: a whole spec and a plan read") {
            try roundTrip(ProjectSpec.self, """
            {"version":1,"areas":[{"id":"a1","kind":"bar","name":"Bar","bar":{"length":120,"backBar":false,"seats":true},"count":2}],
             "materials":{"door":"shaker","finish":"paint:navy","counter":"raphael-montreux","hardware":"steel"},
             "source":{"pages":42,"files":3,"read":"partial","skipped":4},"projectType":"business","install":false,
             "extras":[{"id":"e1","label":"Trim","price":450,"cost":200},{"id":"e2","label":"Delivery","price":-50}]}
            """, "spec")
            try roundTrip(PlanRead.self, """
            {"pages":[{"index":0,"kind":"cabinet-plan","title":"Kitchen plan","scale":"1/4 in","millwork":true,"score":0.9,"areas":["Kitchen"]},
                      {"index":1,"kind":"other","millwork":false}],
             "areas":[{"id":"k1","kind":"vanity","name":"Vanity","vanity":{"width":36,"depth":21,"sinks":1,"mount":"floating"}}],
             "notes":["Designer: A. B."],"model":"gemini-3.5-flash",
             "source":{"pages":12,"files":2,"read":"partial","skipped":3},"projectType":"home","partial":true,
             "skippedPages":[4,5],"failedPages":[7],"failedCode":"busy"}
            """, "plan read")
        }

        await check("JSONValue keeps numbers, nulls and nesting") {
            let text = #"{"a":[1,2.5,-3e2,null,true,"x"],"b":{"c":{}},"d":"é\n"}"#
            let value = try json(text)
            try expectEqual(try jsonOf(value), value, "re-encoded")
            try expectEqual(value["d"], .string("é\n"), "string")
            try expectEqual(value["a"]?.array?.count, 6, "array count")
        }

        await check("every kind of room the engine makes survives Swift") {
            for kind in AreaKind.allCases {
                let raw: JSONValue = try engine.call("makeArea", ["kind": kind.rawValue])
                let area: Area = try raw.decoded()
                if let d = firstDifference(raw, try jsonOf(area)) { throw Failure("\(kind): Swift changed the engine's room at \(d)") }
                let layout: AreaLayout = try engine.call("layout", ["area": area])
                try expectEqual(layout.kind, kind, "layout kind")
                try expect(!layout.runs.isEmpty, "\(kind) layout has no runs")
                let completed: Area = try engine.call("completeArea", ["area": area])
                try expectEqual(completed.kind, kind, "completed kind")
            }
        }

        await check("specFromRead keeps what the reader set") {
            var kitchen: Area = try engine.call("makeArea", ["kind": "kitchen"])
            kitchen.sources = [SourceBox(page: 2, box: [100, 50, 600.5, 400])]
            kitchen.confidence = 0.8
            kitchen.check = "Please check the island length"
            kitchen.count = 2
            kitchen.notes = "From the schedule"
            let read = PlanRead(
                pages: [PlanPage(index: 2, kind: .cabinetPlan, title: "Kitchen", scale: nil, millwork: true, score: 0.9, areas: ["Kitchen"])],
                areas: [kitchen], notes: [], model: "m", source: ReadSource(pages: 3, files: 1, read: .ai, skipped: nil),
                projectType: .home, partial: false, skippedPages: nil, failedPages: nil, failedCode: nil)
            struct Args: Encodable { var spec: ProjectSpec; var read: PlanRead; var totalPages: Int; var planFileCount: Int }
            let empty = try JSONDecoder().decode(ProjectSpec.self, from: fixture("spec-kitchen-vanity.json"))
            var blank = empty
            blank.areas = []
            let spec: ProjectSpec = try engine.call("specFromRead", Args(spec: blank, read: read, totalPages: 3, planFileCount: 1))
            let got = try expectOne(spec.areas)
            try expectEqual(got.sources, kitchen.sources, "sources")
            try expectEqual(got.confidence, 0.8, "confidence")
            try expectEqual(got.check, kitchen.check, "check")
            try expectEqual(got.count, 2, "count")
            try expectEqual(spec.source?.pages, 3, "source pages")
            try expectEqual(spec.source?.files, 1, "source files")
        }

        await check("stopping a task stops its request") {
            Stub.install { _ in Stub.Reply(hang: true) }
            let client = api()
            let task = Task { () -> PlanError? in
                do { _ = try await client.read(onePage, context: nil); return nil } catch let e as PlanError { return e } catch { return nil }
            }
            for _ in 0..<200 where Stub.log.isEmpty { try await Task.sleep(nanoseconds: 10_000_000) }
            try expect(!Stub.log.isEmpty, "the request never started")
            task.cancel()
            let error = await task.value
            try expectEqual(error?.code, "stopped", "code")
            try expectEqual(Stub.log.count, 1, "a stopped read is not retried")
        }

        await check("a request that never answers times out") {
            Stub.install { _ in Stub.Reply(hang: true) }
            var e = try await planError("read") { _ = try await api(timeScale: 0.005).read(onePage, context: nil) }
            try expectEqual(e.code, "timeout", "read code")
            try expectEqual(e.status, 504, "read status")
            try expectEqual(await api(timeScale: 0.01).readerOn(), true, "readerOn when the status call hangs")
            Stub.install { _ in Stub.Reply(hang: true) }
            e = try await planError("table") { _ = try await api(timeScale: 0.01).sellTable() }
            try expectEqual(e, PlanError.noTable, "table")
            e = try await planError("create") {
                let spec = try JSONDecoder().decode(ProjectSpec.self, from: fixture("spec-kitchen-vanity.json"))
                _ = try await api(timeScale: 0.01).create(CreateInput(spec: spec, read: nil, customer: CustomerDetails(name: "A", email: "a@example.test"), role: .designer, guardElapsed: 5, files: []))
            }
            try expectEqual(e.code, "timeout", "create code")
        }

        // ------------------------------------------------------------ prices (fixtures from the example rates)

        await check("price of the fixture spec equals the expected JSON") {
            let spec = try JSONDecoder().decode(ProjectSpec.self, from: fixture("spec-kitchen-vanity.json"))
            let table = try JSONDecoder().decode(JSONValue.self, from: fixture("table.json"))
            let expected = try JSONDecoder().decode(JSONValue.self, from: fixture("price-expected.json"))
            let raw: JSONValue = try engine.call("price", PriceArgs(spec: spec, table: table))
            try expectEqual(raw, expected, "price JSON")
            let typed: CustomerPrice? = try engine.call("price", PriceArgs(spec: spec, table: table))
            try expectEqual(try jsonOf(typed), expected, "price through CustomerPrice")
            try expectEqual(typed?.areas.map(\.areaId), ["k1", "v1"], "area ids")
            try expectEqual(typed?.install?.included, true, "install included")
        }

        await check("price with no rooms is nil") {
            var spec = try JSONDecoder().decode(ProjectSpec.self, from: fixture("spec-kitchen-vanity.json"))
            spec.areas = []
            let table = try JSONDecoder().decode(JSONValue.self, from: fixture("table.json"))
            let typed: CustomerPrice? = try engine.call("price", PriceArgs(spec: spec, table: table))
            try expect(typed == nil, "wanted nil")
        }

        // ------------------------------------------------------------ errors from the functions

        await check("a busy error inside a 200 after leading spaces is a PlanError") {
            Stub.install { _ in Stub.Reply(status: 200, body: "   {\"error\":\"busy\",\"status\":503,\"code\":\"busy\"}") }
            let e = try await planError("read") { _ = try await api().read(onePage, context: nil) }
            try expectEqual(e.code, "busy", "code")
            try expectEqual(e.status, 503, "status")
            try expectEqual(e.words, "busy", "the function's own words are kept")
            try expectEqual(Stub.log.count, 1, "a function's own error must not be retried")
        }

        await check("read errors follow callOnce") {
            // An error with its own words keeps them.
            Stub.install { _ in Stub.Reply(status: 200, body: " {\"error\":\"Plans are off.\",\"status\":503,\"code\":\"off\"}") }
            var e = try await planError("off") { _ = try await api().triage(onePage) }
            try expectEqual(e.code, "off", "off code")
            try expectEqual(e.words, "Plans are off.", "off words")
            // An unknown code is dropped: the status decides.
            Stub.install { _ in Stub.Reply(status: 429, body: "{\"error\":\"Slow down\",\"code\":\"weird\"}") }
            e = try await planError("429") { _ = try await api().read(onePage, context: "ctx") }
            try expectEqual(e.code, "limit", "429 code")
            try expectEqual(e.status, 429, "429 status")
            try expectEqual(e.words, "Slow down", "429 words")
            // No body at all: friendly words by status.
            Stub.install { _ in Stub.Reply(status: 413, body: "") }
            e = try await planError("413") { _ = try await api().read(onePage, context: nil) }
            try expectEqual(e.code, "too-big", "413 code")
            try expectEqual(e.words, "These pages are too big to send at once. Please send fewer pages.", "413 words")
            // An error in a 200 with no status counts as 502.
            Stub.install { _ in Stub.Reply(status: 200, body: "{\"error\":\"Something broke.\"}") }
            e = try await planError("200 error") { _ = try await api().read(onePage, context: nil) }
            try expectEqual(e.status, 502, "default status")
            try expectEqual(e.code, "failed", "default code")
            // A busy error with no words gets the busy words.
            Stub.install { _ in Stub.Reply(status: 503, body: "{\"code\":\"busy\"}") }
            e = try await planError("busy") { _ = try await api().read(onePage, context: nil) }
            try expectEqual(e.words, PlanError.busyWords, "busy words")
        }

        await check("a dropped connection is retried once, then offline") {
            Stub.install { _ in Stub.Reply(failure: .networkConnectionLost) }
            let e = try await planError("read") { _ = try await api().read(onePage, context: nil) }
            try expectEqual(e.code, "offline", "code")
            try expectEqual(e.status, 0, "status")
            try expectEqual(Stub.log.count, 2, "tries")
        }

        await check("a good read comes back as JSON, with the right request") {
            Stub.install { _ in Stub.Reply(status: 200, body: "  \n {\"pages\":[],\"areas\":[],\"notes\":[],\"model\":\"m\"}") }
            let value = try await api().read(onePage, context: "Already found: Kitchen")
            try expectEqual(value["model"], .string("m"), "model")
            let seen = try expectOne(Stub.log)
            try expectEqual(seen.request.url?.absoluteString, "https://example.test/functions/v1/plan-read", "url")
            try expectEqual(seen.request.httpMethod, "POST", "method")
            try expectEqual(seen.request.value(forHTTPHeaderField: "apikey"), "test-key", "apikey")
            try expectEqual(seen.request.value(forHTTPHeaderField: "Authorization"), "Bearer test-key", "authorization")
            try expect(seen.request.value(forHTTPHeaderField: "Origin") == nil, "an Origin header was sent")
            let body = try JSONDecoder().decode(JSONValue.self, from: seen.body)
            try expectEqual(body["action"], .string("read"), "action")
            try expectEqual(body["context"], .string("Already found: Kitchen"), "context")
            try expectEqual(body["pages"]?.array?.first?["index"], .number(0), "page index")
            try expectEqual(body["pages"]?.array?.first?["image"], .string("/9j/"), "page image is base64 with no data: prefix")
            try expect(body["pages"]?.array?.first?["text"] == nil, "nil text must be left out")
        }

        await check("readerOn: only an explicit reading:false is off") {
            Stub.install { _ in Stub.Reply(status: 200, body: "{\"reading\":true}") }
            try expectEqual(await api().readerOn(), true, "on")
            let seen = try expectOne(Stub.log)
            try expectEqual(try JSONDecoder().decode(JSONValue.self, from: seen.body)["action"], .string("status"), "action")
            Stub.install { _ in Stub.Reply(status: 200, body: "{\"reading\":false}") }
            try expectEqual(await api().readerOn(), false, "off")
            Stub.install { _ in Stub.Reply(status: 200, body: "not json") }
            try expectEqual(await api().readerOn(), true, "a body that is not JSON")
            Stub.install { _ in Stub.Reply(status: 500, body: "nope") }
            try expectEqual(await api().readerOn(), true, "server error")
            Stub.install { _ in Stub.Reply(failure: .notConnectedToInternet) }
            try expectEqual(await api().readerOn(), true, "offline")
            Stub.install { _ in Stub.Reply(failure: .timedOut) }
            try expectEqual(await api().readerOn(), true, "network timeout")
        }

        // ------------------------------------------------------------ the sell table, offline

        let tableText = String(decoding: try! fixture("table.json"), as: UTF8.self)

        await check("offline with a 3-day-old cache: the cache") {
            let cache = freshCache()
            try FileManager.default.createDirectory(at: cache.deletingLastPathComponent(), withIntermediateDirectories: true)
            try fixture("table.json").write(to: cache)
            try FileManager.default.setAttributes([.modificationDate: Date().addingTimeInterval(-3 * 86_400)], ofItemAtPath: cache.path)
            Stub.install { _ in Stub.Reply(failure: .notConnectedToInternet) }
            let table = try await api(cache).sellTable()
            try expectEqual(table, try json(tableText), "table")
            try expect(!Stub.log.isEmpty, "a 3-day-old cache should have been refreshed first")
        }

        await check("offline with no cache: noTable") {
            Stub.install { _ in Stub.Reply(failure: .notConnectedToInternet) }
            let e = try await planError("sellTable") { _ = try await api().sellTable() }
            try expectEqual(e, PlanError.noTable, "error")
        }

        await check("a fresh cache needs no network") {
            let cache = freshCache()
            try FileManager.default.createDirectory(at: cache.deletingLastPathComponent(), withIntermediateDirectories: true)
            try fixture("table.json").write(to: cache)
            try FileManager.default.setAttributes([.modificationDate: Date().addingTimeInterval(-3_600)], ofItemAtPath: cache.path)
            Stub.install { _ in Stub.Reply(failure: .notConnectedToInternet) }
            let table = try await api(cache).sellTable()
            try expectEqual(table, try json(tableText), "table")
            try expectEqual(Stub.log.count, 0, "requests")
        }

        await check("an old cache is replaced by a fresh table") {
            let cache = freshCache()
            try FileManager.default.createDirectory(at: cache.deletingLastPathComponent(), withIntermediateDirectories: true)
            try Data("{\"version\":\"old\",\"units\":{\"x\":1}}".utf8).write(to: cache)
            try FileManager.default.setAttributes([.modificationDate: Date().addingTimeInterval(-2 * 86_400)], ofItemAtPath: cache.path)
            Stub.install { _ in Stub.Reply(status: 200, body: tableText) }
            let table = try await api(cache).sellTable()
            try expectEqual(table, try json(tableText), "table")
            try expectEqual(try JSONDecoder().decode(JSONValue.self, from: Data(contentsOf: cache)), try json(tableText), "cache file")
            let seen = try expectOne(Stub.log)
            try expectEqual(seen.request.url?.absoluteString, "https://example.test/functions/v1/plan-quote", "url")
            try expectEqual(try JSONDecoder().decode(JSONValue.self, from: seen.body)["action"], .string("table"), "action")
        }

        await check("an answer that is not a table is never cached, and the old cache serves") {
            let cache = freshCache()
            try FileManager.default.createDirectory(at: cache.deletingLastPathComponent(), withIntermediateDirectories: true)
            try fixture("table.json").write(to: cache)
            try FileManager.default.setAttributes([.modificationDate: Date().addingTimeInterval(-5 * 86_400)], ofItemAtPath: cache.path)
            Stub.install { _ in Stub.Reply(status: 200, body: "{\"error\":\"nope\"}") }
            let table = try await api(cache).sellTable()
            try expectEqual(table, try json(tableText), "table")
            let kept = try JSONDecoder().decode(JSONValue.self, from: Data(contentsOf: cache))
            try expectEqual(kept, try json(tableText), "cache file is untouched")
            Stub.install { _ in Stub.Reply(status: 500, body: "{\"error\":\"nope\"}") }
            try expectEqual(try await api(cache).sellTable(), try json(tableText), "table after a server error")
        }

        // ------------------------------------------------------------ sending a design

        let customer = CustomerDetails(name: "Pat Lee", email: "pat@example.test", phone: nil, address: nil, zip: "11237", timing: nil, notes: nil)

        await check("create sends channel app, the guard and the spec") {
            let spec = try JSONDecoder().decode(ProjectSpec.self, from: fixture("spec-kitchen-vanity.json"))
            let reply = """
            {"id":"6f1c2f6e-0000-4000-8000-000000000001","viewToken":"vt","customerPrice":{"areas":[{"areaId":"k1","name":"Kitchen","low":1000,"high":1200,"mid":1100}],"total":{"low":1000,"high":1200,"mid":1100},"install":{"included":true,"amount":300}},
             "uploads":[{"name":"a.pdf","kind":"plan","path":"x/plan/a.pdf","signedUrl":"https://example.test/upload/1","token":"t1"}],"skipped":["b.pdf"]}
            """
            Stub.install { _ in Stub.Reply(status: 200, body: reply) }
            let input = CreateInput(spec: spec, read: nil, customer: customer, role: .homeowner, guardElapsed: 1,
                                    files: [UploadRequest(name: "a.pdf", type: "application/pdf", size: 1234, kind: .plan)])
            let result = try await api().create(input)
            try expectEqual(result.id, "6f1c2f6e-0000-4000-8000-000000000001", "id")
            try expectEqual(result.viewToken, "vt", "viewToken")
            try expectEqual(result.uploads.first?.signedUrl, "https://example.test/upload/1", "signedUrl")
            try expectEqual(result.skipped, ["b.pdf"], "skipped")
            try expectEqual(result.customerPrice.total.mid, 1100, "mid")
            let seen = try expectOne(Stub.log)
            try expectEqual(seen.request.url?.absoluteString, "https://example.test/functions/v1/plan-quote", "url")
            let body = try JSONDecoder().decode(JSONValue.self, from: seen.body)
            try expectEqual(body["action"], .string("create"), "action")
            try expectEqual(body["channel"], .string("app"), "channel")
            try expectEqual(body["guard"]?["hp"], .string(""), "honeypot")
            guard case .number(let ms)? = body["guard"]?["elapsedMs"] else { throw Failure("no elapsedMs") }
            try expect(ms >= 3000, "elapsedMs \(ms) is under the 3000 the server wants")
            try expectEqual(body["role"], .string("homeowner"), "role")
            try expectEqual(body["customer"]?["email"], .string("pat@example.test"), "email")
            try expectEqual(body["files"]?.array?.first?["type"], .string("application/pdf"), "file type")
            try expectEqual(body["files"]?.array?.first?["kind"], .string("plan"), "file kind")
            try expectEqual(body["spec"]?["areas"]?.array?.count, 2, "areas")
            try expect(body["read"] == nil, "a nil read must be left out")
        }

        await check("create errors carry the server's code") {
            Stub.install { _ in Stub.Reply(status: 429, body: "{\"error\":\"That is a lot of designs.\",\"code\":\"too-many-tries\"}") }
            let spec = try JSONDecoder().decode(ProjectSpec.self, from: fixture("spec-kitchen-vanity.json"))
            let input = CreateInput(spec: spec, read: nil, customer: customer, role: .homeowner, guardElapsed: 10, files: [])
            var e = try await planError("create") { _ = try await api().create(input) }
            try expectEqual(e.code, "too-many-tries", "code")
            try expectEqual(e.status, 429, "status")
            try expectEqual(e.words, "That is a lot of designs.", "words")
            Stub.install { _ in Stub.Reply(status: 502, body: "<html>bad gateway</html>") }
            e = try await planError("gateway") { _ = try await api().create(input) }
            try expectEqual(e.code, "failed", "gateway code")
            try expectEqual(e.status, 502, "gateway status")
            try expect(!e.words.isEmpty, "gateway words")
            Stub.install { _ in Stub.Reply(failure: .notConnectedToInternet) }
            e = try await planError("offline") { _ = try await api().create(input) }
            try expectEqual(e.code, "offline", "offline code")
        }

        await check("upload: 409 and a retried 500 are success, refusals are not") {
            let url = URL(string: "https://example.test/upload/1")!
            Stub.install { _ in Stub.Reply(status: 409, body: "") }
            try await api().upload(Data([1, 2, 3]), to: url, contentType: "image/jpeg")
            let seen = try expectOne(Stub.log)
            try expectEqual(seen.request.httpMethod, "PUT", "method")
            try expectEqual(seen.request.value(forHTTPHeaderField: "Content-Type"), "image/jpeg", "content type")
            try expectEqual(seen.body, Data([1, 2, 3]), "body")
            try expect(seen.request.value(forHTTPHeaderField: "apikey") == nil && seen.request.value(forHTTPHeaderField: "Authorization") == nil, "the key must not go to the upload link")
            let counter = Counter()
            Stub.install { _ in counter.next() < 2 ? Stub.Reply(status: 503, body: "") : Stub.Reply(status: 200, body: "") }
            try await api().upload(Data([9]), to: url, contentType: "application/pdf")
            try expectEqual(Stub.log.count, 3, "tries")
            Stub.install { _ in Stub.Reply(status: 400, body: "{\"message\":\"The resource already exists (Duplicate)\"}") }
            try await api().upload(Data([9]), to: url, contentType: "application/pdf")
            Stub.install { _ in Stub.Reply(status: 400, body: "{\"message\":\"P0001 not planned\"}") }
            var e = try await planError("refused") { try await api().upload(Data([9]), to: url, contentType: "application/pdf") }
            try expectEqual(e.code, "upload-refused", "refused code")
            try expectEqual(Stub.log.count, 1, "a refusal is final")
            Stub.install { _ in Stub.Reply(status: 413, body: "") }
            e = try await planError("413") { try await api().upload(Data([9]), to: url, contentType: "application/pdf") }
            try expectEqual(e.code, "too-big", "413 code")
            Stub.install { _ in Stub.Reply(status: 503, body: "") }
            e = try await planError("503") { try await api().upload(Data([9]), to: url, contentType: "application/pdf") }
            try expectEqual(e.status, 503, "503 status")
            try expectEqual(Stub.log.count, 3, "three tries")
            Stub.install { _ in Stub.Reply(failure: .notConnectedToInternet) }
            e = try await planError("offline") { try await api().upload(Data([9]), to: url, contentType: "application/pdf") }
            try expectEqual(e.code, "offline", "offline code")
        }

        await check("finalize: done or payment needed") {
            Stub.install { _ in Stub.Reply(status: 200, body: "{\"ok\":true,\"id\":\"q\",\"status\":\"new\",\"emailed\":{\"receipt\":true,\"owner\":false},\"receiptLimited\":true,\"receiptReason\":\"daily-cap\"}") }
            let done = try await api().finalize(id: "q", viewToken: "vt")
            try expectEqual(done, .done(Emailed(receipt: true, owner: false, receiptLimited: true, receiptReason: "daily-cap")), "done")
            let body = try JSONDecoder().decode(JSONValue.self, from: try expectOne(Stub.log).body)
            try expectEqual(body["action"], .string("finalize"), "action")
            try expectEqual(body["id"], .string("q"), "id")
            try expectEqual(body["viewToken"], .string("vt"), "viewToken")
            try expect(body["skipMissing"] == nil, "skipMissing must be left out by default")
            Stub.install { _ in Stub.Reply(status: 200, body: "{\"ok\":false,\"id\":\"q\",\"status\":\"draft\",\"payment\":{\"needed\":true,\"design\":29,\"monthly\":49}}") }
            try expectEqual(try await api().finalize(id: "q", viewToken: "vt", skipMissing: true), .paymentNeeded, "payment")
            try expectEqual(try JSONDecoder().decode(JSONValue.self, from: try expectOne(Stub.log).body)["skipMissing"], .bool(true), "skipMissing")
            Stub.install { _ in Stub.Reply(status: 404, body: "") }
            let e = try await planError("404") { _ = try await api().finalize(id: "q", viewToken: "vt") }
            try expectEqual(e.status, 404, "404 status")
            try expectEqual(e.words, "We could not find that design. Please check the link.", "404 words")
        }

        await check("renderPhoto sends the room and the view") {
            Stub.install { _ in Stub.Reply(status: 200, body: "{\"ok\":true,\"key\":\"k1-angle\",\"areaId\":\"k1\",\"view\":\"angle\",\"url\":\"https://example.test/p.png\",\"createdAt\":\"2026-11-30T00:00:00Z\",\"model\":\"m\"}") }
            let r = try await api().renderPhoto(id: "q", viewToken: "vt", areaId: "k1", view: .angle)
            try expectEqual(r.url, "https://example.test/p.png", "url")
            try expectEqual(r.view, .angle, "view")
            let seen = try expectOne(Stub.log)
            try expectEqual(seen.request.url?.absoluteString, "https://example.test/functions/v1/plan-render", "url")
            let body = try JSONDecoder().decode(JSONValue.self, from: seen.body)
            try expectEqual(body["areaId"], .string("k1"), "areaId")
            try expectEqual(body["view"], .string("angle"), "view")
            try expectEqual(body["viewToken"], .string("vt"), "viewToken")
            Stub.install { _ in Stub.Reply(status: 429, body: "{\"error\":\"We already made 3 tries at this photo.\",\"code\":\"render-room-limit\"}") }
            let e = try await planError("limit") { _ = try await api().renderPhoto(id: "q", viewToken: "vt", areaId: "k1", view: .front) }
            try expectEqual(e.code, "render-room-limit", "code")
        }

        // ------------------------------------------------------------ the pictures sent with a design

        await designPicturesChecks(engine: engine)

        // ------------------------------------------------------------ plan files

        await planFileChecks(temp: temp)

        // ------------------------------------------------------------ reading plans

        await planReaderChecks(temp: temp, engine: engine)

        // ------------------------------------------------------------ the flow state and the saved draft

        await planFlowChecks(temp: temp, engine: engine)

        // ------------------------------------------------------------ sending a design (fake pictures, stubbed network)

        await planSenderChecks(temp: temp, engine: engine)

        // ------------------------------------------------------------ the real functions

        if live {
            await check("live: readerOn answers") {
                let on = await PlansAPI(cacheURL: freshCache()).readerOn()
                print("  readerOn: \(on)")
            }
            await check("live: the sell table has more than 100 units") {
                let cache = freshCache()
                let table = try await PlansAPI(cacheURL: cache).sellTable()
                guard case .object(let units)? = table["units"] else { throw Failure("the table has no units") }
                print("  units: \(units.count)")
                try expect(units.count > 100, "only \(units.count) units")
                try expect(FileManager.default.fileExists(atPath: cache.path), "the table was not cached")
                let again = try await PlansAPI(session: Stub.session(), cacheURL: cache).sellTable()
                try expectEqual(again, table, "the cache returns the same table")
            }
        }

        print("PASS \(passed)")
    }
}
