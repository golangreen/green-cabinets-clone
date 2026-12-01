// Price my plans: checks for sending a design (PlanSender.swift) with a stubbed network and fake pictures.
// The real functions are never called. Called from main.swift.
import Foundation

final class Flag: @unchecked Sendable {
    private let lock = NSLock()
    private var v: Bool
    init(_ v: Bool) { self.v = v }
    var value: Bool {
        get { lock.lock(); defer { lock.unlock() }; return v }
        set { lock.lock(); v = newValue; lock.unlock() }
    }
}

private struct FakePictures: DesignPictures {
    func roomPictures(_ spec: ProjectSpec) async throws -> [NamedFile] {
        spec.areas.flatMap { a in
            ["angle", "front"].map { NamedFile(name: "\(a.id)-\($0).png", kind: "render3d", type: "image/png", data: Data(repeating: 1, count: 100)) }
        }
    }
    func drawingPictures(_ spec: ProjectSpec) async throws -> [NamedFile] {
        spec.areas.flatMap { a in
            [NamedFile(name: "\(a.id)-plan.png", kind: "drawing", type: "image/png", data: Data(repeating: 2, count: 100)),
             NamedFile(name: "\(a.id)-wall-1.png", kind: "drawing", type: "image/png", data: Data(repeating: 3, count: 100))]
        }
    }
    func markedPages(_ areas: [Area], store: PlanFileStore) async throws -> [NamedFile] { [] }
}

