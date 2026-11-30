import CoreGraphics
import Foundation
import ImageIO
import PDFKit
import UniformTypeIdentifiers

// Price my plans: the customer's plan files. A PDF, a photo, a pile of scanned pages: each is one file
// kept in the draft folder, with its pages listed, drawn as small JPEGs for the reader, and (for a vector PDF)
// its words read out. Mirrors the website's src/lib/plans/pdf.ts: same limits, same page sizes, same words.
//
// Memory: pages are drawn one at a time, each inside its own autorelease pool, straight into a bitmap that is
// no bigger than the picture asked for. Photos are decoded at the small size (ImageIO scales while decoding),
// never at their full size. A 120-page PDF is read page by page without growing.

/// One file the customer added.
struct PlanFile: Codable, Identifiable, Equatable, Sendable {
    var id: String
    /// What the customer sees and what is uploaded as its name (a converted HEIC photo ends in .jpg).
    var name: String
    /// "application/pdf", "image/jpeg" or "image/png".
    var type: String
    /// Bytes of the stored original.
    var size: Int
    var pageCount: Int
}

/// One page of one file, and where it sits in the whole set.
struct PlanPageRef: Codable, Hashable, Sendable {
    var fileID: String
    /// 0-based within its file.
    var page: Int
    /// 0-based across every file, in the order the files were added.
    var index: Int
    var fileName: String
}

/// The plan files of one draft, kept in `directory` so they are still there after a relaunch:
/// the originals (`<id>.pdf`, `<id>.jpg`, `<id>.png`), `plan-files.json` (the list) and `thumbs/`.
/// The draft's owner (PlanFlow) may keep other things in the same folder: only these names are touched.
///
/// Safe to call from any thread: the list is guarded by a lock, and every page is drawn from its own
/// freshly opened file.
final class PlanFileStore: @unchecked Sendable {
    /// The website's limits (src/components/plans/reading.ts): at most 12 files, each up to 150 MB.
    static let maxFiles = 12
    static let maxFileBytes = 150 * 1024 * 1024
    /// The website's cap on the whole set (MAX_PAGES in src/lib/plans/pdf.ts): 200 pages across every file.
    static let maxPages = 200
    /// Never draw more pixels than a phone can safely hold (the website's canvas cap).
    static let maxPixels = 16_000_000
    static let thumbLongSide = 320

    /// The website's words for a file we cannot use or that is too big.
    static let fileWords = "We added the files we can read. PDF, JPG and PNG files up to 150 MB work best."
    static let tooManyWords = "You can add up to 12 files."
    static let tooManyPagesWords = "That is more than 200 pages. Please send the pages with kitchens, baths, closets and millwork."
    static let saveWords = "We could not save this file. Please try again."

    private static let pdfType = "application/pdf"
    private static let indexName = "plan-files.json"
    private static let thumbsName = "thumbs"
    private static let stagingPrefix = ".incoming-"

    let directory: URL
    private let lock = NSLock()
    private var list: [PlanFile] = []

    private struct Index: Codable {
        var files: [PlanFile]
    }

    /// Opens the draft folder (made if it is not there) and picks up the files it already holds.
    init(directory: URL) {
        self.directory = directory
        let fm = FileManager.default
        try? fm.createDirectory(at: directory, withIntermediateDirectories: true)
        // A copy that was cut short (the app was closed in the middle) leaves a half file behind: clear it.
        for name in (try? fm.contentsOfDirectory(atPath: directory.path)) ?? [] where name.hasPrefix(Self.stagingPrefix) {
            try? fm.removeItem(at: directory.appendingPathComponent(name))
        }
        if let data = try? Data(contentsOf: directory.appendingPathComponent(Self.indexName)),
           let index = try? JSONDecoder().decode(Index.self, from: data) {
            // A file whose original is gone (cleared by the system) is dropped, not shown.
            list = index.files.filter { fm.fileExists(atPath: Self.storedURL($0, in: directory).path) }
        }
    }

    // MARK: - The files

    var files: [PlanFile] {
        lock.withLock { list }
    }

