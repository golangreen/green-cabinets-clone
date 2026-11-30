import Foundation

// Price my plans: reads the customer's plan pages with the plan-read function.
//
// A port of the website's `readPlans` (src/lib/plans/readPlans.ts), step for step: up to 8 pages are read
// in one go; bigger sets are first sorted page by page ("triage", small images) and then the most useful
// pages are read in at most 3 reads. The same messages, the same fractions, the same stop rules, so a
// customer meets the same answers in the app and on the site. The pure parts (which pages to read, merging
// reads, the words that tell the next read what was found) stay in the engine and are called from here.
//
// Progress is honest: it says what is really happening, and the result says which pages were left out or
// could not be read (PlanRead.skippedPages, failedPages, partial, source.skipped).

// MARK: - The plan reader

/// The plan-read function as `readPlans` needs it. `PlansAPI` is the real one; the checks use a fake.
protocol PlanReadAPI {
    /// Sorts a batch of pages (small images) and says which are cabinet pages.
    func triage(_ pages: [PageImage]) async throws -> JSONValue
    /// Reads up to 8 large pages. `context` tells the reader what the other reads already found.
    func read(_ pages: [PageImage], context: String?) async throws -> JSONValue
}

extension PlansAPI: PlanReadAPI {}

/// What `readPlans` tells the screen while it works.
struct ReadProgress: Equatable, Sendable {
    /// "triage", "reading" or "done".
    var stage: String
    /// Plain words for the customer.
    var message: String
    /// 0 to 1 for the whole job.
    var fraction: Double
}

/// The website's numbers (src/lib/plans/readPlans.ts).
enum PlanReader {
    /// Pages in one read.
    static let maxReadPages = 8
    /// Pages in one triage call.
    static let triageBatch = 40
    static let triageLongSide = 768
    static let readLongSide = 2200
    /// Most words taken from a page: 1500 characters when sorting, 6000 when reading.
    static let triageTextMax = 1500
    static let readTextMax = 6000
    /// At most this many reads for a big set.
    static let maxReads = 3

    /// After these, more calls would be refused the same way: stop calling and keep what we have.
    static let stopCodes: Set<String> = ["busy", "off", "limit"]
    /// The codes the function itself answers with.
    static let codes: Set<String> = ["busy", "off", "limit", "too-big", "invalid", "timeout", "failed"]
}