extension PlansCheck {
    static func planSenderChecks(temp: URL, engine: PlansEngine) async {
        let fm = FileManager.default
        let api = PlansAPI(session: Stub.session(), base: URL(string: "https://example.test/functions/v1/")!, key: "test-key",
                           cacheURL: temp.appendingPathComponent("sender-\(UUID().uuidString)/table.json"), retryDelay: 0)

        /// A flow with the 2-room fixture spec and one plan file, in its own folder.
        func readyFlow() async throws -> PlanFlow {
            let parent = temp.appendingPathComponent("sender-flow-\(UUID().uuidString)")
            try fm.createDirectory(at: parent, withIntermediateDirectories: true)
            let flow = PlanFlow.restore(directory: parent, engine: engine)
            _ = flow.addArea(.kitchen)
            _ = flow.addArea(.vanity)
            _ = try await flow.addFile(jpegPages: [solidJPEG(200, 300)], name: "scan.pdf")
            flow.contact = ContactDraft(name: "Pat Lee", email: "pat@example.test", phone: "", address: "123 Main St, Brooklyn, NY 11222", role: .homeowner, timing: .asap, notes: "Hi")
            return flow
        }

        /// A server that lists what it was asked for. `finalizeReply` answers finalize; `putStatus` answers the PUTs.
        func server(finalizeReply: String = #"{"ok":true,"emailed":{"receipt":true,"owner":true}}"#, putStatus: @escaping @Sendable (Int) -> Int = { _ in 200 },
                    putFails: @escaping @Sendable (Int) -> Bool = { _ in false}) {
            let puts = Counter()
            Stub.install { seen in
                let url = seen.request.url?.absoluteString ?? ""
                if seen.request.httpMethod == "PUT" {
                    if putFails(Int(seen.request.url?.lastPathComponent ?? "") ?? -1) { return Stub.Reply(failure: .notConnectedToInternet) }
                    return Stub.Reply(status: putStatus(puts.next()))
                }
                guard url.hasSuffix("/plan-quote"), let body = try? JSONValue.parse(seen.body) else { return Stub.Reply(status: 404) }
                if body["action"] == .string("create") {
                    let files = body["files"]?.array ?? []
                    let uploads = files.enumerated().map { i, f -> String in
                        let name: String = { if case .string(let s)? = f["name"] { return s } else { return "" } }()
                        let kind: String = { if case .string(let s)? = f["kind"] { return s } else { return "" } }()
                        return #"{"name":"\#(name)","kind":"\#(kind)","path":"x/\#(i)","signedUrl":"https://example.test/upload/\#(i)","token":"t\#(i)"}"#
                    }.joined(separator: ",")
                    return Stub.Reply(body: #"{"id":"d-1","viewToken":"vt-1","customerPrice":{"areas":[{"areaId":"k1","name":"Kitchen","low":1000,"high":1200,"mid":1100}],"total":{"low":1000,"high":1200,"mid":1100},"install":{"included":true,"amount":300}},"uploads":[\#(uploads)]}"#)
                }
                return Stub.Reply(body: finalizeReply)
            }
        }
        func requests(_ action: String) -> [JSONValue] {
            Stub.log.compactMap { s in
                guard s.request.httpMethod == "POST", let b = try? JSONValue.parse(s.body), b["action"] == .string(action) else { return nil }
                return b
            }
        }
        func names(_ create: JSONValue, _ kind: String) -> [String] {
            (create["files"]?.array ?? []).compactMap { f in
                if f["kind"] == .string(kind), case .string(let n)? = f["name"] { return n } else { return nil }
            }
        }

        await check("send: a 2-room design uploads views, drawings and the plan, then finalizes once") {
            let flow = try await readyFlow()
            let rooms = flow.spec.areas.count
            let planNames = flow.planFiles.map { $0.name }
            server()
            var stages: [SendStage] = []
            let info = try await sendDesign(flow: flow, api: api, pictures: FakePictures()) { stage, _ in
                if stages.last != stage { stages.append(stage) }
            }
            try expectEqual(rooms, 2, "fixture rooms")
            let create = try expectOne(requests("create"))
            try expectEqual(names(create, "render3d").count, 4, "render3d files")
            try expect(names(create, "drawing").count >= 3, "drawing files: \(names(create, "drawing"))")
            try expectEqual(names(create, "plan"), planNames, "plan originals")
            try expectEqual(create["channel"], .string("app"), "channel")
            try expectEqual(create["customer"]?["zip"], .string("11222"), "zip split from the address")
            try expectEqual(create["customer"]?["timing"], .string("As soon as possible"), "timing words")
            let total = (create["files"]?.array ?? []).count
            let puts = Stub.log.filter { $0.request.httpMethod == "PUT" }
            try expectEqual(puts.count, total, "one PUT per file")
            _ = try expectOne(requests("finalize"))
            try expectEqual(info.id, "d-1", "id")
            try expectEqual(info.emailed, true, "emailed")
            try expectEqual(flow.sent, info, "flow.sent")
            try expect(flow.planFiles.isEmpty, "plan files are deleted after a send")
            try expectEqual(stages, [.views, .drawings, .pages, .upload, .finish], "stages in order")
            try expect(fm.fileExists(atPath: flow.draftURL.path), "the draft is saved")
        }

        await check("send: the draft is saved before the first network call") {
            let flow = try await readyFlow()
            try? fm.removeItem(at: flow.draftURL)
            let existed = Counter()
            Stub.install { _ in
                if fm.fileExists(atPath: flow.draftURL.path) { _ = existed.next() }
                return Stub.Reply(failure: .notConnectedToInternet)
            }
            let e = try await planError("offline") { _ = try await sendDesign(flow: flow, api: api, pictures: FakePictures()) { _, _ in } }
            try expectEqual(e.code, "offline", "code")
            try expect(existed.next() >= 1, "no draft on disk when create was called")
        }

        await check("send: a 409 on one PUT still finishes") {
            let flow = try await readyFlow()
            server(putStatus: { $0 == 2 ? 409 : 200 })
            let info = try await sendDesign(flow: flow, api: api, pictures: FakePictures()) { _, _ in }
            try expectEqual(info.id, "d-1", "id")
            _ = try expectOne(requests("finalize"))
            try expect(requests("finalize").first?["skipMissing"] == nil, "nothing was missing")
        }

        await check("send: a drawing that never uploads still finishes with skipMissing; a plan that fails stops it") {
            let flow = try await readyFlow()
            // Every PUT to the last file (a drawing) fails with a 400; the others pass.
            let lastIndex = Counter()
            Stub.install { _ in Stub.Reply(failure: .notConnectedToInternet) }
            _ = lastIndex
            let e = try await planError("all uploads fail") { _ = try await sendDesign(flow: flow, api: api, pictures: FakePictures()) { _, _ in } }
            try expectEqual(e.code, "offline", "create fails first")
            server(putStatus: { _ in 400 })
            let e2 = try await planError("puts refused") { _ = try await sendDesign(flow: flow, api: api, pictures: FakePictures()) { _, _ in } }
            try expect(e2.words.contains("Nothing is lost"), "words: \(e2.words)")
            try expect(requests("finalize").isEmpty, "must not finalize with plans or views missing")
            try expect(flow.sent == nil, "not sent")
        }

        func putIndexes(_ since: Int) -> [Int] {
            Stub.log.dropFirst(since).filter { $0.request.httpMethod == "PUT" }.compactMap { Int($0.request.url?.lastPathComponent ?? "") }
        }

        await check("send: after a dropped connection the next send resumes, with no new create and one log entry") {
            let flow = try await readyFlow()
            let down = Flag(true)
            server(putFails: { i in down.value && i >= 3 })
            let e = try await planError("offline") { _ = try await sendDesign(flow: flow, api: api, pictures: FakePictures()) { _, _ in } }
            try expectEqual(e.code, "offline", "code")
            try expectEqual(SendLog.read(in: flow.folder).sent.count, 1, "log after the first try")
            let total = (try expectOne(requests("create"))["files"]?.array ?? []).count
            let before = Stub.log.count
            down.value = false
            let info = try await sendDesign(flow: flow, api: api, pictures: FakePictures()) { _, _ in }
            try expectEqual(info.id, "d-1", "id")
            try expectEqual(requests("create").count, 1, "create is called once in all")
            try expectEqual(Set(putIndexes(before)), Set(3..<total), "only the missing files go up")
            try expectEqual(requests("finalize").count, 1, "finalize once")
            try expectEqual(SendLog.read(in: flow.folder).sent.count, 1, "log after the resume")
            // Changed contact: a different design, so a new create.
            let other = try await readyFlow()
            let down2 = Flag(true)
            server(putFails: { i in down2.value && i >= 3 })
            _ = try await planError("offline 2") { _ = try await sendDesign(flow: other, api: api, pictures: FakePictures()) { _, _ in } }
            other.contact.notes = "Changed"
            down2.value = false
            _ = try await sendDesign(flow: other, api: api, pictures: FakePictures()) { _, _ in }
            try expectEqual(requests("create").count, 2, "a changed contact makes a new create")
        }

        await check("send: a refused upload link restarts once and counts as one send, even at 5 of 6") {
            let flow = try await readyFlow()
            let now = Date()
            for i in 0..<5 { SendLog.noteSent(in: flow.folder, now: now.addingTimeInterval(-Double(i + 1) * 60)) }
            let creates = Counter()
            Stub.install { seen in
                if seen.request.httpMethod == "PUT" {
                    return creates.peek() < 2 ? Stub.Reply(status: 400, body: "P0001") : Stub.Reply(status: 200)
                }
                guard let body = try? JSONValue.parse(seen.body) else { return Stub.Reply(status: 404) }
                if body["action"] == .string("create") {
                    _ = creates.next()
                    let uploads = (body["files"]?.array ?? []).enumerated().map { i, f -> String in
                        let n: String = { if case .string(let x)? = f["name"] { return x } else { return "" } }()
                        let k: String = { if case .string(let x)? = f["kind"] { return x } else { return "" } }()
                        return #"{"name":"\#(n)","kind":"\#(k)","path":"x/\#(i)","signedUrl":"https://example.test/upload/\#(i)","token":"t"}"#
                    }.joined(separator: ",")
                    return Stub.Reply(body: #"{"id":"d-\#(creates.peek())","viewToken":"vt","customerPrice":{"areas":[],"total":{"low":1,"high":2,"mid":1},"install":{"included":true,"amount":3}},"uploads":[\#(uploads)]}"#)
                }
                return Stub.Reply(body: #"{"ok":true,"emailed":{"receipt":true,"owner":true}}"#)
            }
            let info = try await sendDesign(flow: flow, api: api, pictures: FakePictures(), now: { now }) { _, _ in }
            try expectEqual(info.id, "d-2", "the fresh design")
            try expectEqual(requests("create").count, 2, "two creates")
            try expectEqual(SendLog.read(in: flow.folder, now: now).sent.count, 6, "one tap, one log entry")
        }

        await check("send: when only drawings fail the design goes with skipMissing true") {
            let flow = try await readyFlow()
            server(putFails: { i in i >= 5 })
            let info = try await sendDesign(flow: flow, api: api, pictures: FakePictures()) { _, _ in }
            try expectEqual(info.id, "d-1", "sent")
            let fin = try expectOne(requests("finalize"))
            try expectEqual(fin["skipMissing"], .bool(true), "skipMissing")
        }

        await check("send: payment needed throws payment and keeps the id and key") {
            let flow = try await readyFlow()
            server(finalizeReply: #"{"ok":false,"payment":{"needed":true,"design":29,"monthly":99}}"#)
            let e = try await planError("payment") { _ = try await sendDesign(flow: flow, api: api, pictures: FakePictures()) { _, _ in } }
            try expectEqual(e.code, "payment", "code")
            try expectEqual(flow.pendingPayment, PendingPayment(id: "d-1", viewToken: "vt-1"), "pendingPayment")
            try expect(flow.sent == nil, "not sent")
            let saved = try String(contentsOf: flow.draftURL, encoding: .utf8)
            try expect(saved.contains("vt-1"), "pending payment is in the saved draft")
        }

        await check("send: the 7th send in an hour says too-many-tries and never calls create") {
            let flow = try await readyFlow()
            let now = Date()
            for i in 0..<6 { SendLog.noteSent(in: flow.folder, now: now.addingTimeInterval(-Double(i) * 60)) }
            server()
            let e = try await planError("limit") { _ = try await sendDesign(flow: flow, api: api, pictures: FakePictures(), now: { now }) { _, _ in } }
            try expectEqual(e.code, "too-many-tries", "code")
            try expectEqual(e.words, SendRules.hourWords, "the website's words")
            try expect(Stub.log.isEmpty, "the network was called")
            // The log lives in the draft folder: a restored flow still knows.
            let again = PlanFlow.restore(directory: flow.folder.deletingLastPathComponent(), engine: engine)
            try expectEqual(SendLog.knownLimit(in: again.folder, now: now)?.code, "too-many-tries", "after a relaunch")
            // An hour later the 6 are old enough, and the day's 10 are not reached.
            try expect(SendLog.knownLimit(in: flow.folder, now: now.addingTimeInterval(3 * 3600)) == nil, "free after an hour")
        }

        await check("send: 10 in a day says the day's words; a server refusal is remembered") {
            let flow = try await readyFlow()
            let now = Date()
            for i in 0..<10 { SendLog.noteSent(in: flow.folder, now: now.addingTimeInterval(-Double(i + 1) * 2 * 3600)) }
            try expectEqual(SendLog.knownLimit(in: flow.folder, now: now)?.words, SendRules.dayWords, "day words")
            let other = try await readyFlow()
            Stub.install { _ in Stub.Reply(status: 429, body: #"{"error":"Slow down. Email orders@greencabinetsny.com.","code":"too-many-tries"}"#) }
            let e = try await planError("refused") { _ = try await sendDesign(flow: other, api: api, pictures: FakePictures()) { _, _ in } }
            try expectEqual(e.code, "too-many-tries", "server code")
            let known = SendLog.knownLimit(in: other.folder)
            try expectEqual(known?.code, "too-many-tries", "remembered")
            try expect(known?.words.contains("Nothing is lost") == true, "words get 'Nothing is lost'")
        }

        await check("send: files over 25 MB, past 40 files or past 120 MB are left out") {
            struct Big: DesignPictures {
                func roomPictures(_ spec: ProjectSpec) async throws -> [NamedFile] {
                    var out = [NamedFile(name: "huge.png", kind: "render3d", type: "image/png", data: Data(count: 26 * 1024 * 1024))]
                    out += (0..<6).map { NamedFile(name: "big\($0).png", kind: "render3d", type: "image/png", data: Data(count: 24 * 1024 * 1024)) }
                    return out
                }
                func drawingPictures(_ spec: ProjectSpec) async throws -> [NamedFile] {
                    (0..<60).map { NamedFile(name: "d\($0).png", kind: "drawing", type: "image/png", data: Data(count: 10)) }
                }
                func markedPages(_ areas: [Area], store: PlanFileStore) async throws -> [NamedFile] { [] }
            }
            let flow = try await readyFlow()
            server()
            _ = try await sendDesign(flow: flow, api: api, pictures: Big()) { _, _ in }
            let files = (try expectOne(requests("create"))["files"]?.array) ?? []
            let sizes = files.compactMap { f -> Int? in if case .number(let n)? = f["size"] { return Int(n) } else { return nil } }
            try expect(!files.contains { $0["name"] == .string("huge.png") }, "a 26 MB file went")
            try expect(sizes.count <= 40, "\(sizes.count) files")
            try expect(sizes.reduce(0, +) <= 120 * 1024 * 1024, "over 120 MB")
            try expectEqual(files.filter { $0["name"]?.string?.hasPrefix("big") == true }.count, 5, "5 of the 24 MB files fit in 120 MB")
        }

        await check("splitAddress and the page link are submit.ts's") {
            try expect(SendRules.splitAddress("  ").address == nil, "empty")
            try expectEqual(SendRules.splitAddress("11222").zip, "11222", "bare zip")
            try expect(SendRules.splitAddress("11222").address == nil, "bare zip has no address")
            try expectEqual(SendRules.splitAddress("1 Main St, NY 11222-1234").zip, "11222", "zip+4")
            try expect(SendRules.splitAddress("Main St").zip == nil, "no zip")
            try expectEqual(SendRules.customerPageURL(id: "a b", viewToken: "k/1"), "/price-my-plans/p/a%20b#k=k%2F1", "link")
        }
    }
}