    /// Every page of every file, in order. Reads nothing from the files: it only counts.
    func pages() -> [PlanPageRef] {
        var refs: [PlanPageRef] = []
        for file in files {
            for page in 0..<file.pageCount {
                refs.append(PlanPageRef(fileID: file.id, page: page, index: refs.count, fileName: file.name))
            }
        }
        return refs
    }

    /// The stored original, to upload. For a scan of several pages this is one PDF; for a HEIC photo, the JPEG made from it.
    func original(id: String) -> URL {
        if let file = lock.withLock({ list.first { $0.id == id } }) { return Self.storedURL(file, in: directory) }
        return directory.appendingPathComponent(id)
    }

    /// Deletes a file, its pages' thumbnails and its place in the list.
    func remove(id: String) {
        let removed: PlanFile? = lock.withLock {
            guard let at = list.firstIndex(where: { $0.id == id }) else { return nil }
            let file = list.remove(at: at)
            try? persistLocked()
            return file
        }
        guard let removed else { return }
        let fm = FileManager.default
        try? fm.removeItem(at: Self.storedURL(removed, in: directory))
        let thumbs = directory.appendingPathComponent(Self.thumbsName)
        for name in (try? fm.contentsOfDirectory(atPath: thumbs.path)) ?? [] where name.hasPrefix("\(id)-") {
            try? fm.removeItem(at: thumbs.appendingPathComponent(name))
        }
    }

    // MARK: - Adding

    /// Copies a file the customer picked into the draft folder. The picker's URL is security scoped: it is opened
    /// for the copy and closed again. PDF, JPEG and PNG are kept as they are; HEIC and HEIF become JPEG.
    @discardableResult
    func add(url: URL) throws(PlanError) -> PlanFile {
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }

        let name = Self.cleanName(url.lastPathComponent)
        try requireRoom()
        // Ask for the size before copying, so a movie picked by mistake is not copied first.
        if let size = Self.fileSize(url), size > Self.maxFileBytes { throw Self.tooBig }

        let id = Self.newID()
        let staging = directory.appendingPathComponent("\(Self.stagingPrefix)\(id)")
        defer { try? FileManager.default.removeItem(at: staging) }
        try Self.copy(url, to: staging, name: name)

        let size = Self.fileSize(staging) ?? 0
        if size > Self.maxFileBytes { throw Self.tooBig }
        if size == 0 { throw PlanError(code: "invalid", words: "\"\(name)\" is empty.") }
        guard let kind = Self.sniff(staging) else { throw Self.invalid }