/// Reads the plans in `store`. Throws a `PlanError` with words ready for the customer (and `source`, ready for
/// `ProjectSpec.source`) when nothing could be read. When only some pages could not be read or did not fit,
/// the result says so: `partial`, `skippedPages`, `failedPages`, `failedCode`, and `source.read == .partial`.
///
/// The pages are drawn here, off the main thread; the engine is asked on the main actor. `progress` runs on the
/// main actor. Cancelling the task stops the reading with code `stopped`.
@concurrent
func readPlans(store: PlanFileStore, api: PlanReadAPI, engine: PlansEngine, maxReads: Int = PlanReader.maxReads,
               progress: @escaping @MainActor @Sendable (ReadProgress) -> Void) async throws(PlanError) -> PlanRead {
    let say = Say(progress: progress)
    let pages = store.pages()
    if pages.isEmpty { throw PlanError(code: "empty") }
    let byIndex = Dictionary(pages.map { ($0.index, $0) }, uniquingKeysWith: { _, later in later })
    let total = pages.count
    let files = Set(pages.map(\.fileName)).count
    var failed = Set<Int>()
    var skipped: [Int] = []
    var lastError: PlanError?
    var stopped = false
    var triaged: [PlanPage] = []
    let groups: [[Int]]

    /// A call failed: remember why, give up on these pages, and stop calling when more calls can not work.
    func lost(_ e: Error, _ idxs: [Int]) throws(PlanError) {
        let err = asReadError(e)
        if err.code == "stopped" { throw err }
        lastError = err
        failed.formUnion(idxs)
        if PlanReader.stopCodes.contains(err.code) { stopped = true }
    }
    func giveUp() throws(PlanError) -> Never {
        var err = lastError ?? PlanError(code: "failed")
        err.source = SpecSource(pages: total, files: files, read: .failed, skipped: nil)
        throw err
    }
    /// The engine did not answer: the read can not go on (it never happens with the engine in the app).
    func engineFailed(_ e: Error) -> PlanError {
        var err = asReadError(e)
        if err.code != "stopped" { err.source = SpecSource(pages: total, files: files, read: .failed, skipped: nil) }
        return err
    }
    /// Adds what was left out to a read, ready for the screens.
    func outcome(_ read: PlanRead) -> PlanRead {
        var out = read
        let f = failed.sorted()
        if !f.isEmpty {
            out.failedPages = f
            switch lastError?.code {
            case "busy": out.failedCode = .busy
            case "limit": out.failedCode = .limit
            case "timeout": out.failedCode = .timeout
            default: out.failedCode = .failed
            }
        }
        if !skipped.isEmpty { out.skippedPages = skipped }
        let partial = !f.isEmpty || !skipped.isEmpty
        out.partial = partial
        // Pages not read, for pricing: any page we did not see may hold millwork (big sets are priced by hand).
        let notRead = Set(f + skipped).count
        out.source = ReadSource(pages: total, files: files, read: partial ? .partial : .ai, skipped: notRead > 0 ? notRead : nil)
        return out
    }

    // 1. Big sets: look at every page small, find the useful ones.
    let big = total > PlanReader.maxReadPages
    let readStart = big ? 0.35 : 0
    if big {
        for at in stride(from: 0, to: total, by: PlanReader.triageBatch) {
            let batch = Array(pages[at ..< min(at + PlanReader.triageBatch, total)])
            let idx = batch.map(\.index)
            let blank = { (i: Int) in PlanPage(index: i, kind: .other, millwork: false) }
            if stopped {
                failed.formUnion(idx)
                triaged.append(contentsOf: idx.map(blank))
                continue
            }
            var imgs: [PageImage] = []
            for p in batch {
                let n = imgs.count + at + 1
                await say("triage", "Looking at page \(n) of \(total)", (0.3 * (Double(n) - 0.5)) / Double(total))
                imgs.append(try render(store, p, longSide: PlanReader.triageLongSide, textMax: PlanReader.triageTextMax))
            }
            await say("triage", "Finding the cabinet pages (\(min(total, at + batch.count)) of \(total) pages)", (0.3 * Double(at + batch.count)) / Double(total))
            if Task.isCancelled { throw PlanError(code: "stopped") }
            do {
                let res = try await api.triage(imgs)
                // The engine's normRead gives the pages exactly as normPages does (it is what it calls for `pages`).
                let sorted: PlanRead = try await engine.call("normRead", NormReadArgs(res: .object(["pages": res["pages"] ?? .null]), indexes: idx, model: ""))
                triaged.append(contentsOf: sorted.pages)
                // Pages the function could not sort (one of its model calls failed).
                let bad = (res["failed"]?.array ?? []).compactMap { $0.double.flatMap { Int(exactly: $0) } }.filter { idx.contains($0) }
                if !bad.isEmpty {
                    let said = res["code"]?.string
                    let code = said.flatMap { PlanReader.codes.contains($0) ? $0 : nil } ?? "failed"
                    try lost(PlanError(code: code, words: code == "busy" ? PlanError.busyWords : "Some pages could not be looked at.", status: 502), bad)
                }
            } catch {
                try lost(error, idx)
                triaged.append(contentsOf: idx.map(blank))
            }
        }
        if failed.count == total { try giveUp() }
        let plan: PlannedReads
        do {
            plan = try await engine.call("planReads", PlanReadsArgs(pages: triaged.filter { !failed.contains($0.index) }, perRead: PlanReader.maxReadPages, maxReads: maxReads))
        } catch {
            throw engineFailed(error)
        }
        groups = plan.groups
        skipped = plan.skipped
        if groups.isEmpty {
            await say("done", "We did not find cabinets or millwork in these pages", 1)
            return outcome(PlanRead(pages: triaged, areas: [], notes: [], model: ""))
        }
        let n = groups.flatMap { $0 }.count
        await say("triage", "Found \(plural(n, "page", "pages")) with cabinets or millwork", readStart)
    } else {
        groups = [pages.map(\.index)]
    }

    // 2. Read the chosen pages, one group at a time (later reads know what was found).
    var reads: [PlanRead] = []
    let allChosen = groups.flatMap { $0 }.count
    var done = 0
    let span = 1 - readStart
    for (g, idxs) in groups.enumerated() {
        if stopped {
            failed.formUnion(idxs)
            continue
        }
        var imgs: [PageImage] = []
        for i in idxs {
            guard let p = byIndex[i] else { continue }
            done += 1
            await say("reading", "Reading page \(done) of \(allChosen)", readStart + span * 0.15 * (Double(done) / Double(allChosen)))
            imgs.append(try render(store, p, longSide: PlanReader.readLongSide, textMax: PlanReader.readTextMax))
        }
        if imgs.isEmpty { continue }
        let context: String
        do {
            var found: [Area] = []
            if !reads.isEmpty {
                let merged: PlanRead = try await engine.call("combineReads", CombineArgs(reads: reads, triaged: nil))
                found = merged.areas
            }
            context = try await engine.call("context", ContextArgs(areas: found))
        } catch {
            throw engineFailed(error)
        }
        let msg = groups.count > 1
            ? "Finding cabinets and sizes (part \(g + 1) of \(groups.count))"
            : "Finding cabinets and sizes on \(plural(imgs.count, "page", "pages"))"
        // The model works for a minute or two: move the bar gently, never claim to be done.
        let from = readStart + span * (0.15 + 0.8 * (Double(g) / Double(groups.count)))
        let to = readStart + span * (0.15 + 0.8 * (Double(g + 1) / Double(groups.count)))
        let t0 = Date()
        await say("reading", msg, from)
        let tick = Task {
            while !Task.isCancelled {
                do { try await Task.sleep(nanoseconds: 1_000_000_000) } catch { return }
                if Task.isCancelled { return }
                let t = Date().timeIntervalSince(t0)
                await say("reading", msg, from + (to - from) * (1 - exp(-t / 60)) * 0.95)
            }
        }
        do {
            if Task.isCancelled { throw PlanError(code: "stopped") }
            let res = try await api.read(imgs, context: context.isEmpty ? nil : context)
            let model = res["model"]?.string ?? ""
            let normed: PlanRead = try await engine.call("normRead", NormReadArgs(res: res, indexes: imgs.map(\.index), model: model))
            reads.append(normed)
            tick.cancel()
            await tick.value
        } catch {
            // A part failing does not throw away what the other parts find.
            tick.cancel()
            await tick.value
            try lost(error, imgs.map(\.index))
        }
    }
    if reads.isEmpty { try giveUp() }

    // 3. Put it together.
    await say("reading", "Checking the sizes", 0.97)
    let combined: PlanRead
    do {
        combined = try await engine.call("combineReads", CombineArgs(reads: reads, triaged: big ? triaged : nil))
    } catch {
        throw engineFailed(error)
    }
    let result = outcome(combined)
    let missed = (result.failedPages?.count ?? 0) + (result.skippedPages?.count ?? 0)
    let found = result.areas.isEmpty ? "We did not find cabinets or millwork on these pages" : "Found \(plural(result.areas.count, "item", "items")) to price"
    await say("done", missed > 0 ? "\(found). \(plural(missed, "page was", "pages were")) not read." : found, 1)
    return result
}

