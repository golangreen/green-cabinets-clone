import Foundation

// Price my plans: the pictures that go up with a design, named and grouped exactly as the website's
// src/components/plans/submit.ts makes them. The 3D panel (Plans/UI/PlanPanel.swift) draws them;
// sending (PlanSender) only needs this protocol, so it can be checked with fake pictures.

/// One file sent with a design.
struct NamedFile: Equatable, Sendable {
    /// Exactly the website's names:
    /// - render3d: `<areaId>-angle.png`, `<areaId>-front.png`
    /// - drawing: `<areaId>-plan.png`, `<areaId>-wall-N.png`
    /// - marked: `page-N-<file name>.jpg`
    /// - plan: the plan originals
    var name: String
    /// "plan", "marked", "render3d" or "drawing".
    var kind: String
    /// The content type, such as "image/png".
    var type: String
    var data: Data
}

/// Makes the pictures of a design: the 3D views of each room, its drawings, and the customer's plan pages
/// with each room marked. A picture that cannot be made is left out (the design still goes), as on the website.
protocol DesignPictures {
    func roomPictures(_ spec: ProjectSpec) async throws -> [NamedFile]
    func drawingPictures(_ spec: ProjectSpec) async throws -> [NamedFile]
    func markedPages(_ areas: [Area], store: PlanFileStore) async throws -> [NamedFile]
}

/// One room marked on a plan page (markup.ts `Mark`).
struct PlanMark: Codable, Equatable, Sendable {
    enum Style: String, Codable, Sendable {
        /// A translucent fill and a solid outline (the default).
        case fill
        /// A light fill and a dashed outline (a room or zone).
        case dash
    }
    /// The tag in the round label: "K1", "V2" ...
    var tag: String
    var kind: AreaKind
    /// [ymin, xmin, ymax, xmax], 0 to 1000.
    var box: [Double]
    var style: Style?
}

/// The website's rules for these pictures (submit.ts), kept apart so they can be checked without a screen.
enum DesignPictureRules {
    /// submit.ts roomPictures: each room's 3D view from the angle and from the front, 16:10, PNG.
    static let roomPictureSize = (width: 1600, height: 1000)
    static let roomViews = ["angle", "front"]
    /// submit.ts markedPages: pages are drawn 2400 px on the long side and saved as JPEG at 0.86.
    static let markedPageSide = 2400
    static let markedPageQuality = 0.86

    /// `<areaId>-angle.png` (api.ts render3dName).
    static func roomPictureName(areaId: String, view: String) -> String {
        "\(areaId)-\(view).png"
    }

    /// A 3D picture smaller than this on either side is spoiled (a lost WebGL context gives 1 x 1).
    static let minPictureSide = 16

    /// Whether a 3D picture of this size may be sent.
    static func isUsable(width: Int, height: Int) -> Bool {
        width >= minPictureSide && height >= minPictureSide
    }

    /// The width and height in a PNG's header, nil when the data is not a PNG.
    static func pngSize(_ data: Data) -> (width: Int, height: Int)? {
        let b = [UInt8](data.prefix(24))
        guard b.count == 24,
              b[0..<8].elementsEqual([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]),
              b[12..<16].elementsEqual(Array("IHDR".utf8))
        else { return nil }
        func number(at i: Int) -> Int { b[i..<i + 4].reduce(0) { $0 << 8 | Int($1) } }
        return (number(at: 16), number(at: 20))
    }

    /// One 3D picture to send. It is spoiled when it is not a PNG of at least 16 px a side, or when the page's
    /// scene has lost its WebGL context; then the scene is made again once (`rebuild`) and the picture taken
    /// again. Nil when that one is spoiled too: the picture is left out, never sent spoiled.
    /// `spoiled` hears why, for the log.
    static func usablePicture(
        take: () async throws -> Data,
        contextLost: () async throws -> Bool,
        rebuild: () async throws -> Void,
        spoiled: (String) -> Void = { _ in }
    ) async throws -> Data? {
        let first = try await take()
        guard let why = try await problem(first, contextLost) else { return first }
        spoiled("\(why); making the scene again")
        try await rebuild()
        let second = try await take()
        guard let still = try await problem(second, contextLost) else { return second }
        spoiled("\(still) again; left out")
        return nil
    }

    /// Why a picture may not be sent, nil when it may.
    private static func problem(_ png: Data, _ contextLost: () async throws -> Bool) async throws -> String? {
        if try await contextLost() { return "the page lost its WebGL context" }
        guard let size = pngSize(png) else { return "not a PNG" }
        return isUsable(width: size.width, height: size.height) ? nil : "\(size.width) x \(size.height) px"
    }

    /// The rooms marked on each page, page by page in the order the rooms first mark them (submit.ts markedPages).
    /// `tags` are the engine's `tags` (K1, V1 ...).
    static func marksByPage(_ areas: [Area], tags: [String: String]) -> [(page: Int, marks: [PlanMark])] {
        var order: [Int] = []
        var byPage: [Int: [PlanMark]] = [:]
        for area in areas {
            for source in area.sources ?? [] {
                if byPage[source.page] == nil {
                    order.append(source.page)
                    byPage[source.page] = []
                }
                byPage[source.page]?.append(PlanMark(tag: tags[area.id] ?? "", kind: area.kind, box: source.box))
            }
        }
        return order.map { (page: $0, marks: byPage[$0] ?? []) }
    }

    /// `page-<page number in its file>-<file name without its extension, as a slug>.jpg`.
    static func markedPageName(pageNo: Int, fileName: String) -> String {
        let stem = fileName.replacingOccurrences(of: "\\.[A-Za-z0-9]+$", with: "", options: .regularExpression)
        return "page-\(pageNo)-\(slug(stem)).jpg"
    }

    /// submit.ts `slug`: letters, digits, _ and - only, runs of anything else become one -, no - at either end,
    /// at most 60 characters, "file" when nothing is left.
    static func slug(_ s: String) -> String {
        var out = s.replacingOccurrences(of: "[^A-Za-z0-9_-]+", with: "-", options: .regularExpression)
        out = out.replacingOccurrences(of: "-{2,}", with: "-", options: .regularExpression)
        out = out.replacingOccurrences(of: "^-|-$", with: "", options: .regularExpression)
        let cut = String(out.prefix(60))
        return cut.isEmpty ? "file" : cut
    }
}