        let file: PlanFile
        switch kind {
        case .pdf:
            guard let doc = PDFDocument(url: staging), doc.pageCount > 0 else {
                throw PlanError(code: "invalid", words: "We could not open \"\(name)\". Please check the file, or send it as a different PDF or as photos.")
            }
            if doc.isLocked {
                throw PlanError(code: "invalid", words: "\"\(name)\" is locked with a password. Please send a copy without a password.")
            }
            let count = doc.pageCount
            try requirePages(count)
            file = PlanFile(id: id, name: Self.named(name, as: .pdf), type: Self.pdfType, size: size, pageCount: count)
            try Self.move(staging, to: Self.storedURL(file, in: directory))
        case .jpeg, .png:
            guard Self.storedSize(of: staging) != nil else { throw Self.cannotOpenImage(name) }
            try requirePages(1)
            file = PlanFile(id: id, name: Self.named(name, as: kind), type: kind == .png ? "image/png" : "image/jpeg", size: size, pageCount: 1)
            try Self.move(staging, to: Self.storedURL(file, in: directory))
        case .heic:
            guard Self.storedSize(of: staging) != nil else { throw Self.cannotOpenImage(name) }
            try requirePages(1)
            let converted = Self.storedURL(PlanFile(id: id, name: "", type: "image/jpeg", size: 0, pageCount: 1), in: directory)
            guard let bytes = Self.convertToJPEG(staging, to: converted) else {
                try? FileManager.default.removeItem(at: converted)
                throw Self.cannotOpenImage(name)
            }
            file = PlanFile(id: id, name: Self.named(name, as: .heic), type: "image/jpeg", size: bytes, pageCount: 1)
        }
        try register(file)
        return file
    }

    /// Adds pages from the document camera or the photo camera, as JPEG bytes. One page stays one JPEG photo;
    /// several become a single PDF (the pictures are kept as JPEG inside it), so a scan is one file in the set.
    @discardableResult
    func add(jpegPages pages: [Data], name: String) throws(PlanError) -> PlanFile {
        guard !pages.isEmpty else { throw PlanError(code: "empty") }
        try requireRoom()
        try requirePages(pages.count)
        let cleaned = Self.cleanName(name)
        var total = 0
        for data in pages {
            total += data.count
            guard Self.isJPEG(data), Self.storedSize(of: data) != nil else { throw Self.invalid }
        }
        if total > Self.maxFileBytes { throw Self.tooBig }

        let id = Self.newID()
        let file: PlanFile
        if pages.count == 1 {
            file = PlanFile(id: id, name: Self.named(cleaned, as: .jpeg), type: "image/jpeg", size: pages[0].count, pageCount: 1)
            do {
                try pages[0].write(to: Self.storedURL(file, in: directory), options: .atomic)
            } catch {
                throw PlanError(code: "failed", words: Self.saveWords)
            }
        } else {
            let probe = PlanFile(id: id, name: Self.named(cleaned, as: .pdf), type: Self.pdfType, size: 0, pageCount: pages.count)
            let url = Self.storedURL(probe, in: directory)
            try Self.writePDF(pages, to: url)
            var made = probe
            made.size = Self.fileSize(url) ?? 0
            file = made
        }
        try register(file)
        return file
    }

    // MARK: - Reading pages

    /// A page as a JPEG whose longer side is `longSide` pixels (PDF pages are scaled up or down to it; photos are
    /// only ever made smaller), never more than 16 million pixels. Drawn on white. One page is held at a time.
    func jpeg(_ p: PlanPageRef, longSide: Int, quality: Double = 0.85) throws -> (data: Data, width: Int, height: Int) {
        guard let file = file(for: p) else {
            throw PlanError(code: "invalid", words: "That page is not in your files any more.")
        }
        let url = Self.storedURL(file, in: directory)
        let side = max(1, longSide)
        let q = min(1, max(0.01, quality))
        return try autoreleasepool {
            if file.type == Self.pdfType { return try Self.renderPDFPage(url, page: p.page, longSide: side, quality: q, name: file.name) }
            return try Self.renderImage(url, longSide: side, quality: q, name: file.name)
        }
    }

    /// The words on a PDF page (sheet titles, dimension strings), spaces tidied, at most `max` characters.
    /// Nil for a photo, a scan, or a page without words.
    func text(_ p: PlanPageRef, max: Int) -> String? {
        guard max > 0, let file = file(for: p), file.type == Self.pdfType else { return nil }
        let url = Self.storedURL(file, in: directory)
        return autoreleasepool {
            guard let doc = PDFDocument(url: url), let raw = doc.page(at: p.page)?.string else { return nil }
            let tidy = raw.split(whereSeparator: { $0.isWhitespace }).joined(separator: " ")
            return tidy.isEmpty ? nil : String(tidy.prefix(max))
        }
    }

    /// A small JPEG of the page for lists. Kept in `thumbs/` after the first time. Empty when it cannot be drawn.
    func thumb(_ p: PlanPageRef) -> Data {
        guard let file = file(for: p) else { return Data() }
        let folder = directory.appendingPathComponent(Self.thumbsName)
        let cached = folder.appendingPathComponent("\(file.id)-\(p.page).jpg")
        if let data = try? Data(contentsOf: cached), !data.isEmpty { return data }
        guard let made = try? jpeg(p, longSide: Self.thumbLongSide, quality: 0.7) else { return Data() }
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try? made.data.write(to: cached, options: .atomic)
        return made.data
    }

    // MARK: - Keeping the list

    private func file(for p: PlanPageRef) -> PlanFile? {
        lock.withLock {
            guard let file = list.first(where: { $0.id == p.fileID }), p.page >= 0, p.page < file.pageCount else { return nil }
            return file
        }
    }

    private func requireRoom() throws(PlanError) {
        if lock.withLock({ list.count }) >= Self.maxFiles { throw Self.tooMany }
    }

    /// Would `extra` more pages take the whole set over 200? Asked early, once a file's page count is known, so
    /// nothing is stored for a file that cannot be kept. `register` asks again under the lock.
    private func requirePages(_ extra: Int) throws(PlanError) {
        if lock.withLock({ list.reduce(0) { $0 + $1.pageCount } }) + extra > Self.maxPages { throw Self.tooManyPages }
    }

    /// Puts a stored file on the list and saves the list. On any trouble the stored original is deleted again.
    private func register(_ file: PlanFile) throws(PlanError) {
        let failure: PlanError? = lock.withLock {
            guard list.count < Self.maxFiles else { return Self.tooMany }
            guard list.reduce(0, { $0 + $1.pageCount }) + file.pageCount <= Self.maxPages else { return Self.tooManyPages }
            list.append(file)
            do {
                try persistLocked()
            } catch {
                list.removeAll { $0.id == file.id }
                return PlanError(code: "failed", words: Self.saveWords)
            }
            return nil
        }
        if let failure {
            try? FileManager.default.removeItem(at: Self.storedURL(file, in: directory))
            throw failure
        }
    }

    /// Writes plan-files.json. The caller holds the lock.
    private func persistLocked() throws {
        let data = try JSONEncoder().encode(Index(files: list))
        try data.write(to: directory.appendingPathComponent(Self.indexName), options: .atomic)
    }

    // MARK: - Words

    private static let tooBig = PlanError(code: "too-big", words: fileWords)
    private static let tooMany = PlanError(code: "too-big", words: tooManyWords)
    private static let tooManyPages = PlanError(code: "too-many-pages", words: tooManyPagesWords)
    private static let invalid = PlanError(code: "invalid", words: fileWords)

    private static func cannotOpenImage(_ name: String) -> PlanError {
        PlanError(code: "invalid", words: "We could not open \"\(name)\". Please send it as a JPG or a PDF.")
    }

    // MARK: - Names and places

    private enum Kind {
        case pdf, jpeg, png, heic

        var extensions: [String] {
            switch self {
            case .pdf: return ["pdf"]
            case .jpeg: return ["jpg", "jpeg"]
            case .png: return ["png"]
            case .heic: return ["heic", "heif"]
            }
        }

        /// The extension the stored file and a converted name get.
        var stored: String {
            switch self {
            case .pdf: return "pdf"
            case .jpeg, .heic: return "jpg"
            case .png: return "png"
            }
        }
    }

    private static func newID() -> String {
        UUID().uuidString.lowercased()
    }

    private static func cleanName(_ name: String) -> String {
        let tidy = name.replacingOccurrences(of: "/", with: "-").trimmingCharacters(in: .whitespacesAndNewlines)
        return tidy.isEmpty ? "Plans" : tidy
    }

    /// The name with the right ending for what the file really is: a good one is kept, a wrong picture or PDF
    /// ending is replaced, anything else gets the ending added.
    private static func named(_ name: String, as kind: Kind) -> String {
        let url = URL(fileURLWithPath: name)
        let ending = url.pathExtension.lowercased()
        if kind != .heic, kind.extensions.contains(ending) { return name }
        let known = Set(["pdf", "jpg", "jpeg", "png", "heic", "heif", "gif", "tif", "tiff", "webp"])
        let stem = known.contains(ending) ? url.deletingPathExtension().lastPathComponent : name
        return "\(stem).\(kind.stored)"
    }

    private static func storedURL(_ file: PlanFile, in directory: URL) -> URL {
        let ending: String
        switch file.type {
        case pdfType: ending = "pdf"
        case "image/png": ending = "png"
        default: ending = "jpg"
        }
        return directory.appendingPathComponent("\(file.id).\(ending)")
    }

    private static func fileSize(_ url: URL) -> Int? {
        (try? url.resourceValues(forKeys: [.fileSizeKey]))?.fileSize
    }

    // MARK: - Copying in

    /// Copies the picked file next to the draft, through a file coordinator so a file that lives in iCloud
    /// Drive is brought down first.
    private static func copy(_ source: URL, to destination: URL, name: String) throws(PlanError) {
        var coordinationError: NSError?
        var copyError: Error?
        NSFileCoordinator(filePresenter: nil).coordinate(readingItemAt: source, options: [], error: &coordinationError) { readable in
            do {
                try FileManager.default.copyItem(at: readable, to: destination)
            } catch {
                copyError = error
            }
        }
        guard coordinationError == nil, copyError == nil else {
            try? FileManager.default.removeItem(at: destination)
            if !FileManager.default.fileExists(atPath: source.path) {
                throw PlanError(code: "invalid", words: "We could not open \"\(name)\". Please check the file and add it again.")
            }
            throw PlanError(code: "failed", words: saveWords)
        }
    }

    private static func move(_ from: URL, to: URL) throws(PlanError) {
        do {
            try FileManager.default.moveItem(at: from, to: to)
        } catch {
            throw PlanError(code: "failed", words: saveWords)
        }
    }

    // MARK: - What a file is

    /// Tells the kind of file from its first bytes, not from its name (a photo can arrive with any ending).
    private static func sniff(_ url: URL) -> Kind? {
        guard let handle = try? FileHandle(forReadingFrom: url) else { return nil }
        defer { try? handle.close() }
        guard let head = try? handle.read(upToCount: 2048), head.count >= 4 else { return nil }
        if let at = head.range(of: Data("%PDF-".utf8)), at.lowerBound < 1024 { return .pdf }
        if isJPEG(head) { return .jpeg }
        if head.starts(with: [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]) { return .png }
        if head.count >= 12, Array(head[4..<8]) == Array("ftyp".utf8) {
            let brand = String(decoding: head[8..<12], as: UTF8.self)
            if ["heic", "heix", "hevc", "hevx", "heim", "heis", "hevm", "hevs", "mif1", "msf1"].contains(brand) { return .heic }
        }
        return nil
    }

    private static func isJPEG(_ data: Data) -> Bool {
        data.starts(with: [0xFF, 0xD8, 0xFF])
    }

    // MARK: - Pictures

    private static let rgb = CGColorSpace(name: CGColorSpace.sRGB) ?? CGColorSpaceCreateDeviceRGB()

    /// Pixel size as stored, and the EXIF turn (1 to 8, 1 when there is none).
    private static func properties(of source: CGImageSource) -> (width: Int, height: Int, orientation: Int)? {
        guard CGImageSourceGetCount(source) > 0,
              let props = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
              let w = props[kCGImagePropertyPixelWidth] as? Int, let h = props[kCGImagePropertyPixelHeight] as? Int,
              w > 0, h > 0 else { return nil }
        return (w, h, props[kCGImagePropertyOrientation] as? Int ?? 1)
    }

    private static func storedSize(of url: URL) -> (width: Int, height: Int)? {
        guard let source = CGImageSourceCreateWithURL(url as CFURL, [kCGImageSourceShouldCache: false] as CFDictionary),
              let p = properties(of: source) else { return nil }
        return (p.width, p.height)
    }

    private static func storedSize(of data: Data) -> (width: Int, height: Int)? {
        guard let source = CGImageSourceCreateWithData(data as CFData, [kCGImageSourceShouldCache: false] as CFDictionary),
              let p = properties(of: source) else { return nil }
        return (p.width, p.height)
    }

    /// The size to draw a `w` x `h` page at, its longer side `longSide`, within the pixel cap.
    static func fit(width w: Double, height h: Double, longSide: Int, allowUpscale: Bool) -> (width: Int, height: Int) {
        var scale = Double(longSide) / max(w, h)
        if !allowUpscale { scale = min(1, scale) }
        var width = max(1, Int((w * scale).rounded()))
        var height = max(1, Int((h * scale).rounded()))
        if width * height > maxPixels {
            let capped = (Double(maxPixels) / (w * h)).squareRoot()
            width = max(1, Int((w * capped).rounded(.down)))
            height = max(1, Int((h * capped).rounded(.down)))
        }
        return (width, height)
    }

    private static func hasAlpha(_ image: CGImage) -> Bool {
        switch image.alphaInfo {
        case .none, .noneSkipFirst, .noneSkipLast: return false
        default: return true
        }
    }

    /// The picture on white, with no see-through parts (a JPEG has none; the website draws on white too).
    private static func onWhite(_ image: CGImage) -> CGImage? {
        guard let ctx = CGContext(data: nil, width: image.width, height: image.height, bitsPerComponent: 8, bytesPerRow: 0, space: rgb,
                                  bitmapInfo: CGImageAlphaInfo.noneSkipFirst.rawValue) else { return nil }
        let rect = CGRect(x: 0, y: 0, width: image.width, height: image.height)
        ctx.setFillColor(red: 1, green: 1, blue: 1, alpha: 1)
        ctx.fill(rect)
        ctx.draw(image, in: rect)
        return ctx.makeImage()
    }

    private static func encodeJPEG(_ image: CGImage, quality: Double) -> Data? {
        guard let flat = hasAlpha(image) ? onWhite(image) : image else { return nil }
        let out = NSMutableData()
        guard let destination = CGImageDestinationCreateWithData(out, UTType.jpeg.identifier as CFString, 1, nil) else { return nil }
        CGImageDestinationAddImage(destination, flat, [kCGImageDestinationLossyCompressionQuality: quality] as CFDictionary)
        guard CGImageDestinationFinalize(destination) else { return nil }
        return out as Data
    }

    /// Decodes a picture already turned upright, no bigger than `maxSide` on its long side. ImageIO scales while
    /// it decodes, so the full-size picture is never held.
    private static func decode(_ source: CGImageSource, maxSide: Int) -> CGImage? {
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceShouldCacheImmediately: true,
            kCGImageSourceThumbnailMaxPixelSize: maxSide,
        ]
        return CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
    }

    /// Draws a photo (JPEG or PNG) at its target size.
    private static func renderImage(_ url: URL, longSide: Int, quality: Double, name: String) throws -> (data: Data, width: Int, height: Int) {
        guard let source = CGImageSourceCreateWithURL(url as CFURL, [kCGImageSourceShouldCache: false] as CFDictionary),
              let p = properties(of: source) else { throw cannotOpenImage(name) }
        let turned = p.orientation >= 5 && p.orientation <= 8
        let target = fit(width: Double(turned ? p.height : p.width), height: Double(turned ? p.width : p.height), longSide: longSide, allowUpscale: false)
        var side = max(target.width, target.height)
        var image = decode(source, maxSide: side)
        // ImageIO rounds on its own: if that put it over the cap, ask for a hair less.
        if let drawn = image, drawn.width * drawn.height > maxPixels {
            side = Int(Double(side) * (Double(maxPixels) / Double(drawn.width * drawn.height)).squareRoot() * 0.999)
            image = decode(source, maxSide: max(1, side))
        }
        guard let image, let data = encodeJPEG(image, quality: quality) else { throw cannotOpenImage(name) }
        return (data, image.width, image.height)
    }

    /// Draws a PDF page at its target size, straight into a bitmap of exactly that size.
    private static func renderPDFPage(_ url: URL, page: Int, longSide: Int, quality: Double, name: String) throws -> (data: Data, width: Int, height: Int) {
        let broken = PlanError(code: "invalid", words: "We could not draw page \(page + 1) of \"\(name)\".")
        guard let doc = PDFDocument(url: url), let pdfPage = doc.page(at: page), let ref = pdfPage.pageRef else { throw broken }
        let box = ref.getBoxRect(.cropBox)
        let turned = abs(Int(ref.rotationAngle)) % 180 == 90
        let w = Double(turned ? box.height : box.width)
        let h = Double(turned ? box.width : box.height)
        guard w.isFinite, h.isFinite, w > 0, h > 0 else { throw broken }
        let size = fit(width: w, height: h, longSide: longSide, allowUpscale: true)
        guard let ctx = CGContext(data: nil, width: size.width, height: size.height, bitsPerComponent: 8, bytesPerRow: 0, space: rgb,
                                  bitmapInfo: CGImageAlphaInfo.noneSkipFirst.rawValue) else { throw broken }
        let rect = CGRect(x: 0, y: 0, width: size.width, height: size.height)
        ctx.setFillColor(red: 1, green: 1, blue: 1, alpha: 1)
        ctx.fill(rect)
        ctx.interpolationQuality = .high
        ctx.saveGState()
        ctx.concatenate(ref.getDrawingTransform(.cropBox, rect: rect, rotate: 0, preserveAspectRatio: false))
        ctx.drawPDFPage(ref)
        ctx.restoreGState()
        guard let image = ctx.makeImage(), let data = encodeJPEG(image, quality: quality) else { throw broken }
        return (data, size.width, size.height)
    }

    /// HEIC or HEIF to a JPEG file, turned upright and no bigger than the pixel cap. Returns its size in bytes.
    private static func convertToJPEG(_ source: URL, to destination: URL) -> Int? {
        let bytes: Data? = autoreleasepool {
            guard let src = CGImageSourceCreateWithURL(source as CFURL, [kCGImageSourceShouldCache: false] as CFDictionary),
                  let p = properties(of: src) else { return nil }
            let turned = p.orientation >= 5 && p.orientation <= 8
            let size = fit(width: Double(turned ? p.height : p.width), height: Double(turned ? p.width : p.height),
                           longSide: max(p.width, p.height), allowUpscale: false)
            guard let image = decode(src, maxSide: max(size.width, size.height)) else { return nil }
            return encodeJPEG(image, quality: 0.9)
        }
        guard let bytes, (try? bytes.write(to: destination, options: .atomic)) != nil else { return nil }
        return bytes.count
    }

    /// Scanned JPEG pages into one PDF. Each picture goes in as the JPEG it is (no second compression), on a page of
    /// the same shape. A page tagged with a turn is first made upright.
    private static func writePDF(_ pages: [Data], to url: URL) throws(PlanError) {
        let failed = PlanError(code: "failed", words: saveWords)
        guard let ctx = CGContext(url as CFURL, mediaBox: nil, nil) else { throw failed }
        var ok = true
        for data in pages where ok {
            ok = autoreleasepool {
                guard let upright = uprightJPEG(data), let size = storedSize(of: upright),
                      let provider = CGDataProvider(data: upright as CFData),
                      let image = CGImage(jpegDataProviderSource: provider, decode: nil, shouldInterpolate: true, intent: .defaultIntent) else { return false }
                // 150 dots to the inch: a 12 megapixel scan is a 21 by 16 inch sheet, the shape and the detail are what matter.
                let scale = 72.0 / 150.0
                var box = CGRect(x: 0, y: 0, width: Double(size.width) * scale, height: Double(size.height) * scale)
                let boxData = withUnsafeBytes(of: &box) { Data($0) }
                ctx.beginPDFPage([kCGPDFContextMediaBox as String: boxData] as CFDictionary)
                ctx.draw(image, in: box)
                ctx.endPDFPage()
                return true
            }
        }
        ctx.closePDF()
        if !ok {
            try? FileManager.default.removeItem(at: url)
            throw invalid
        }
    }

    /// The same JPEG when it is already upright, otherwise a copy turned upright.
    private static func uprightJPEG(_ data: Data) -> Data? {
        guard let source = CGImageSourceCreateWithData(data as CFData, [kCGImageSourceShouldCache: false] as CFDictionary),
              let p = properties(of: source) else { return nil }
        if p.orientation == 1 { return data }
        let turned = p.orientation >= 5 && p.orientation <= 8
        let size = fit(width: Double(turned ? p.height : p.width), height: Double(turned ? p.width : p.height),
                       longSide: max(p.width, p.height), allowUpscale: false)
        guard let image = decode(source, maxSide: max(size.width, size.height)) else { return nil }
        return encodeJPEG(image, quality: 0.9)
    }
}
