// Price my plans: checks for the reading orchestration (PlanReader.swift, the port of the website's readPlans).
// Called from main.swift. A fake PlanReadAPI plays the plan-read function; real files are drawn into a real PlanFileStore.
import Foundation

/// The plan-read function, played by closures. Records every call it gets.
final class FakeReadAPI: PlanReadAPI, @unchecked Sendable {
    struct Call {
        enum Kind { case triage, read }
        var kind: Kind
        var images: [PageImage]
        var context: String?
        var indexes: [Int] { images.map(\.index) }
    }

    private let lock = NSLock()
    private var log: [Call] = []

    /// Gets the number of earlier triage calls (0, 1 ...) and the pages.
    var onTriage: @Sendable (Int, [PageImage]) async throws -> JSONValue = { _, _ in throw PlanError(code: "failed") }
    /// Gets the number of earlier read calls, the pages and the context.
    var onRead: @Sendable (Int, [PageImage], String?) async throws -> JSONValue = { _, _, _ in throw PlanError(code: "failed") }

    var calls: [Call] { lock.withLock { log } }
    var triageCalls: [Call] { calls.filter { $0.kind == .triage } }
    var readCalls: [Call] { calls.filter { $0.kind == .read } }

    func triage(_ pages: [PageImage]) async throws -> JSONValue {
        let n = lock.withLock { () -> Int in
            let before = log.filter { $0.kind == .triage }.count
            log.append(Call(kind: .triage, images: pages, context: nil))
            return before
        }
        return try await onTriage(n, pages)
    }

    func read(_ pages: [PageImage], context: String?) async throws -> JSONValue {
        let n = lock.withLock { () -> Int in
            let before = log.filter { $0.kind == .read }.count
            log.append(Call(kind: .read, images: pages, context: context))
            return before
        }
        return try await onRead(n, pages, context)
    }
}

/// What readPlans told the screen, with the time each message came.
@MainActor
final class ProgressLog {
    var items: [ReadProgress] = []
    var stamps: [Date] = []
    func add(_ p: ReadProgress) {
        items.append(p)
        stamps.append(Date())
    }
}

/// One page of a triage answer.
struct TriagePage {
    var kind = "other"
    var millwork = false
    var score = 0.1
    var area: String?
}

func triageAnswer(_ pages: [PageImage], failed: [Int] = [], code: String? = nil, _ policy: (Int) -> TriagePage) throws -> JSONValue {
    let items = pages.map { page -> String in
        let t = policy(page.index)
        let area = t.area.map { ",\"areas\":[\"\($0)\"]" } ?? ""
        return "{\"index\":\(page.index),\"kind\":\"\(t.kind)\",\"millwork\":\(t.millwork),\"score\":\(t.score),\"title\":\"Sheet \(page.index)\"\(area)}"
    }
    let failedText = failed.isEmpty ? "" : ",\"failed\":\(failed)" + (code.map { ",\"code\":\"\($0)\"" } ?? "")
    return try json("{\"pages\":[\(items.joined(separator: ","))]\(failedText)}")
}

/// A read answer with one vanity found on the first page it was sent.
func readAnswer(_ pages: [PageImage], name: String, model: String = "fake-model") throws -> JSONValue {
    let page = pages.first?.index ?? 0
    return try json("""
    {"areas":[{"kind":"vanity","name":"\(name)","vanity":{"width":60,"depth":21,"sinks":1,"mount":"standing"},
      "sources":[{"page":\(page),"box":[0,0,100,100]}]}],"pages":[],"model":"\(model)"}
    """)
}

/// The cabinet-ish pages of a big set: these indexes are millwork, all in one room, best first by index.
func cabinetTriage(_ millwork: Set<Int>) -> (Int) -> TriagePage {
    { i in millwork.contains(i) ? TriagePage(kind: "cabinet-plan", millwork: true, score: 0.9, area: "Kitchen") : TriagePage() }
}

