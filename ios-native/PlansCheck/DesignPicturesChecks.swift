// Price my plans: checks for the website's picture rules in DesignPictures.swift (names, page grouping) and the
// engine calls the 3D panel uses to make them (materials, sendDrawings, tags). Called from main.swift.
// The pictures themselves need WebKit; the app's -panelCheck screen checks those.
import Foundation

extension PlansCheck {
    static func designPicturesChecks(engine: PlansEngine) async {
        await check("slug and marked page names are submit.ts's") {
            try expectEqual(DesignPictureRules.slug("Kitchen plans (v2)"), "Kitchen-plans-v2", "slug with spaces and brackets")
            try expectEqual(DesignPictureRules.slug("--a__b--c--"), "a__b-c", "dashes trimmed and squeezed")
            try expectEqual(DesignPictureRules.slug("Énorme café"), "norme-caf", "non-ASCII letters become dashes")
            try expectEqual(DesignPictureRules.slug("!!!"), "file", "nothing left")
            try expectEqual(DesignPictureRules.slug(""), "file", "empty")
            try expectEqual(DesignPictureRules.slug(String(repeating: "a", count: 80)), String(repeating: "a", count: 60), "cut at 60")
            try expectEqual(DesignPictureRules.markedPageName(pageNo: 3, fileName: "Smith Residence A-101.PDF"), "page-3-Smith-Residence-A-101.jpg", "pdf name")
            try expectEqual(DesignPictureRules.markedPageName(pageNo: 1, fileName: "IMG_0042.jpg"), "page-1-IMG_0042.jpg", "photo name")
            try expectEqual(DesignPictureRules.markedPageName(pageNo: 2, fileName: "plans.v2.final.pdf"), "page-2-plans-v2-final.jpg", "only the last extension goes")
            try expectEqual(DesignPictureRules.roomPictureName(areaId: "k1", view: "angle"), "k1-angle.png", "3D picture name")
        }

        await check("marks are grouped by page in the order the rooms first mark them, with their tags") {
            func area(_ id: String, _ kind: AreaKind, _ pages: [Int]) -> Area {
                Area(id: id, kind: kind, name: id, sources: pages.map { SourceBox(page: $0, box: [100, 100, 400, 500]) })
            }
            let areas = [area("k1", .kitchen, [4, 1]), area("v1", .vanity, [1]), area("c1", .closet, []), area("v2", .vanity, [7, 4])]
            let tags: [String: String] = try engine.call("tags", ["areas": areas])
            try expectEqual(tags, ["k1": "K1", "v1": "V1", "c1": "C1", "v2": "V2"], "tags")
            let grouped = DesignPictureRules.marksByPage(areas, tags: tags)
            try expectEqual(grouped.map(\.page), [4, 1, 7], "page order")
            try expectEqual(grouped[0].marks.map(\.tag), ["K1", "V2"], "page 4")
            try expectEqual(grouped[1].marks.map(\.tag), ["K1", "V1"], "page 1")
            try expectEqual(grouped[1].marks.map(\.kind), [.kitchen, .vanity], "kinds")
            try expectEqual(grouped[2].marks.map(\.tag), ["V2"], "page 7")
            try expect(DesignPictureRules.marksByPage([area("k1", .kitchen, [])], tags: tags).isEmpty, "no sources, no pages")
            // a mark goes to the page as markup.ts reads it
            let json = try jsonOf(grouped[0].marks[0])
            try expectEqual(json, try JSONValue.parse(Data(#"{"tag":"K1","kind":"kitchen","box":[100,100,400,500]}"#.utf8)), "mark JSON")
        }

        await check("materials: a room's own picks over the project's (engine)") {
            var kitchen: Area = try engine.call("makeArea", ["kind": "kitchen"])
            let panel: Area = try engine.call("makeArea", ["kind": "paneling"])
            let spec = ProjectSpec(areas: [kitchen, panel], materials: .defaults)
            struct Args: Encodable { var spec: ProjectSpec; var area: Area }
            let plain: Materials = try engine.call("materials", Args(spec: spec, area: kitchen))
            try expectEqual(plain, .defaults, "a kitchen with no picks of its own")
            kitchen.materials = PartialMaterials(finish: "shinnoki-s4-pure-walnut", hardware: .black)
            let own: Materials = try engine.call("materials", Args(spec: spec, area: kitchen))
            try expectEqual(own, Materials(door: Materials.defaults.door, finish: "shinnoki-s4-pure-walnut", counter: Materials.defaults.counter, hardware: .black), "own picks")
            let wall: Materials = try engine.call("materials", Args(spec: spec, area: panel))
            try expectEqual(wall.counter, "none", "paneling has no countertop")
            try expectEqual(wall.hardware, .push, "paneling has no handles")
        }

        await check("sendDrawings: the plan and each wall, light, 1600 px, named as the website") {
            let kitchen: Area = try engine.call("makeArea", ["kind": "kitchen"])
            let spec = ProjectSpec(areas: [kitchen], materials: .defaults)
            struct Args: Encodable { var area: Area; var spec: ProjectSpec }
            struct Sent: Decodable { var name: String; var svg: String; var width: Int }
            let layout: AreaLayout = try engine.call("layout", ["area": kitchen])
            let sent: [Sent] = try engine.call("sendDrawings", Args(area: kitchen, spec: spec))
            try expectEqual(sent.map(\.name), ["\(kitchen.id)-plan.png"] + layout.runs.indices.map { "\(kitchen.id)-wall-\($0 + 1).png" }, "names")
            try expect(sent.allSatisfy { $0.width == 1600 && $0.svg.hasPrefix("<svg") }, "every drawing is a 1600 px svg")
        }

        await check("a 3D picture is sent only when it is a PNG of at least 16 px a side") {
            try expect(DesignPictureRules.isUsable(width: 1600, height: 1000), "the picture size")
            try expect(DesignPictureRules.isUsable(width: 16, height: 16), "16 x 16")
            try expect(!DesignPictureRules.isUsable(width: 1, height: 1), "1 x 1 (a lost WebGL context)")
            try expect(!DesignPictureRules.isUsable(width: 15, height: 1000), "too narrow")
            try expect(!DesignPictureRules.isUsable(width: 1600, height: 15), "too low")
            try expect(!DesignPictureRules.isUsable(width: 0, height: 0), "empty")
            let size = DesignPictureRules.pngSize(pngHeader(width: 1600, height: 1000))
            try expectEqual(size?.width, 1600, "PNG width")
            try expectEqual(size?.height, 1000, "PNG height")
            try expectEqual(DesignPictureRules.pngSize(pngHeader(width: 70_000, height: 3))?.width, 70_000, "four-byte width")
            // the 1 x 1 PNG a lost context gives (161 bytes in the simulator)
            let lost = Data(base64Encoded: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=")!
            try expectEqual(DesignPictureRules.pngSize(lost)?.width, 1, "a real 1 x 1 PNG")
            try expect(DesignPictureRules.pngSize(Data([0xFF, 0xD8, 0xFF, 0xE0] + Array(repeating: 0, count: 30))) == nil, "a JPEG is not a PNG")
            try expect(DesignPictureRules.pngSize(pngHeader(width: 1600, height: 1000).prefix(20)) == nil, "a cut header")
            try expect(DesignPictureRules.pngSize(Data()) == nil, "nothing")
        }

        await check("a spoiled 3D picture is taken again once on a scene made afresh, then left out") {
            let good = pngHeader(width: 1600, height: 1000)
            let tiny = pngHeader(width: 1, height: 1)
            /// Runs the rule with pictures and lost-context answers given in turn.
            func run(_ pictures: [Data], lost: [Bool] = []) async throws -> (picture: Data?, takes: Int, rebuilds: Int, said: [String]) {
                var takes = 0, asks = 0, rebuilds = 0
                var said: [String] = []
                let picture = try await DesignPictureRules.usablePicture(
                    take: {
                        takes += 1
                        return pictures[takes - 1]
                    },
                    contextLost: {
                        asks += 1
                        return asks <= lost.count ? lost[asks - 1] : false
                    },
                    rebuild: { rebuilds += 1 },
                    spoiled: { said.append($0) })
                return (picture, takes, rebuilds, said)
            }
            let fine = try await run([good])
            try expect(fine.picture == good && fine.takes == 1 && fine.rebuilds == 0 && fine.said.isEmpty, "a good picture is sent as it is")

            let once = try await run([tiny, good])
            try expect(once.picture == good, "the second picture, from the new scene")
            try expectEqual([once.takes, once.rebuilds], [2, 1], "taken twice, the scene made again once")
            try expectEqual(once.said, ["1 x 1 px; making the scene again"], "logged")

            let lostOnce = try await run([good, good], lost: [true, false])
            try expect(lostOnce.picture != nil && lostOnce.rebuilds == 1, "a lost context spoils a picture of the right size too")
            try expectEqual(lostOnce.said, ["the page lost its WebGL context; making the scene again"], "logged")

            let twice = try await run([tiny, tiny])
            try expect(twice.picture == nil, "spoiled twice: left out")
            try expectEqual([twice.takes, twice.rebuilds], [2, 1], "never more than one new scene")
            try expectEqual(twice.said.last, "1 x 1 px again; left out", "logged")

            let lostTwice = try await run([good, good], lost: [true, true])
            try expect(lostTwice.picture == nil, "the context lost again: left out")

            let notPNG = try await run([Data("<html>".utf8), Data([1, 2, 3])])
            try expect(notPNG.picture == nil, "not a PNG, twice: left out")

            // a page that fails is not a spoiled picture: the error goes up (the room is skipped, as before)
            struct Gone: Error {}
            var rebuilt = false
            do {
                _ = try await DesignPictureRules.usablePicture(take: { throw Gone() }, contextLost: { false }, rebuild: { rebuilt = true })
                throw Failure("a failing capture was not passed up")
            } catch is Gone {}
            try expect(!rebuilt, "no new scene for a failing page")
            do {
                _ = try await DesignPictureRules.usablePicture(take: { tiny }, contextLost: { false }, rebuild: { throw Gone() })
                throw Failure("a failing rebuild was not passed up")
            } catch is Gone {}
        }
    }
}

/// The first 24 bytes of a PNG (signature and IHDR size), all the rule reads.
private func pngHeader(width: Int, height: Int) -> Data {
    func be(_ n: Int) -> [UInt8] { [24, 16, 8, 0].map { UInt8((n >> $0) & 0xFF) } }
    return Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 13] + Array("IHDR".utf8) + be(width) + be(height) + [8, 6, 0, 0, 0])
}
