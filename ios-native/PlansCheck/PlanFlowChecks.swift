// Price my plans: checks for the flow state (PlanFlow.swift): the step rules, room and material actions,
// the saved draft and starting over. Called from main.swift. The real plans-engine.js plays the engine;
// a second engine that always fails plays "the engine is broken". Drafts live in temp folders.
import Foundation

extension PlansCheck {
    static func planFlowChecks(temp: URL, engine: PlansEngine) async {
        let fm = FileManager.default

        /// A parent folder (stands for Application Support) and the flow restored from it.
        func newParent() -> URL {
            let url = temp.appendingPathComponent("flow-\(UUID().uuidString)")
            try? fm.createDirectory(at: url, withIntermediateDirectories: true)
            return url
        }
        func newFlow(_ parent: URL? = nil) -> (flow: PlanFlow, parent: URL) {
            let dir = parent ?? newParent()
            return (PlanFlow.restore(directory: dir, engine: engine), dir)
        }
        func draftURL(_ parent: URL) -> URL {
            parent.appendingPathComponent("PriceMyPlans").appendingPathComponent("draft.json")
        }
        /// A picture the customer "picks", outside the draft folder.
        func pickedPhoto(_ name: String = "photo.jpg") throws -> URL {
            let dir = temp.appendingPathComponent("pick-\(UUID().uuidString)")
            try fm.createDirectory(at: dir, withIntermediateDirectories: true)
            let url = dir.appendingPathComponent(name)
            try solidJPEG(300, 200).write(to: url)
            return url
        }
        func waitFor(_ seconds: Double, _ condition: () -> Bool) async -> Bool {
            let end = Date().addingTimeInterval(seconds)
            while Date() < end {
                if condition() { return true }
                try? await Task.sleep(nanoseconds: 40_000_000)
            }
            return condition()
        }
        /// A flow restored from a draft.json that holds exactly `bytes`.
        func restore(_ bytes: Data, into parent: URL) throws -> PlanFlow {
            try bytes.write(to: draftURL(parent))
            return newFlow(parent).flow
        }
        func readDraft(_ parent: URL) throws -> [String: Any] {
            let data = try Data(contentsOf: draftURL(parent))
            guard let object = try JSONSerialization.jsonObject(with: data) as? [String: Any] else { throw Failure("draft.json is not an object") }
            return object
        }
        func writeDraft(_ parent: URL, _ object: [String: Any]) throws {
            try JSONSerialization.data(withJSONObject: object).write(to: draftURL(parent))
        }

        let someRead = PlanRead(pages: [], areas: [], notes: [], model: "test")
        let sentPrice = CustomerPrice(
            areas: [AreaPrice(areaId: "a1", name: "Kitchen", low: 9000, high: 12000, mid: 10500)],
            total: PriceRange(low: 9000, high: 12000, mid: 10500),
            handPriced: nil,
            install: CustomerPrice.Install(included: true, amount: 1200))
        let sentInfo = SentInfo(id: "d-1", viewToken: "tok-1", customerPrice: sentPrice, emailed: true)

        // ------------------------------------------------------------ the start, and the step rules

        await check("flow: a fresh flow starts on Plans with no rooms and the website's default materials") {
            let (flow, _) = newFlow()
            try expectEqual(flow.step, .plans, "step")
            try expectEqual(flow.reached, 0, "reached")
            try expect(flow.spec.areas.isEmpty, "areas")
            try expectEqual(flow.spec.version, 1, "version")
            try expectEqual(flow.spec.materials, Materials.defaults, "materials")
            try expect(flow.spec.source == nil && flow.spec.install == nil && flow.spec.projectType == nil, "no source, install or project type yet")
            try expectEqual(flow.contact, ContactDraft.empty, "contact")
            try expectEqual(flow.contact.role, .homeowner, "role")
            try expect(flow.readStatus == .none && flow.readError == nil, "read state")
            try expect(!flow.consentAI, "consent")
            try expect(flow.sent == nil && flow.pendingPayment == nil, "sent")
            try expect(flow.activeAreaID == nil && flow.planFiles.isEmpty && flow.files.files.isEmpty, "room and files")
            try expect(!flow.isHandOnly, "hand only")
            try expectEqual(FlowStep.allCases, [.plans, .check, .materials, .design, .send], "the steps")
        }

        await check("flow: step rules follow store.test.ts (no skipping ahead without rooms)") {
            let (flow, _) = newFlow()
            try expect(flow.canReach(.plans) && flow.canReach(.check), "plans and check are always open")
            try expect(!flow.canReach(.materials) && !flow.canReach(.design) && !flow.canReach(.send), "no rooms, nothing past Check")
            flow.goTo(.materials)
            try expectEqual(flow.step, .plans, "goTo(materials) without rooms")
            flow.goTo(.check)
            try expectEqual(flow.step, .check, "goTo(check)")
            try expectEqual(flow.reached, 1, "reached after check")

            flow.addArea(.closet)
            for step in FlowStep.allCases { try expect(flow.canReach(step), "\(step) with a room") }
            flow.goTo(.materials)
            try expectEqual(flow.step, .materials, "goTo(materials) with a room")
            try expectEqual(flow.reached, 2, "reached after materials")
            // The step bar jumps back, and only as far forward as the person has been.
            try expect(flow.canJump(.plans) && flow.canJump(.check), "back is open")
            try expect(!flow.canJump(.materials), "the step already shown")
            try expect(!flow.canJump(.design) && !flow.canJump(.send), "not reached yet")
            flow.goTo(.send)
            try expectEqual(flow.reached, 4, "reached after send")
            flow.goTo(.check)
            try expectEqual(flow.step, .check, "back to check")
            try expectEqual(flow.reached, 4, "reached never goes down")
            try expect(flow.canJump(.send) && flow.canJump(.design) && flow.canJump(.materials) && flow.canJump(.plans), "forward again to where they were")
            try expect(!flow.canJump(.check), "the step already shown")
            // Without rooms a reached step is not open any more (the rooms were removed).
            for area in flow.spec.areas { flow.removeArea(id: area.id) }
            try expect(!flow.canJump(.send) && !flow.canJump(.materials), "no rooms, no jump")
            try expect(flow.canJump(.plans), "plans is always open")
        }

        await check("flow: hand only means no rooms and a failed read, and opens Send when plans were added") {
            let (flow, _) = newFlow()
            try expect(!flow.isHandOnly, "fresh")
            flow.setPlanSource(read: .typed)
            try expect(!flow.isHandOnly, "typed, no rooms")
            flow.setPlanSource(read: .partial)
            try expect(!flow.isHandOnly, "partial, no rooms")
            flow.setPlanSource(read: .ai)
            try expect(!flow.isHandOnly, "ai, no rooms")
            flow.setPlanSource(read: .failed)
            try expect(flow.isHandOnly, "failed, no rooms")
            try expect(!flow.canReach(.send), "hand only without plan files cannot send")
            try expect(!flow.canReach(.materials) && !flow.canReach(.design), "hand only never reaches materials or design")
            let area = flow.addArea(.bar)
            try expect(!flow.isHandOnly, "failed read but a room")
            if let area { flow.removeArea(id: area.id) }
            try expect(flow.isHandOnly, "no rooms again")
            _ = try await flow.addFile(url: pickedPhoto())
            try expect(flow.canReach(.send), "hand only with a plan file can send")
            try expect(!flow.canReach(.materials) && !flow.canReach(.design), "still not materials or design")
        }

        await check("flow: setPlanSource keeps the file count, the page count and what was skipped") {
            let (flow, _) = newFlow()
            flow.setPlanSource(read: .typed)
            try expectEqual(flow.spec.source, SpecSource(pages: nil, files: nil, read: .typed, skipped: nil), "no files, no pages")
            _ = try await flow.addFile(url: pickedPhoto("a.jpg"))
            _ = try await flow.addFile(url: pickedPhoto("b.jpg"))
            flow.setPlanSource(read: .partial, pages: 12)
            try expectEqual(flow.spec.source, SpecSource(pages: 12, files: 2, read: .partial, skipped: nil), "files and pages")
            var skippedRead = someRead
            skippedRead.source = ReadSource(pages: 12, files: 2, read: .partial, skipped: 4)
            flow.loadRead(skippedRead, totalPages: 12)
            try expectEqual(flow.spec.source, SpecSource(pages: 12, files: 2, read: .partial, skipped: 4), "a read's source")
            flow.setPlanSource(read: .ai, pages: nil)
            try expectEqual(flow.spec.source, SpecSource(pages: 12, files: 2, read: .ai, skipped: 4), "an earlier page count and skipped survive")
            flow.setPlanSource(read: .ai, pages: 0)
            try expectEqual(flow.spec.source?.pages, 12, "0 pages is not a count")
        }

        // ------------------------------------------------------------ rooms

        await check("flow: addArea uses the engine's makeArea, numbers the names and keeps the preview on the first room") {
            let (flow, _) = newFlow()
            let k = try expect(flow.addArea(.kitchen), "kitchen")
            let c1 = try expect(flow.addArea(.closet), "closet")
            let c2 = try expect(flow.addArea(.closet), "second closet")
            let c3 = try expect(flow.addArea(.closet), "third closet")
            let v1 = try expect(flow.addArea(.vanity), "vanity")
            let v2 = try expect(flow.addArea(.vanity), "second vanity")
            try expectEqual([k.name, c1.name, c2.name, c3.name, v1.name, v2.name],
                            ["Kitchen", "Closet", "Closet 2", "Closet 3", "Bathroom vanity", "Bathroom vanity 2"], "names")
            try expectEqual(flow.spec.areas.map(\.id), [k, c1, c2, c3, v1, v2].map(\.id), "areas in order")
            try expectEqual(Set(flow.spec.areas.map(\.id)).count, 6, "ids are unique")
            try expect(k.id.count > 0, "id")
            try expectEqual(flow.activeAreaID, k.id, "the first room is shown")
            try expect(!(k.kitchen?.walls.isEmpty ?? true), "kitchen sizes")
            // The sizes come from the engine, not from Swift.
            let fromEngine: Area = try engine.call("makeArea", ["kind": "closet"])
            try expectEqual(c1.closet, fromEngine.closet, "closet sizes")
            for kind in AreaKind.allCases {
                let area = try expect(flow.addArea(kind), "\(kind)")
                let layout: AreaLayout = try engine.call("layout", ["area": area])
                try expect(!layout.runs.isEmpty, "\(kind) lays out")
            }
            try expect(flow.startedAt != nil, "the clock for the spam guard started")
        }

        await check("flow: updateArea keeps the id and removeArea keeps the preview on a room that exists") {
            let (flow, _) = newFlow()
            let a = try expect(flow.addArea(.kitchen), "kitchen")
            let b = try expect(flow.addArea(.bar), "bar")
            var renamed = a
            renamed.name = "Main kitchen"
            flow.updateArea(renamed)
            try expectEqual(flow.spec.areas.map(\.name), ["Main kitchen", "Bar"], "renamed")
            var stranger = b
            stranger.id = "no-such-room"
            stranger.name = "Nowhere"
            flow.updateArea(stranger)
            try expectEqual(flow.spec.areas.map(\.name), ["Main kitchen", "Bar"], "an unknown id changes nothing")
            flow.activeAreaID = b.id
            flow.removeArea(id: "no-such-room")
            try expectEqual(flow.spec.areas.count, 2, "removing an unknown id")
            flow.removeArea(id: a.id)
            try expectEqual(flow.spec.areas.map(\.id), [b.id], "kitchen removed")
            try expectEqual(flow.activeAreaID, b.id, "the preview stays on the bar")
            let c = try expect(flow.addArea(.closet), "closet")
            flow.removeArea(id: b.id)
            try expectEqual(flow.activeAreaID, c.id, "the preview moves to the room that is left")
            flow.removeArea(id: c.id)
            try expect(flow.activeAreaID == nil && flow.spec.areas.isEmpty, "no rooms, no preview")
        }

        // ------------------------------------------------------------ materials

        await check("flow: one material set for every room, own choices per room, and back to the shared set") {
            let (flow, _) = newFlow()
            let a = try expect(flow.addArea(.kitchen), "kitchen")
            let b = try expect(flow.addArea(.vanity), "vanity")
            flow.setMaterials(PartialMaterials(finish: "tafisa-white--"))
            try expectEqual(flow.spec.materials, Materials(door: Materials.defaults.door, finish: "tafisa-white--", counter: Materials.defaults.counter, hardware: Materials.defaults.hardware), "a patch changes only its fields")
            flow.setAreaMaterials(id: b.id, PartialMaterials(finish: "shinnoki-s4-pure-walnut"))
            // Own choices copy the shared set first, then apply the patch.
            try expectEqual(flow.spec.areas[1].materials,
                            PartialMaterials(door: Materials.defaults.door, finish: "shinnoki-s4-pure-walnut", counter: Materials.defaults.counter, hardware: Materials.defaults.hardware),
                            "the vanity's own set")
            try expect(flow.spec.areas[0].materials == nil, "the kitchen still follows the shared set")
            // The shared set changes the kitchen, not the vanity with its own choices.
            flow.setMaterials(PartialMaterials(door: .shaker))
            try expectEqual(flow.spec.materials.door, .shaker, "shared door")
            try expect(flow.spec.areas[0].materials == nil, "the kitchen follows")
            try expectEqual(flow.spec.areas[1].materials?.door, Materials.defaults.door, "the vanity keeps its door")
            // A second patch keeps the first one.
            flow.setAreaMaterials(id: b.id, PartialMaterials(hardware: .black))
            try expectEqual(flow.spec.areas[1].materials?.finish, "shinnoki-s4-pure-walnut", "earlier own finish")
            try expectEqual(flow.spec.areas[1].materials?.hardware, .black, "own handles")
            // Back to the shared set.
            flow.setAreaMaterials(id: b.id, nil)
            try expect(flow.spec.areas[1].materials == nil, "own choices dropped")
            try expectEqual(flow.spec.materials.finish, "tafisa-white--", "the shared finish is still there")
            // An unknown room changes nothing.
            let before = flow.spec
            flow.setAreaMaterials(id: "no-such-room", PartialMaterials(finish: "x"))
            flow.setAreaMaterials(id: "no-such-room", nil)
            try expectEqual(flow.spec, before, "unknown room")
            try expect(a.id != b.id, "two rooms")
        }

        await check("flow: a room without a countertop never copies one from the shared set") {
            let (flow, _) = newFlow()
            let closet = try expect(flow.addArea(.closet), "closet")
            let paneling = try expect(flow.addArea(.paneling), "paneling")
            let bar = try expect(flow.addArea(.bar), "bar")
            let built = try expect(flow.addArea(.builtin), "built-in")
            for id in [closet.id, paneling.id, built.id] { flow.setAreaMaterials(id: id, PartialMaterials(finish: "tafisa-black")) }
            flow.setAreaMaterials(id: bar.id, PartialMaterials(finish: "tafisa-black"))
            for index in [0, 1, 3] {
                try expect(flow.spec.areas[index].materials?.counter == nil, "\(flow.spec.areas[index].name) has no own counter")
                try expectEqual(flow.spec.areas[index].materials?.finish, "tafisa-black", "\(flow.spec.areas[index].name) finish")
                try expectEqual(flow.spec.areas[index].materials?.door, Materials.defaults.door, "\(flow.spec.areas[index].name) door copied")
                try expectEqual(flow.spec.areas[index].materials?.hardware, Materials.defaults.hardware, "\(flow.spec.areas[index].name) handles copied")
            }
            try expectEqual(flow.spec.areas[2].materials?.counter, Materials.defaults.counter, "a bar takes a counter")
            // A counter that is asked for on purpose is kept.
            flow.setAreaMaterials(id: closet.id, PartialMaterials(counter: "own"))
            try expectEqual(flow.spec.areas[0].materials?.counter, "own", "asked for")
        }

        await check("flow: install and home or business are set on the spec") {
            let (flow, _) = newFlow()
            flow.setInstall(false)
            try expectEqual(flow.spec.install, false, "install")
            flow.setInstall(true)
            try expectEqual(flow.spec.install, true, "install again")
            flow.setProjectType(.business)
            try expectEqual(flow.spec.projectType, .business, "business")
            flow.setProjectType(.home)
            try expectEqual(flow.spec.projectType, .home, "home")
        }

        // ------------------------------------------------------------ reading

        await check("flow: loadRead goes through the engine: sizes filled in, notes, model, coverage, where the rooms came from") {
            let (flow, _) = newFlow()
            _ = try await flow.addFile(url: pickedPhoto())
            flow.readStatus = .reading
            flow.readError = PlanError(code: "busy")
            var read = someRead
            read.areas = [
                Area(id: "k1", kind: .kitchen, name: "Kitchen", check: "Please check the right wall"),
                Area(id: "", kind: .vanity, name: ""),
            ]
            read.notes = ["Finish schedule on page 3"]
            read.model = "gemini-test"
            read.partial = true
            read.skippedPages = [3, 4]
            read.failedPages = [4, 5]
            read.projectType = .business
            flow.loadRead(read, totalPages: 10)
            try expectEqual(flow.spec.areas.count, 2, "rooms")
            let k = flow.spec.areas[0], v = flow.spec.areas[1]
            try expect(!(k.kitchen?.walls.isEmpty ?? true) && k.kitchen?.appliances.sink == true, "the kitchen got its sizes")
            try expectEqual(k.check, "Please check the right wall", "the reader's note is kept")
            try expect(!v.id.isEmpty, "the engine made an id")
            try expectEqual(v.name, "Bathroom vanity", "the engine named the room")
            try expectEqual(v.vanity?.width, 36, "vanity sizes")
            try expectEqual(flow.readNotes, ["Finish schedule on page 3"], "notes")
            try expectEqual(flow.readModel, "gemini-test", "model")
            try expectEqual(flow.readStatus, .done, "status")
            try expect(flow.readError == nil, "an old error is gone")
            try expectEqual(flow.roomSource, .upload, "rooms came from an upload")
            try expectEqual(flow.readInfo, ReadCoverage(total: 10, read: 7), "pages not read: 3, 4 and 5 are missed")
            try expectEqual(flow.activeAreaID, k.id, "the first room is shown")
            try expectEqual(flow.spec.source, SpecSource(pages: 10, files: 1, read: .partial, skipped: nil), "source from the page and file counts")
            try expectEqual(flow.spec.projectType, .business, "home or business from the plans")

            // A read that took everything: no coverage note, read "ai".
            let (whole, _) = newFlow()
            var all = someRead
            all.areas = [Area(id: "a", kind: .bar, name: "Bar")]
            all.pages = (0..<3).map { PlanPage(index: $0, kind: .cabinetPlan, millwork: true) }
            whole.loadRead(all, totalPages: 3)
            try expect(whole.readInfo == nil, "nothing left out")
            try expectEqual(whole.spec.source, SpecSource(pages: 3, files: nil, read: .ai, skipped: nil), "source for a whole read")

            // The reader's own source wins, and a read that found nothing is "partial", never "failed".
            let (own, _) = newFlow()
            var sourced = someRead
            sourced.areas = [Area(id: "a", kind: .bar, name: "Bar")]
            sourced.source = ReadSource(pages: 50, files: 3, read: .failed, skipped: 6)
            own.loadRead(sourced, totalPages: 50)
            try expectEqual(own.spec.source, SpecSource(pages: 50, files: 3, read: .partial, skipped: 6), "the read's source")
        }

        await check("flow: loadRead with append adds to typed rooms and keeps the preview") {
            let (flow, _) = newFlow()
            let typed = try expect(flow.addArea(.kitchen), "kitchen")
            flow.roomSource = .typed
            var read = someRead
            read.areas = [Area(id: "f1", kind: .kitchen, name: "kitchen"), Area(id: "f2", kind: .bar, name: "Bar")]
            flow.loadRead(read, totalPages: 2, append: true)
            try expectEqual(flow.spec.areas.map(\.name), ["Kitchen", "kitchen (from your plans)", "Bar"], "found rooms come after the typed ones")
            try expectEqual(flow.roomSource, .typed, "the source stays typed")
            try expectEqual(flow.activeAreaID, typed.id, "the preview stays")
            // Without append the found rooms replace the typed ones.
            flow.loadRead(read, totalPages: 2)
            try expectEqual(flow.spec.areas.map(\.id), ["f1", "f2"], "replaced")
            try expectEqual(flow.activeAreaID, "f1", "the preview moves to the first found room")
            try expectEqual(flow.roomSource, .upload, "upload")
        }

        // ------------------------------------------------------------ plan files and "send as they are"

        await check("flow: plan files mirror the store, and a typed or hand-priced source follows the page count") {
            let (flow, parent) = newFlow()
            try expect(flow.startedAt == nil, "not started")
            let one = try await flow.addFile(url: pickedPhoto("one.jpg"))
            try expectEqual(flow.planFiles.map(\.id), [one.id], "mirror after add")
            try expectEqual(flow.files.files.map(\.id), [one.id], "the store itself")
            try expect(flow.startedAt != nil, "adding plans starts the clock")
            flow.setPlanSource(read: .typed)
            try expectEqual(flow.spec.source, SpecSource(pages: nil, files: 1, read: .typed, skipped: nil), "typed with one file")
            let scan = try await flow.addFile(jpegPages: [solidJPEG(200, 300), solidJPEG(200, 300)], name: "scan.pdf")
            try expectEqual(scan.pageCount, 2, "the scan has two pages")
            try expectEqual(flow.spec.source, SpecSource(pages: 3, files: 2, read: .typed, skipped: nil), "pages follow the files")
            let stored = flow.files.original(id: one.id)
            try expect(fm.fileExists(atPath: stored.path), "the original is in the draft folder")
            try expect(stored.path.hasPrefix(parent.appendingPathComponent("PriceMyPlans").path), "inside PriceMyPlans")
            flow.removeFile(id: one.id)
            try expectEqual(flow.planFiles.map(\.id), [scan.id], "mirror after remove")
            try expect(!fm.fileExists(atPath: stored.path), "the original is gone")
            // A read that read the pages does not change its source when files change.
            flow.setPlanSource(read: .ai, pages: 2)
            _ = try await flow.addFile(url: pickedPhoto("two.jpg"))
            try expectEqual(flow.spec.source?.pages, 2, "an ai source keeps its pages")
            // A file that cannot be added says why and changes nothing.
            let bad = temp.appendingPathComponent("not-a-plan.pdf")
            try Data("hello".utf8).write(to: bad)
            let count = flow.planFiles.count
            let e = try await planError("bad file") { _ = try await flow.addFile(url: bad) }
            try expectEqual(e.code, "invalid", "code")
            try expectEqual(flow.planFiles.count, count, "nothing added")
        }

        await check("flow: sendPlansAsTheyAre marks the read failed with the files and pages, and goes to Send") {
            let (flow, _) = newFlow()
            _ = try await flow.addFile(url: pickedPhoto())
            _ = try await flow.addFile(jpegPages: [solidJPEG(200, 300), solidJPEG(200, 300)], name: "scan.pdf")
            flow.readStatus = .reading
            flow.sendPlansAsTheyAre()
            try expectEqual(flow.spec.source, SpecSource(pages: 3, files: 2, read: .failed, skipped: nil), "source")
            try expectEqual(flow.readStatus, .failed, "a read that was still going is failed")
            try expect(flow.isHandOnly, "hand only")
            try expectEqual(flow.step, .send, "step")
            try expectEqual(flow.reached, 4, "reached")

            // The read status stays as it is when the read had finished.
            let (back, _) = newFlow()
            _ = try await back.addFile(url: pickedPhoto())
            back.readStatus = .done
            back.setPlanSource(read: .partial, pages: 9)
            back.sendPlansAsTheyAre()
            try expectEqual(back.readStatus, .done, "status")
            try expectEqual(back.spec.source, SpecSource(pages: 1, files: 1, read: .failed, skipped: nil), "pages are counted from the files")

            // No plan files and no rooms: the source is set, but there is nothing to send.
            let (empty, _) = newFlow()
            empty.sendPlansAsTheyAre()
            try expectEqual(empty.spec.source, SpecSource(pages: nil, files: nil, read: .failed, skipped: nil), "empty source")
            try expectEqual(empty.step, .plans, "stays where it is")
        }

        // ------------------------------------------------------------ the saved draft

        await check("flow: save and restore bring back the step, the contact and the spec (Review Focus 3)") {
            let (flow, parent) = newFlow()
            let k = try expect(flow.addArea(.kitchen), "kitchen")
            _ = flow.addArea(.closet)
            flow.setMaterials(PartialMaterials(door: .shaker, finish: "tafisa-muse"))
            flow.setAreaMaterials(id: k.id, PartialMaterials(hardware: .steel))
            flow.setInstall(false)
            flow.setProjectType(.home)
            flow.contact = ContactDraft(name: "Dana Cohen", email: "dana@example.com", phone: "718 555 0100", address: "11211",
                                        role: .designer, timing: .oneToThree, notes: "Cabinets only, no stone")
            flow.consentAI = true
            flow.readStatus = .done
            flow.goTo(.send)
            flow.save()
            try expect(fm.fileExists(atPath: draftURL(parent).path), "draft.json is in PriceMyPlans")

            let (back, _) = newFlow(parent)
            try expectEqual(back.step, .send, "step")
            try expectEqual(back.reached, 4, "reached")
            try expectEqual(back.contact, flow.contact, "contact")
            try expectEqual(back.contact.timing, .oneToThree, "timing")
            try expectEqual(back.contact.role, .designer, "role")
            try expectEqual(back.spec, flow.spec, "spec")
            try expectEqual(back.activeAreaID, flow.activeAreaID, "active room")
            try expect(back.consentAI, "consent is remembered")
            try expectEqual(back.readStatus, .done, "read status")
            try expect(abs((back.startedAt?.timeIntervalSinceReferenceDate ?? 0) - (flow.startedAt?.timeIntervalSinceReferenceDate ?? 1)) < 0.001, "the clock")
            try expectEqual(back.saveCount, 0, "restoring writes nothing")
            // Nothing but the draft and the plan-file list is in the folder (the write left no temporary file).
            let names = Set(try fm.contentsOfDirectory(atPath: parent.appendingPathComponent("PriceMyPlans").path))
            try expect(names.isSubset(of: ["draft.json", "plan-files.json", "thumbs"]), "folder holds \(names.sorted())")
        }

        await check("flow: the last plan read survives save and restore, and Start over clears it") {
            let (flow, parent) = newFlow()
            let read = PlanRead(pages: [], areas: [], notes: ["Unit 4B"], model: "gemini-test")
            flow.lastRead = read
            flow.save()
            let (back, _) = newFlow(parent)
            try expectEqual(back.lastRead, read, "lastRead restored")
            back.startOver()
            try expect(back.lastRead == nil, "start over clears it")
        }

        await check("flow: a sent design, a payment that is waiting and a read error come back after a relaunch") {
            let (flow, parent) = newFlow()
            flow.addArea(.kitchen)
            var failed = PlanError(code: "busy", words: PlanError.busyWords, status: 429)
            failed.source = SpecSource(pages: 3, files: 1, read: .failed, skipped: nil)
            flow.readStatus = .failed
            flow.readError = failed
            flow.pendingPayment = PendingPayment(id: "d-9", viewToken: "tok-9")
            flow.save()
            let (waiting, _) = newFlow(parent)
            try expectEqual(waiting.readError, failed, "read error")
            try expectEqual(waiting.readStatus, .failed, "failed stays failed")
            try expectEqual(waiting.pendingPayment, PendingPayment(id: "d-9", viewToken: "tok-9"), "pending payment")
            try expect(waiting.sent == nil, "not sent")

            flow.setSent(sentInfo)
            let (sent, _) = newFlow(parent)
            try expectEqual(sent.sent, sentInfo, "sent")
            try expect(sent.pendingPayment == nil, "the payment is no longer waiting")
            try expectEqual(sent.spec, flow.spec, "the design stays for the Sent screen")
        }

        await check("flow: setSent keeps the design, drops the plan files (they are with us now) and saves at once") {
            let (flow, parent) = newFlow()
            flow.addArea(.kitchen)
            let file = try await flow.addFile(url: pickedPhoto())
            flow.goTo(.send)
            flow.contact.name = "Ann"
            flow.setSent(sentInfo)
            try expectEqual(flow.sent, sentInfo, "sent")
            try expect(flow.planFiles.isEmpty && flow.files.files.isEmpty, "plan files cleared")
            try expect(!fm.fileExists(atPath: flow.files.original(id: file.id).path), "the original is gone")
            try expectEqual(flow.spec.areas.count, 1, "the rooms stay")
            try expectEqual(flow.contact.name, "Ann", "the contact stays until Start over")
            try expectEqual(try readDraft(parent)["sent"] != nil, true, "saved without waiting")
            let (back, _) = newFlow(parent)
            try expectEqual(back.sent, sentInfo, "sent after relaunch")
            try expectEqual(back.step, .send, "step")
        }

        await check("flow: a read that was cut short comes back as stopped, and a step that needs rooms falls back") {
            let (flow, parent) = newFlow()
            let area = try expect(flow.addArea(.kitchen), "kitchen")
            flow.goTo(.design)
            flow.readStatus = .reading
            flow.save()
            let (stopped, _) = newFlow(parent)
            try expectEqual(stopped.readStatus, .stopped, "reading was cut short")
            try expectEqual(stopped.step, .design, "the step stays while the rooms are there")

            // No rooms (a draft edited by hand): back to the start...
            var draft = try readDraft(parent)
            var spec = try expect(draft["spec"] as? [String: Any], "spec object")
            spec["areas"] = [Any]()
            draft["spec"] = spec
            try writeDraft(parent, draft)
            let (none, _) = newFlow(parent)
            try expectEqual(none.step, .plans, "no rooms, no files")
            try expect(none.spec.areas.isEmpty, "no rooms")
            try expect(none.activeAreaID == nil, "the preview pointed at a room that is gone")
            // ...or to Check when plan files are still kept.
            _ = try await none.addFile(url: pickedPhoto())
            try writeDraft(parent, draft)
            let (files, _) = newFlow(parent)
            try expectEqual(files.step, .check, "no rooms, but plans")
            try expectEqual(files.planFiles.count, 1, "the plan files are restored")
            // A hand-priced design with its plan files can still be on Send.
            draft["step"] = "send"
            spec["source"] = ["pages": 1, "files": 1, "read": "failed"]
            draft["spec"] = spec
            try writeDraft(parent, draft)
            let (hand, _) = newFlow(parent)
            try expectEqual(hand.step, .send, "hand only with plans stays on Send")
            // An active room that is gone is replaced by the first room.
            var again = try readDraft(parent)
            spec["areas"] = try jsonObjectArray(area)
            again["spec"] = spec
            again["activeAreaID"] = "gone"
            try writeDraft(parent, again)
            let (active, _) = newFlow(parent)
            try expectEqual(active.activeAreaID, area.id, "the first room is shown")
        }

        await check("flow: a missing, empty, cut off or garbled draft.json starts fresh and never crashes; plan files stay") {
            // No draft at all.
            let (fresh, _) = newFlow()
            try expectEqual(fresh.step, .plans, "step")

            let (flow, parent) = newFlow()
            flow.addArea(.kitchen)
            _ = try await flow.addFile(url: pickedPhoto())
            flow.contact = ContactDraft(name: "Dana", email: "dana@example.com", phone: "", address: "", role: .contractor, timing: nil, notes: "")
            flow.goTo(.send)
            flow.save()
            let whole = try Data(contentsOf: draftURL(parent))
            try expect(whole.count > 100, "a real draft")

            let broken: [(String, Data)] = [
                ("truncated to a half", whole.prefix(whole.count / 2)),
                ("truncated to 10 bytes", whole.prefix(10)),
                ("empty", Data()),
                ("not json", Data("not json at all".utf8)),
                ("an array", Data("[1,2,3]".utf8)),
                ("a string", Data("\"hello\"".utf8)),
                ("binary", Data([0x00, 0xFF, 0xFE, 0x80, 0x81])),
            ]
            for (what, bytes) in broken {
                let back = try restore(bytes, into: parent)
                try expectEqual(back.step, .plans, "\(what): step")
                try expectEqual(back.reached, 0, "\(what): reached")
                try expect(back.spec.areas.isEmpty, "\(what): rooms")
                try expectEqual(back.contact, .empty, "\(what): contact")
                try expectEqual(back.spec.materials, .defaults, "\(what): materials")
                try expectEqual(back.planFiles.count, 1, "\(what): the plan file is still there")
            }
            // An empty object is a draft with nothing in it.
            let blank = try restore(Data("{}".utf8), into: parent)
            try expect(blank.step == .plans && blank.spec.areas.isEmpty, "{}")
            // One bad part does not take the others with it.
            let mixed = try restore(Data(#"{"step":"nonsense","spec":{"areas":"x"},"contact":{"name":"Ann","email":"a@b.co","timing":"someday","extra":1},"consentAI":true}"#.utf8), into: parent)
            try expectEqual(mixed.step, .plans, "bad step")
            try expect(mixed.spec.areas.isEmpty, "bad spec")
            try expectEqual(mixed.contact.name, "Ann", "contact name survives")
            try expectEqual(mixed.contact.email, "a@b.co", "contact email survives")
            try expect(mixed.contact.timing == nil && mixed.contact.role == .homeowner, "unknown timing, missing role")
            try expect(mixed.consentAI, "consent survives")
            // The next save repairs the draft.
            mixed.save()
            let (healed, _) = newFlow(parent)
            try expectEqual(healed.contact.name, "Ann", "after a save")
            try expectEqual(try readDraft(parent)["step"] as? String, "plans", "valid again")
        }

        // ------------------------------------------------------------ saving

        await check("flow: saving waits half a second, turns a burst of changes into one write, and an explicit save cancels the wait") {
            let (flow, parent) = newFlow()
            let started = ContinuousClock.now
            flow.addArea(.kitchen)
            flow.setInstall(false)
            flow.contact.name = "Dana"
            flow.consentAI = true
            try expect(!fm.fileExists(atPath: draftURL(parent).path), "nothing is written at once")
            try expectEqual(flow.saveCount, 0, "no write yet")
            let wrote = await waitFor(6) { fm.fileExists(atPath: draftURL(parent).path) }
            try expect(wrote, "the draft was written after the pause")
            let waited = ContinuousClock.now - started
            try expect(waited >= .milliseconds(450), "written after \(waited), not half a second")
            _ = await waitFor(1) { false }
            try expectEqual(flow.saveCount, 1, "four changes, one write")
            let (back, _) = newFlow(parent)
            try expectEqual(back.contact.name, "Dana", "contact")
            try expectEqual(back.spec.install, false, "install")
            try expect(back.consentAI && back.spec.areas.count == 1, "consent and room")

            // Changes made after a write are written too.
            flow.setProjectType(.business)
            flow.save()
            try expectEqual(flow.saveCount, 2, "explicit save writes now")
            _ = await waitFor(1) { false }
            try expectEqual(flow.saveCount, 2, "the wait that was pending is cancelled")
            try expectEqual(try readDraft(parent)["spec"] != nil, true, "spec saved")
            let (again, _) = newFlow(parent)
            try expectEqual(again.spec.projectType, .business, "project type")
        }

        await check("flow: setting the step, the preview, the read status or the read error is saved too") {
            let (flow, parent) = newFlow()
            flow.addArea(.kitchen)
            let b = try expect(flow.addArea(.bar), "bar")
            flow.save()
            flow.activeAreaID = b.id
            flow.step = .materials
            flow.readStatus = .failed
            flow.readError = PlanError(code: "timeout")
            flow.roomSource = .typed
            try expectEqual(flow.reached, 2, "setting the step moves reached")
            flow.save()
            let (back, _) = newFlow(parent)
            try expectEqual(back.activeAreaID, b.id, "preview")
            try expectEqual(back.step, .materials, "step")
            try expectEqual(back.reached, 2, "reached")
            try expectEqual(back.readError?.code, "timeout", "error")
            try expectEqual(back.readError?.words, PlanError.defaultWords("timeout"), "error words")
            try expectEqual(back.roomSource, .typed, "room source")
        }

        // ------------------------------------------------------------ starting over

        await check("flow: startOver keeps name, email, phone and role and clears the rest, files included") {
            let (flow, parent) = newFlow()
            flow.addArea(.kitchen)
            flow.addArea(.vanity)
            flow.setInstall(false)
            flow.setProjectType(.business)
            flow.setMaterials(PartialMaterials(door: .slab))
            let file = try await flow.addFile(url: pickedPhoto())
            var partialRead = someRead
            partialRead.notes = ["A note"]
            partialRead.partial = true
            partialRead.skippedPages = [1]
            flow.loadRead(partialRead, totalPages: 1, append: true)
            try expect(!flow.readNotes.isEmpty && flow.readInfo != nil && !flow.readModel.isEmpty, "the read left notes and coverage")
            flow.roomSource = .typed
            flow.readStatus = .failed
            flow.readError = PlanError(code: "failed")
            flow.contact = ContactDraft(name: "Dana", email: "dana@example.com", phone: "718 555 0100", address: "11211",
                                        role: .contractor, timing: .asap, notes: "Rush")
            flow.consentAI = true
            flow.pendingPayment = PendingPayment(id: "d", viewToken: "t")
            flow.goTo(.send)
            let saves = flow.saveCount
            let original = flow.files.original(id: file.id)
            try expect(fm.fileExists(atPath: original.path), "the file is there before")

            flow.startOver()
            try expectEqual(flow.contact, ContactDraft(name: "Dana", email: "dana@example.com", phone: "718 555 0100", address: "", role: .contractor, timing: nil, notes: ""), "contact")
            try expectEqual(flow.step, .plans, "step")
            try expectEqual(flow.reached, 0, "reached")
            try expect(flow.spec.areas.isEmpty, "rooms")
            try expectEqual(flow.spec, ProjectSpec(areas: [], materials: .defaults), "a fresh spec")
            try expect(flow.activeAreaID == nil && flow.startedAt == nil, "preview and clock")
            try expect(flow.readStatus == .none && flow.readError == nil && flow.readNotes.isEmpty && flow.readModel.isEmpty && flow.readInfo == nil, "read state")
            try expect(flow.roomSource == nil, "room source")
            try expect(flow.sent == nil && flow.pendingPayment == nil, "sent and payment")
            try expect(flow.planFiles.isEmpty && flow.files.files.isEmpty, "plan files")
            try expect(!fm.fileExists(atPath: original.path), "the original is deleted from the phone")
            try expect(flow.consentAI, "the consent tap is remembered on the phone")
            try expect(flow.saveCount > saves, "saved at once")
            let (back, _) = newFlow(parent)
            try expectEqual(back.step, .plans, "step after relaunch")
            try expect(back.spec.areas.isEmpty && back.planFiles.isEmpty && back.sent == nil, "nothing came back")
            try expectEqual(back.contact.email, "dana@example.com", "email kept")
            try expect(back.consentAI, "consent kept")
        }

        await check("flow: startOver after a send clears the Sent screen too") {
            let (flow, parent) = newFlow()
            flow.addArea(.closet)
            flow.contact.name = "Ann"
            flow.contact.email = "ann@example.com"
            flow.setSent(sentInfo)
            flow.startOver()
            try expect(flow.sent == nil, "sent")
            try expectEqual(flow.contact.email, "ann@example.com", "email")
            let (back, _) = newFlow(parent)
            try expect(back.sent == nil && back.spec.areas.isEmpty, "after a relaunch")
        }

        // ------------------------------------------------------------ a broken engine, and drift from the website

        await check("flow: an engine that fails never crashes the flow") {
            let script = temp.appendingPathComponent("broken-engine.js")
            try Data("var GCPlans = { call: function () { return JSON.stringify({ error: 'boom' }); } };".utf8).write(to: script)
            let broken = try PlansEngine(scriptURL: script)
            let flow = PlanFlow.restore(directory: newParent(), engine: broken)
            try expect(flow.addArea(.kitchen) == nil, "no room without the engine")
            try expect(flow.spec.areas.isEmpty, "no rooms")
            var read = someRead
            read.areas = [Area(id: "a", kind: .bar, name: "Bar")]
            flow.readStatus = .reading
            flow.loadRead(read, totalPages: 1)
            try expectEqual(flow.readStatus, .failed, "the read is marked failed")
            try expectEqual(flow.readError?.code, "failed", "with the plain words")
            try expect(flow.spec.areas.isEmpty, "the spec is unchanged")
            // The rest still works: hand-priced sending and saving.
            _ = try await flow.addFile(url: pickedPhoto())
            flow.sendPlansAsTheyAre()
            try expectEqual(flow.step, .send, "hand priced")
            flow.save()
        }

        await check("flow: the default materials and the countertop rule match the website's catalog.ts") {
            let repo = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            let catalog = repo.appendingPathComponent("supabase/functions/_shared/plans/catalog.ts")
            let text = try String(contentsOf: catalog, encoding: .utf8)
            func matches(_ pattern: String, in text: String) throws -> [[String]] {
                let regex = try NSRegularExpression(pattern: pattern)
                let range = NSRange(text.startIndex..., in: text)
                return regex.matches(in: text, range: range).map { m in
                    (0..<m.numberOfRanges).map { Range(m.range(at: $0), in: text).map { String(text[$0]) } ?? "" }
                }
            }
            let block = try expectOne(try matches(#"DEFAULT_MATERIALS: Materials = \{([^}]*)\}"#, in: text))[1]
            var web: [String: String] = [:]
            for pair in try matches(#"(\w+):\s*"([^"]*)""#, in: block) { web[pair[1]] = pair[2] }
            let ours = Materials.defaults
            try expectEqual(web["door"], ours.door.rawValue, "door")
            try expectEqual(web["finish"], ours.finish, "finish")
            try expectEqual(web["counter"], ours.counter, "counter")
            try expectEqual(web["hardware"], ours.hardware.rawValue, "hardware")
            // The same ids exist in the engine's catalog.
            let catalogInfo: Catalog = try engine.call("catalog")
            try expect(catalogInfo.doors.contains { $0.id == ours.door }, "the door is in the catalog")
            try expect(catalogInfo.hardware.contains { $0.id == ours.hardware }, "the handles are in the catalog")
            let finish: FinishInfo? = try engine.call("finish", ["id": ours.finish])
            let counter: FinishInfo? = try engine.call("finish", ["id": ours.counter])
            try expect(finish != nil && counter != nil, "the default finish and counter exist")

            let body = try expectOne(try matches(#"function hasCounter\(kind: Area\["kind"\]\): boolean \{([^}]*)\}"#, in: text))[1]
            let kinds = Set(try matches(#"kind === "(\w+)""#, in: body).map { $0[1] })
            try expectEqual(Set(AreaKind.allCases.filter(\.hasCounter).map(\.rawValue)), kinds, "rooms with a countertop")
            try expectEqual(kinds, ["kitchen", "vanity", "bar"], "the website's list")
        }
    }

    /// An Area as a JSON array element, for editing a saved draft by hand.
    private static func jsonObjectArray(_ area: Area) throws -> [Any] {
        let object = try JSONSerialization.jsonObject(with: JSONEncoder().encode(area))
        return [object]
    }
}