extension PlansCheck {
    static func planReaderChecks(temp: URL, engine: PlansEngine) async {
        let fm = FileManager.default

        /// A store with a PDF of `pages` pages (real words on each), and optionally a photo as a second file.
        func newStore(pages: Int, photo: Bool = false) throws -> PlanFileStore {
            let dir = temp.appendingPathComponent("reader-\(UUID().uuidString)")
            try fm.createDirectory(at: dir, withIntermediateDirectories: true)
            let store = PlanFileStore(directory: dir)
            if pages > 0 {
                let pdf = dir.appendingPathComponent("incoming.pdf")
                makePDF(at: pdf, pages: pages) { ctx, n in
                    drawText(ctx, "Sheet \(n) kitchen", at: CGPoint(x: 72, y: 700))
                    ctx.stroke(CGRect(x: 100, y: 100, width: 300, height: 300))
                }
                try store.add(url: pdf)
                try fm.removeItem(at: pdf)
            }
            if photo { try store.add(jpegPages: [solidJPEG(1200, 800)], name: "photo.jpg") }
            return store
        }

        func plain(_ log: ProgressLog) -> @MainActor @Sendable (ReadProgress) -> Void {
            { log.add($0) }
        }

        let busyError = PlanError(code: "busy", words: PlanError.busyWords, status: 429)

        // ------------------------------------------------------------ a small set: one read, no triage

        await check("reader: 3 pages are read in one call, no triage, areas come from the engine") {
            let store = try newStore(pages: 2, photo: true)
            let api = FakeReadAPI()
            api.onRead = { _, pages, _ in try readAnswer(pages, name: "Primary vanity", model: "gemini-test") }
            let log = ProgressLog()
            let read = try await readPlans(store: store, api: api, engine: engine, progress: plain(log))

            try expectEqual(api.triageCalls.count, 0, "triage calls")
            let call = try expectOne(api.readCalls)
            try expectEqual(call.indexes, [0, 1, 2], "read pages")
            try expect(call.context == nil, "the first read has no context")
            for image in call.images {
                try expect(image.width > 0 && image.height > 0, "page \(image.index) has no size")
                let bytes = try expect(Data(base64Encoded: image.image), "page \(image.index) is not base64")
                try expectEqual(bytes.prefix(3), Data([0xFF, 0xD8, 0xFF]), "page \(image.index) JPEG magic")
                try expect(image.image.hasPrefix("data:") == false, "no data: prefix")
            }
            try expectEqual(max(call.images[0].width, call.images[0].height), 2200, "the pdf page long side")
            try expect(call.images[0].text?.contains("Sheet 0") == true, "the page words are sent: \(String(describing: call.images[0].text))")
            try expect(call.images[2].text == nil, "a photo has no words")

            try expectEqual(read.areas.count, 1, "areas")
            try expectEqual(read.areas.first?.name, "Primary vanity", "area name")
            try expectEqual(read.areas.first?.kind, .vanity, "area kind")
            try expectEqual(read.model, "gemini-test", "model")
            try expectEqual(read.pages.map(\.index), [0, 1, 2], "pages")
            try expectEqual(read.source, ReadSource(pages: 3, files: 2, read: .ai, skipped: nil), "source")
            try expectEqual(read.partial, false, "partial")
            try expect(read.failedPages == nil && read.skippedPages == nil && read.failedCode == nil, "nothing was left out")
            try expectEqual(read.projectType, .home, "project type")

            // The same words and fractions as the website.
            let msgs = log.items.map { "\($0.stage)|\($0.message)" }
            try expectEqual(msgs, [
                "reading|Reading page 1 of 3", "reading|Reading page 2 of 3", "reading|Reading page 3 of 3",
                "reading|Finding cabinets and sizes on 3 pages", "reading|Checking the sizes", "done|Found 1 item to price",
            ], "messages")
            let want = [0.15 / 3, 0.15 * 2 / 3, 0.15, 0.15, 0.97, 1.0]
            for (got, wanted) in zip(log.items.map(\.fraction), want) {
                try expect(abs(got - wanted) < 1e-9, "fraction \(got), wanted \(wanted)")
            }
        }

        await check("reader: one page and no pages") {
            let one = try newStore(pages: 1)
            let api = FakeReadAPI()
            api.onRead = { _, pages, _ in try readAnswer(pages, name: "Bath vanity") }
            let log = ProgressLog()
            _ = try await readPlans(store: one, api: api, engine: engine, progress: plain(log))
            try expectEqual(log.items.map(\.message), ["Reading page 1 of 1", "Finding cabinets and sizes on 1 page", "Checking the sizes", "Found 1 item to price"], "singular words")

            let empty = try newStore(pages: 0)
            let e = try await planError("empty") { _ = try await readPlans(store: empty, api: FakeReadAPI(), engine: engine, progress: plain(ProgressLog())) }
            try expectEqual(e.code, "empty", "code")
            try expectEqual(e.words, "Please add your plans first.", "words")
        }

        // ------------------------------------------------------------ a big set: triage, then reads of what is useful

        await check("reader: 50 pages are triaged in batches of 40 and 10, then only the chosen pages are read") {
            let store = try newStore(pages: 50)
            let api = FakeReadAPI()
            let useful: Set<Int> = [3, 4, 5, 20]
            api.onTriage = { _, pages in try triageAnswer(pages, cabinetTriage(useful)) }
            api.onRead = { n, pages, _ in try readAnswer(pages, name: "Room \(n)") }
            let log = ProgressLog()
            let read = try await readPlans(store: store, api: api, engine: engine, progress: plain(log))

            let triage = api.triageCalls
            try expectEqual(triage.map { $0.images.count }, [40, 10], "triage batch sizes")
            try expectEqual(triage[0].indexes, Array(0..<40), "first batch")
            try expectEqual(triage[1].indexes, Array(40..<50), "second batch")
            for image in triage[0].images.prefix(3) {
                try expectEqual(max(image.width, image.height), 768, "triage long side")
            }
            try expect(triage[0].images[0].text?.contains("Sheet 0") == true, "triage sends the words too")

            // The reads are exactly what the engine plans for those pages.
            struct Args: Encodable { var pages: [PlanPage]; var perRead: Int; var maxReads: Int }
            struct Planned: Decodable { var groups: [[Int]]; var skipped: [Int] }
            let triagePages = (0..<50).map { i -> PlanPage in
                let t = cabinetTriage(useful)(i)
                return PlanPage(index: i, kind: t.kind == "cabinet-plan" ? .cabinetPlan : .other, title: "Sheet \(i)", millwork: t.millwork, score: t.score, areas: t.area.map { [$0] })
            }
            let planned: Planned = try engine.call("planReads", Args(pages: triagePages, perRead: 8, maxReads: 3))
            try expectEqual(api.readCalls.map(\.indexes), planned.groups, "read groups")
            try expectEqual(Set(api.readCalls.flatMap(\.indexes)), useful, "only the useful pages are read")
            for image in api.readCalls[0].images {
                try expect(image.width <= 2200 && image.height <= 2200 && max(image.width, image.height) == 2200, "read long side")
            }

            try expectEqual(read.source, ReadSource(pages: 50, files: 1, read: .ai, skipped: nil), "source")
            try expectEqual(read.partial, false, "partial")
            try expectEqual(read.pages.count, 50, "the result keeps every page's triage")
            try expectEqual(read.pages.first { $0.index == 3 }?.kind, .cabinetPlan, "page 3 kind")
            try expectEqual(read.pages.first { $0.index == 3 }?.title, "Sheet 3", "page 3 title")

            let msgs = log.items.map(\.message)
            try expectEqual(msgs.first, "Looking at page 1 of 50", "first message")
            try expect(abs(log.items[0].fraction - 0.3 * 0.5 / 50) < 1e-9, "first fraction \(log.items[0].fraction)")
            try expect(msgs.contains("Looking at page 50 of 50"), "page 50 message")
            let batch1 = try expect(log.items.first { $0.message == "Finding the cabinet pages (40 of 50 pages)" }, "no first batch message")
            try expect(abs(batch1.fraction - 0.3 * 40 / 50) < 1e-9, "batch 1 fraction \(batch1.fraction)")
            let batch2 = try expect(log.items.first { $0.message == "Finding the cabinet pages (50 of 50 pages)" }, "no second batch message")
            try expect(abs(batch2.fraction - 0.3) < 1e-9, "batch 2 fraction \(batch2.fraction)")
            let found = try expect(log.items.first { $0.message == "Found 4 pages with cabinets or millwork" }, "no found message: \(msgs.suffix(8))")
            try expectEqual(found.stage, "triage", "found stage")
            try expect(abs(found.fraction - 0.35) < 1e-9, "found fraction \(found.fraction)")
            try expect(msgs.contains("Reading page 1 of 4") && msgs.contains("Reading page 4 of 4"), "read messages")
            let first = try expect(log.items.first { $0.message == "Reading page 1 of 4" }, "first read message")
            try expect(abs(first.fraction - (0.35 + 0.65 * 0.15 * 0.25)) < 1e-9, "reading fraction \(first.fraction)")
            try expectEqual(log.items.last, ReadProgress(stage: "done", message: "Found \(read.areas.count) \(read.areas.count == 1 ? "item" : "items") to price", fraction: 1), "last message")
            try expect(log.items.allSatisfy { $0.fraction >= 0 && $0.fraction <= 1 }, "fractions stay between 0 and 1")
        }

        await check("reader: nothing useful in a big set says so and reads nothing") {
            let store = try newStore(pages: 50)
            let api = FakeReadAPI()
            api.onTriage = { _, pages in try triageAnswer(pages) { _ in TriagePage() } }
            let log = ProgressLog()
            let read = try await readPlans(store: store, api: api, engine: engine, progress: plain(log))
            try expectEqual(api.readCalls.count, 0, "read calls")
            try expectEqual(read.areas.count, 0, "areas")
            try expectEqual(read.pages.count, 50, "pages")
            try expectEqual(read.partial, false, "partial")
            try expectEqual(read.source, ReadSource(pages: 50, files: 1, read: .ai, skipped: nil), "source")
            try expectEqual(log.items.last, ReadProgress(stage: "done", message: "We did not find cabinets or millwork in these pages", fraction: 1), "last message")
        }

        await check("reader: pages that did not fit in 3 reads are skipped and said so") {
            let store = try newStore(pages: 50)
            let api = FakeReadAPI()
            let useful = Set(0..<30)
            api.onTriage = { _, pages in try triageAnswer(pages, cabinetTriage(useful)) }
            api.onRead = { n, pages, _ in try readAnswer(pages, name: "Room \(n)") }
            let log = ProgressLog()
            let read = try await readPlans(store: store, api: api, engine: engine, progress: plain(log))
            try expectEqual(api.readCalls.count, 3, "read calls (at most 3)")
            try expectEqual(api.readCalls.map { $0.images.count }, [8, 8, 8], "pages per read")
            let skipped = try expect(read.skippedPages, "skippedPages")
            try expectEqual(skipped.count, 6, "skipped count")
            try expectEqual(skipped, skipped.sorted(), "skipped are in page order")
            try expectEqual(Set(skipped).union(api.readCalls.flatMap(\.indexes)), useful, "every useful page was read or skipped")
            try expectEqual(read.partial, true, "partial")
            try expectEqual(read.source, ReadSource(pages: 50, files: 1, read: .partial, skipped: 6), "source")
            try expect(read.failedPages == nil, "nothing failed")
            let last = try expect(log.items.last, "no messages")
            try expectEqual(last.message, "Found \(read.areas.count) items to price. 6 pages were not read.", "last message")
            try expect(log.items.contains { $0.message == "Finding cabinets and sizes (part 2 of 3)" }, "part message")
        }

        await check("reader: a later read is told what the earlier ones found") {
            let store = try newStore(pages: 50)
            let api = FakeReadAPI()
            api.onTriage = { _, pages in try triageAnswer(pages, cabinetTriage(Set(0..<20))) }
            api.onRead = { n, pages, _ in try readAnswer(pages, name: "Room \(n)") }
            _ = try await readPlans(store: store, api: api, engine: engine, progress: plain(ProgressLog()))
            let reads = api.readCalls
            try expectEqual(reads.count, 3, "read calls")
            try expect(reads[0].context == nil, "the first read has no context")
            let second = try expect(reads[1].context, "the second read has no context")
            try expect(second.contains("Already found on other pages of this set: Room 0"), "second context: \(second)")
            let third = try expect(reads[2].context, "the third read has no context")
            try expect(third.contains("Room 0") && third.contains("Room 1"), "third context: \(third)")
        }

        // ------------------------------------------------------------ failing: stop codes and giving up

        await check("reader: busy on the first read stops, and the error carries source failed") {
            let store = try newStore(pages: 3)
            let api = FakeReadAPI()
            api.onRead = { _, _, _ in throw busyError }
            let e = try await planError("busy") { _ = try await readPlans(store: store, api: api, engine: engine, progress: plain(ProgressLog())) }
            try expectEqual(e.code, "busy", "code")
            try expectEqual(e.words, PlanError.busyWords, "words")
            try expectEqual(e.status, 429, "status")
            try expectEqual(e.source?.read, .failed, "source.read")
            try expectEqual(e.source?.pages, 3, "source.pages")
            try expectEqual(e.source?.files, 1, "source.files")
            try expectEqual(api.readCalls.count, 1, "read calls")
        }

        await check("reader: busy in the first of 3 reads leaves the others uncalled") {
            let store = try newStore(pages: 50)
            let api = FakeReadAPI()
            api.onTriage = { _, pages in try triageAnswer(pages, cabinetTriage(Set(0..<20))) }
            api.onRead = { _, _, _ in throw busyError }
            let e = try await planError("busy") { _ = try await readPlans(store: store, api: api, engine: engine, progress: plain(ProgressLog())) }
            try expectEqual(e.code, "busy", "code")
            try expectEqual(e.source, SpecSource(pages: 50, files: 1, read: .failed, skipped: nil), "source")
            try expectEqual(api.triageCalls.count, 2, "triage calls")
            try expectEqual(api.readCalls.count, 1, "no read after busy")
        }

        await check("reader: busy on the first triage batch stops the rest and gives up") {
            let store = try newStore(pages: 50)
            let api = FakeReadAPI()
            api.onTriage = { _, _ in throw busyError }
            let e = try await planError("busy triage") { _ = try await readPlans(store: store, api: api, engine: engine, progress: plain(ProgressLog())) }
            try expectEqual(e.code, "busy", "code")
            try expectEqual(e.source?.read, .failed, "source.read")
            try expectEqual(api.triageCalls.count, 1, "the second batch is not asked")
            try expectEqual(api.readCalls.count, 0, "read calls")
        }

        await check("reader: pages the function could not sort are lost, and a busy answer stops the reads") {
            let store = try newStore(pages: 50)
            let api = FakeReadAPI()
            api.onTriage = { _, pages in try triageAnswer(pages, failed: [2, 3, 99], code: "busy", cabinetTriage([5, 6])) }
            let e = try await planError("busy pages") { _ = try await readPlans(store: store, api: api, engine: engine, progress: plain(ProgressLog())) }
            try expectEqual(e.code, "busy", "code")
            try expectEqual(e.words, PlanError.busyWords, "words")
            try expectEqual(e.status, 502, "status")
            try expectEqual(api.triageCalls.count, 1, "the second batch is not asked after busy")
            try expectEqual(api.readCalls.count, 0, "reads are skipped after busy")
        }

        await check("reader: a read that times out is lost but the others go on") {
            let store = try newStore(pages: 50)
            let api = FakeReadAPI()
            api.onTriage = { _, pages in try triageAnswer(pages, cabinetTriage(Set(0..<20))) }
            api.onRead = { n, pages, _ in
                if n == 1 { throw PlanError(code: "timeout", status: 504) }
                return try readAnswer(pages, name: "Room \(n)")
            }
            let log = ProgressLog()
            let read = try await readPlans(store: store, api: api, engine: engine, progress: plain(log))
            try expectEqual(api.readCalls.count, 3, "read calls")
            let lost = api.readCalls[1].indexes
            try expectEqual(read.failedPages, lost, "failedPages are the second read's pages")
            try expectEqual(read.failedCode, .timeout, "failedCode")
            try expectEqual(read.partial, true, "partial")
            try expectEqual(read.source, ReadSource(pages: 50, files: 1, read: .partial, skipped: 8), "source")
            try expectEqual(read.areas.count, 2, "the other reads' rooms are kept")
            try expect(log.items.last?.message == "Found 2 items to price. 8 pages were not read.", "last message: \(String(describing: log.items.last))")
        }

        await check("reader: another failed code is reported as failed, and a limit stops like busy") {
            let store = try newStore(pages: 50)
            let api = FakeReadAPI()
            api.onTriage = { _, pages in try triageAnswer(pages, cabinetTriage(Set(0..<20))) }
            api.onRead = { n, pages, _ in
                if n == 0 { return try readAnswer(pages, name: "Room 0") }
                throw PlanError(code: "invalid", status: 400)
            }
            let read = try await readPlans(store: store, api: api, engine: engine, progress: plain(ProgressLog()))
            try expectEqual(api.readCalls.count, 3, "invalid does not stop the reads")
            try expectEqual(read.failedCode, .failed, "failedCode")
            try expectEqual(read.failedPages?.count, 12, "failedPages")

            api.onRead = { n, pages, _ in
                if n == 0 { return try readAnswer(pages, name: "Room 0") }
                throw PlanError(code: "limit", status: 429)
            }
            let again = FakeReadAPI()
            again.onTriage = api.onTriage
            again.onRead = api.onRead
            let limited = try await readPlans(store: store, api: again, engine: engine, progress: plain(ProgressLog()))
            try expectEqual(again.readCalls.count, 2, "a limit stops the third read")
            try expectEqual(limited.failedCode, .limit, "failedCode limit")
            try expectEqual(limited.failedPages?.count, 12, "the failed and the unasked pages")
        }

        await check("reader: a failure that is not a PlanError gives up as failed") {
            struct Odd: Error {}
            let store = try newStore(pages: 3)
            let api = FakeReadAPI()
            api.onRead = { _, _, _ in throw Odd() }
            let e = try await planError("odd") { _ = try await readPlans(store: store, api: api, engine: engine, progress: plain(ProgressLog())) }
            try expectEqual(e.code, "failed", "code")
            try expectEqual(e.words, "We could not read your plans right now. Please try again in a minute.", "words")
            try expectEqual(e.source, SpecSource(pages: 3, files: 1, read: .failed, skipped: nil), "source")
        }

        // ------------------------------------------------------------ stopping

        await check("reader: cancelling while a read is out gives code stopped") {
            let store = try newStore(pages: 3)
            let api = FakeReadAPI()
            api.onRead = { _, _, _ in
                try await Task.sleep(nanoseconds: 30_000_000_000)
                return try json("{}")
            }
            let task = Task { () -> PlanError? in
                do {
                    _ = try await readPlans(store: store, api: api, engine: engine, progress: plain(ProgressLog()))
                    return nil
                } catch let e as PlanError {
                    return e
                } catch {
                    return nil
                }
            }
            for _ in 0..<500 where api.readCalls.isEmpty { try await Task.sleep(nanoseconds: 10_000_000) }
            try expectEqual(api.readCalls.count, 1, "the read never started")
            task.cancel()
            let e = try expect(await task.value, "readPlans did not throw")
            try expectEqual(e.code, "stopped", "code")
            try expectEqual(e.words, "Stopped.", "words")
            try expect(e.source == nil, "a stop is not a failed read")
        }

        await check("reader: cancelling during triage gives code stopped and asks nothing more") {
            let store = try newStore(pages: 50)
            let api = FakeReadAPI()
            api.onTriage = { _, _ in throw PlanError(code: "stopped") }
            let e = try await planError("stopped triage") { _ = try await readPlans(store: store, api: api, engine: engine, progress: plain(ProgressLog())) }
            try expectEqual(e.code, "stopped", "code")
            try expectEqual(api.triageCalls.count, 1, "triage calls")
        }

        await check("reader: a task cancelled before it starts never renders or calls") {
            let store = try newStore(pages: 3)
            let api = FakeReadAPI()
            api.onRead = { _, pages, _ in try readAnswer(pages, name: "Never") }
            let log = ProgressLog()
            let task = Task { () -> PlanError? in
                while !Task.isCancelled { await Task.yield() }
                do {
                    _ = try await readPlans(store: store, api: api, engine: engine, progress: plain(log))
                    return nil
                } catch let e as PlanError {
                    return e
                } catch {
                    return nil
                }
            }
            task.cancel()
            let e = try expect(await task.value, "readPlans did not throw")
            try expectEqual(e.code, "stopped", "code")
            try expectEqual(api.calls.count, 0, "calls")
        }

        // ------------------------------------------------------------ the bar moves while the model works

        await check("reader: while a read is out the bar moves gently toward the next mark, and stops with the call") {
            let store = try newStore(pages: 3)
            let api = FakeReadAPI()
            api.onRead = { _, pages, _ in
                try await Task.sleep(nanoseconds: 2_600_000_000)
                return try readAnswer(pages, name: "Slow")
            }
            let log = ProgressLog()
            _ = try await readPlans(store: store, api: api, engine: engine, progress: plain(log))
            let message = "Finding cabinets and sizes on 3 pages"
            let marks = zip(log.items, log.stamps).filter { $0.0.message == message }
            try expect(marks.count >= 3, "wanted the first mark and at least 2 ticks, got \(marks.count)")
            let from = 0.15, to = 0.95
            try expect(abs(marks[0].0.fraction - from) < 1e-9, "starts at \(marks[0].0.fraction)")
            let t0 = marks[0].1
            var last = from
            for (p, at) in marks.dropFirst() {
                let t = at.timeIntervalSince(t0)
                let want = from + (to - from) * (1 - exp(-t / 60)) * 0.95
                try expect(p.fraction > last, "the bar did not move forward: \(last) then \(p.fraction)")
                try expect(abs(p.fraction - want) < 0.005, "tick at \(t)s is \(p.fraction), wanted about \(want)")
                try expect(p.fraction < from + (to - from) * 0.95, "the bar must never claim to be done")
                last = p.fraction
            }
            let count = log.items.count
            try await Task.sleep(nanoseconds: 1_300_000_000)
            try expectEqual(log.items.count, count, "messages kept coming after readPlans returned")
            try expectEqual(log.items.last?.stage, "done", "last stage")
        }

        await check("reader: the bar also stops when the read fails") {
            let store = try newStore(pages: 3)
            let api = FakeReadAPI()
            api.onRead = { _, _, _ in
                try await Task.sleep(nanoseconds: 1_300_000_000)
                throw PlanError(code: "timeout", status: 504)
            }
            let log = ProgressLog()
            _ = try await planError("timeout") { _ = try await readPlans(store: store, api: api, engine: engine, progress: plain(log)) }
            let count = log.items.count
            try await Task.sleep(nanoseconds: 1_300_000_000)
            try expectEqual(log.items.count, count, "messages kept coming after readPlans threw")
        }

        // ------------------------------------------------------------ the real client fits

        await check("reader: PlansAPI is a PlanReadAPI and reads through the stub") {
            Stub.install { _ in Stub.Reply(status: 200, body: "{\"areas\":[],\"pages\":[],\"model\":\"stub-model\"}") }
            let client = PlansAPI(session: Stub.session(), base: URL(string: "https://example.test/functions/v1/")!, key: "test-key",
                                  cacheURL: temp.appendingPathComponent("\(UUID().uuidString)/table.json"), retryDelay: 0)
            let store = try newStore(pages: 2)
            let read = try await readPlans(store: store, api: client, engine: engine, progress: plain(ProgressLog()))
            try expectEqual(read.model, "stub-model", "model")
            try expectEqual(read.areas.count, 0, "areas")
            let seen = try expectOne(Stub.log)
            let body = try JSONDecoder().decode(JSONValue.self, from: seen.body)
            try expectEqual(body["action"], .string("read"), "action")
            try expectEqual(body["pages"]?.array?.count, 2, "pages sent")
            try expect(body["context"] == nil, "no context on the first read")
        }
    }
}