// MARK: - Helpers

/// Tells the screen, with the fraction kept between 0 and 1.
private struct Say: Sendable {
    let progress: @MainActor @Sendable (ReadProgress) -> Void

    func callAsFunction(_ stage: String, _ message: String, _ fraction: Double) async {
        let update = ReadProgress(stage: stage, message: message, fraction: max(0, min(1, fraction)))
        await progress(update)
    }
}

private func plural(_ n: Int, _ one: String, _ many: String) -> String {
    "\(n) \(n == 1 ? one : many)"
}

/// A page as the reader takes it: a JPEG at `longSide` pixels and the words on the page.
/// Drawing a page is the heavy part, so it checks first that nobody has stopped the job.
private func render(_ store: PlanFileStore, _ page: PlanPageRef, longSide: Int, textMax: Int) throws(PlanError) -> PageImage {
    if Task.isCancelled { throw PlanError(code: "stopped") }
    do {
        let image = try store.jpeg(page, longSide: longSide)
        return PageImage(index: page.index, jpeg: image.data, width: image.width, height: image.height, text: store.text(page, max: textMax))
    } catch let error as PlanError {
        throw error
    } catch {
        throw PlanError(code: "failed")
    }
}

/// Any error as a PlanError. A task that was stopped is `stopped`, whatever error came out of the call it was waiting for.
private func asReadError(_ e: Error) -> PlanError {
    if let error = e as? PlanError { return error }
    if e is CancellationError || Task.isCancelled { return PlanError(code: "stopped") }
    return PlanError(code: "failed")
}

// What the engine takes and gives (src/lib/plans/native/engine.ts).

private struct PlanReadsArgs: Encodable {
    var pages: [PlanPage]
    var perRead: Int
    var maxReads: Int
}

private struct PlannedReads: Decodable {
    var groups: [[Int]]
    var skipped: [Int]
}

private struct NormReadArgs: Encodable {
    var res: JSONValue
    var indexes: [Int]
    var model: String
}

private struct CombineArgs: Encodable {
    var reads: [PlanRead]
    /// Left out (no `triaged` key) for a small set.
    var triaged: [PlanPage]?
}

private struct ContextArgs: Encodable {
    var areas: [Area]
}
