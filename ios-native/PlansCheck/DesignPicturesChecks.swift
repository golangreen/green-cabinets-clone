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
    }
}
