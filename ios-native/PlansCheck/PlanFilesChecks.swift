// Price my plans: checks for the plan file store (PlanFiles.swift): PDFs, photos, scans, limits and memory.
// Called from main.swift. Fixtures are made here with CoreGraphics, nothing is read from disk but temp files.
import CoreGraphics
import CoreText
import Foundation
import ImageIO
import PDFKit
import UniformTypeIdentifiers

// ---------------------------------------------------------------- making fixtures

/// A small, repeatable random source.
struct SplitMix: RandomNumberGenerator {
    var state: UInt64
    init(seed: UInt64) { state = seed &* 0x9E37_79B9_7F4A_7C15 }
    mutating func next() -> UInt64 {
        state &+= 0x9E37_79B9_7F4A_7C15
        var z = state
        z = (z ^ (z >> 30)) &* 0xBF58_476D_1CE4_E5B9
        z = (z ^ (z >> 27)) &* 0x94D0_49BB_1331_11EB
        return z ^ (z >> 31)
    }
}

let srgb = CGColorSpace(name: CGColorSpace.sRGB)!

/// An opaque RGB bitmap drawn by `draw` (CoreGraphics origin: bottom left).
func makeBitmap(_ width: Int, _ height: Int, alpha: Bool = false, _ draw: (CGContext) -> Void) -> CGImage {
    let info = alpha ? CGImageAlphaInfo.premultipliedLast.rawValue : CGImageAlphaInfo.noneSkipFirst.rawValue
    let ctx = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0, space: srgb, bitmapInfo: info)!
    draw(ctx)
    return ctx.makeImage()!
}

/// Many random coloured rectangles: unique per seed, and big enough that a JPEG of it is not tiny.
func blocksImage(_ width: Int, _ height: Int, seed: UInt64, count: Int = 400) -> CGImage {
    makeBitmap(width, height) { ctx in
        var rng = SplitMix(seed: seed)
        ctx.setFillColor(red: 0.9, green: 0.9, blue: 0.85, alpha: 1)
        ctx.fill(CGRect(x: 0, y: 0, width: width, height: height))
        for _ in 0..<count {
            let w = Int.random(in: 8...max(9, width / 8), using: &rng)
            let h = Int.random(in: 8...max(9, height / 8), using: &rng)
            let x = Int.random(in: 0..<width, using: &rng)
            let y = Int.random(in: 0..<height, using: &rng)
            ctx.setFillColor(red: .random(in: 0...1, using: &rng), green: .random(in: 0...1, using: &rng), blue: .random(in: 0...1, using: &rng), alpha: 1)
            ctx.fill(CGRect(x: x, y: y, width: w, height: h))
        }
    }
}

/// JPEG or PNG bytes, optionally tagged with an EXIF orientation (1 to 8).
func encodeImage(_ image: CGImage, as type: UTType, quality: Double = 0.85, orientation: Int? = nil) -> Data {
    let out = NSMutableData()
    let dest = CGImageDestinationCreateWithData(out, type.identifier as CFString, 1, nil)!
    var props: [CFString: Any] = [kCGImageDestinationLossyCompressionQuality: quality]
    if let orientation { props[kCGImagePropertyOrientation] = orientation }
    CGImageDestinationAddImage(dest, image, props as CFDictionary)
    precondition(CGImageDestinationFinalize(dest), "could not encode a fixture")
    return out as Data
}

func solidJPEG(_ width: Int, _ height: Int, orientation: Int? = nil) -> Data {
    encodeImage(blocksImage(width, height, seed: UInt64(width * 31 + height), count: 30), as: .jpeg, orientation: orientation)
}

/// Pixel size of encoded image data, as stored (no orientation applied).
func storedSize(of data: Data) -> (width: Int, height: Int)? {
    guard let src = CGImageSourceCreateWithData(data as CFData, nil),
          let props = CGImageSourceCopyPropertiesAtIndex(src, 0, nil) as? [CFString: Any],
          let w = props[kCGImagePropertyPixelWidth] as? Int, let h = props[kCGImagePropertyPixelHeight] as? Int else { return nil }
    return (w, h)
}

/// The colour at (x, y) counted from the top left, as 0...255 values.
func pixel(of data: Data, x: Int, y: Int) throws -> (r: Int, g: Int, b: Int) {
    guard let src = CGImageSourceCreateWithData(data as CFData, nil), let image = CGImageSourceCreateImageAtIndex(src, 0, nil) else { throw Failure("not an image") }
    let w = image.width, h = image.height
    guard x >= 0, y >= 0, x < w, y < h else { throw Failure("pixel \(x),\(y) is outside \(w) x \(h)") }
    let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4, space: srgb, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    ctx.draw(image, in: CGRect(x: 0, y: 0, width: w, height: h))
    let bytes = ctx.data!.assumingMemoryBound(to: UInt8.self)
    let at = (y * w + x) * 4
    return (Int(bytes[at]), Int(bytes[at + 1]), Int(bytes[at + 2]))
}

/// The value inside an optional, or a failure with `message`.
func expect<T>(_ value: T?, _ message: @autoclosure () -> String) throws -> T {
    guard let value else { throw Failure(message()) }
    return value
}

func isRed(_ c: (r: Int, g: Int, b: Int)) -> Bool { c.r > 200 && c.g < 80 && c.b < 80 }
func isWhite(_ c: (r: Int, g: Int, b: Int)) -> Bool { c.r > 235 && c.g > 235 && c.b > 235 }

/// A PDF of `pages` letter pages. `draw` paints page `n` (real text is drawn with CoreText, so it can be read back).
func makePDF(at url: URL, pages: Int, password: String? = nil, _ draw: (CGContext, Int) -> Void) {
    var box = CGRect(x: 0, y: 0, width: 612, height: 792)
    var aux: CFDictionary?
    if let password { aux = [kCGPDFContextUserPassword as String: password, kCGPDFContextOwnerPassword as String: password + "-owner"] as CFDictionary }
    let ctx = CGContext(url as CFURL, mediaBox: &box, aux)!
    for n in 0..<pages {
        ctx.beginPDFPage(nil)
        draw(ctx, n)
        ctx.endPDFPage()
    }
    ctx.closePDF()
}

func drawText(_ ctx: CGContext, _ text: String, at point: CGPoint) {
    let font = CTFontCreateWithName("Helvetica" as CFString, 28, nil)
    let string = NSAttributedString(string: text, attributes: [NSAttributedString.Key(kCTFontAttributeName as String): font])
    let line = CTLineCreateWithAttributedString(string)
    ctx.textPosition = point
    CTLineDraw(line, ctx)
}

/// How much memory this process holds, as Activity Monitor counts it (phys_footprint).
func footprintBytes() -> UInt64 {
    var info = task_vm_info_data_t()
    var count = mach_msg_type_number_t(MemoryLayout<task_vm_info_data_t>.size / MemoryLayout<integer_t>.size)
    let result = withUnsafeMutablePointer(to: &info) { pointer in
        pointer.withMemoryRebound(to: integer_t.self, capacity: Int(count)) {
            task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &count)
        }
    }
    return result == KERN_SUCCESS ? info.phys_footprint : 0
}

func listing(_ directory: URL) -> [String] {
    ((try? FileManager.default.contentsOfDirectory(atPath: directory.path)) ?? []).sorted()
}

extension PlansCheck {
    /// Child process mode: writes the big test PDF and prints how many JPEG bytes it embedded. It runs in its own
    /// process so the memory check starts from a clean footprint, not one swollen by making the pictures.
    static func makeBigPDFAndExit(_ path: String) -> Never {
        let pages = 120, width = 4000, height = 3000
        var box = CGRect(x: 0, y: 0, width: 1920, height: 1440)
        let ctx = CGContext(URL(fileURLWithPath: path) as CFURL, mediaBox: &box, nil)!
        var embedded = 0
        for n in 0..<pages {
            autoreleasepool {
                ctx.beginPDFPage(nil)
                // A different picture on every page (PDF writers share identical ones, which would make a small file).
                let data = encodeImage(blocksImage(width, height, seed: UInt64(n + 1), count: 500), as: .jpeg, quality: 0.8)
                let image = CGImage(jpegDataProviderSource: CGDataProvider(data: data as CFData)!, decode: nil, shouldInterpolate: true, intent: .defaultIntent)!
                ctx.draw(image, in: box)
                ctx.endPDFPage()
                embedded += data.count
            }
        }
        ctx.closePDF()
        print(embedded)
        exit(0)
    }

    static func planFileChecks(temp: URL) async {
        let fm = FileManager.default
        let fileWords = "We added the files we can read. PDF, JPG and PNG files up to 150 MB work best."

        func folder() -> URL {
            let url = temp.appendingPathComponent("plan-files-\(UUID().uuidString)")
            try? fm.createDirectory(at: url, withIntermediateDirectories: true)
            return url
        }
        /// A file the customer "picks", outside the draft folder.
        func pick(_ name: String, _ data: Data) throws -> URL {
            let dir = folder()
            let url = dir.appendingPathComponent(name)
            try data.write(to: url)
            return url
        }
        func newStore() -> (store: PlanFileStore, dir: URL) {
            let dir = folder()
            return (PlanFileStore(directory: dir), dir)
        }

        // ------------------------------------------------------------ a PDF: pages, pictures, words

        await check("plan files: a 3-page PDF lists its pages, renders them and reads their words") {
            let (store, dir) = newStore()
            let pdf = temp.appendingPathComponent("kitchen plans.pdf")
            let words = ["Kitchen 12 ft", "Bath 6 ft", ""]
            makePDF(at: pdf, pages: 3) { ctx, n in
                if !words[n].isEmpty { drawText(ctx, words[n], at: CGPoint(x: 72, y: 700)) }
                ctx.stroke(CGRect(x: 100, y: 100, width: 300, height: 300))
            }
            let file = try store.add(url: pdf)
            try expectEqual(file.pageCount, 3, "pageCount")
            try expectEqual(file.type, "application/pdf", "type")
            try expectEqual(file.name, "kitchen plans.pdf", "name")
            try expectEqual(file.size, try fm.attributesOfItem(atPath: pdf.path)[.size] as? Int ?? -1, "size")
            try expectEqual(store.files, [file], "files")
            try expect(fm.fileExists(atPath: store.original(id: file.id).path), "the original is not in the folder")
            try expect(store.original(id: file.id).path.hasPrefix(dir.path), "the original is outside the draft folder")

            let before = listing(dir)
            let pages = store.pages()
            try expectEqual(listing(dir), before, "pages() must not write or render anything")
            try expectEqual(pages.count, 3, "pages().count")
            try expectEqual(pages.map(\.page), [0, 1, 2], "page numbers")
            try expectEqual(pages.map(\.index), [0, 1, 2], "indexes")
            try expectEqual(pages.map(\.fileName), Array(repeating: "kitchen plans.pdf", count: 3), "file names")
            try expect(pages.allSatisfy { $0.fileID == file.id }, "file ids")

            let small = try store.jpeg(pages[2], longSide: 768)
            try expectEqual(max(small.width, small.height), 768, "long side")
            try expect(small.height > small.width, "a letter page stays upright")
            try expectEqual(small.data.prefix(3), Data([0xFF, 0xD8, 0xFF]), "JPEG magic")
            let stored = try expect(storedSize(of: small.data), "the JPEG cannot be read")
            try expectEqual(stored.width, small.width, "width of the data")
            try expectEqual(stored.height, small.height, "height of the data")

            let capped = try store.jpeg(pages[0], longSide: 8000)
            try expect(capped.width * capped.height <= 16_000_000, "over the 16 MP cap: \(capped.width) x \(capped.height)")
            try expect(capped.width * capped.height > 15_000_000, "the cap should still use the room: \(capped.width) x \(capped.height)")
            let light = try store.jpeg(pages[0], longSide: 768, quality: 0.3)
            let heavy = try store.jpeg(pages[0], longSide: 768, quality: 0.95)
            try expect(light.data.count < heavy.data.count, "quality is not used: \(light.data.count) vs \(heavy.data.count)")

            let kitchen = try expect(store.text(pages[0], max: 6000), "no text on page 0")
            try expect(kitchen.contains("Kitchen"), "page 0 text: \(kitchen)")
            try expect(kitchen.contains("12 ft"), "page 0 text: \(kitchen)")
            let bath = try expect(store.text(pages[1], max: 6000), "no text on page 1")
            try expect(bath.contains("Bath") && !bath.contains("Kitchen"), "page 1 text: \(bath)")
            try expect(store.text(pages[2], max: 6000) == nil, "a page with no words has no text")
            try expectEqual(store.text(pages[0], max: 4), "Kitc", "text is cut to max")
            try expect(store.text(pages[0], max: 0) == nil, "max 0 is no text")
            try expect(store.text(PlanPageRef(fileID: "nope", page: 0, index: 0, fileName: "x"), max: 100) == nil, "unknown page has no text")
            do {
                _ = try store.jpeg(PlanPageRef(fileID: file.id, page: 9, index: 9, fileName: "x"), longSide: 768)
                throw Failure("page 9 of 3 did not throw")
            } catch is PlanError {}
        }

        await check("plan files: a rotated PDF page is drawn the right way up") {
            let (store, _) = newStore()
            let flat = temp.appendingPathComponent("flat-\(UUID().uuidString).pdf")
            makePDF(at: flat, pages: 1) { ctx, _ in
                ctx.setFillColor(red: 1, green: 0, blue: 0, alpha: 1)
                ctx.fill(CGRect(x: 0, y: 792 - 120, width: 120, height: 120))   // top left corner
            }
            let upright = try store.add(url: flat)
            let a = try store.jpeg(store.pages()[0], longSide: 768)
            try expectEqual(a.height, 768, "portrait page: height is the long side")
            try expect(isRed(try pixel(of: a.data, x: 8, y: 8)), "red is not in the top left")
            try expect(isWhite(try pixel(of: a.data, x: a.width - 8, y: 8)), "the top right is not white")
            store.remove(id: upright.id)

            let doc = try expect(PDFDocument(url: flat), "cannot open the fixture")
            doc.page(at: 0)?.rotation = 90
            let turned = temp.appendingPathComponent("turned-\(UUID().uuidString).pdf")
            try expect(doc.write(to: turned), "cannot write the rotated fixture")
            _ = try store.add(url: turned)
            let b = try store.jpeg(store.pages()[0], longSide: 768)
            try expectEqual(b.width, 768, "after 90 degrees the width is the long side")
            try expect(b.height < b.width, "after 90 degrees the page lies on its side")
            try expect(isRed(try pixel(of: b.data, x: b.width - 8, y: 8)), "the corner did not turn clockwise to the top right")
            try expect(isWhite(try pixel(of: b.data, x: 8, y: 8)), "the top left should now be white")
        }

        // ------------------------------------------------------------ what is refused

        await check("plan files: the 13th file throws too-big, in plain words") {
            let (store, dir) = newStore()
            for n in 0..<12 {
                _ = try store.add(url: try pick("photo \(n).jpg", solidJPEG(60, 40)))
            }
            try expectEqual(store.files.count, 12, "twelve files fit")
            var e = try await planError("13th file") { _ = try store.add(url: try pick("one more.jpg", solidJPEG(60, 40))) }
            try expectEqual(e.code, "too-big", "code")
            try expectEqual(e.words, "You can add up to 12 files.", "words")
            try expect(!e.words.contains("\u{2014}"), "no em dashes")
            try expectEqual(store.files.count, 12, "still twelve")
            e = try await planError("13th scan") { _ = try store.add(jpegPages: [solidJPEG(60, 40)], name: "Scan") }
            try expectEqual(e.code, "too-big", "a scan is a file too")
            try expectEqual(listing(dir).filter { $0.hasSuffix(".jpg") }.count, 12, "no extra file left behind")
            store.remove(id: store.files[0].id)
            _ = try store.add(url: try pick("fits again.jpg", solidJPEG(60, 40)))
            try expectEqual(store.files.count, 12, "after one is removed another fits")
        }

        await check("plan files: anything but PDF, JPEG, PNG, HEIC or HEIF throws invalid and leaves nothing behind") {
            let (store, dir) = newStore()
            let bad: [(String, Data)] = [
                ("notes.txt", Data("Kitchen 12 ft".utf8)),
                ("sheet.pdf", Data("This is text, not a PDF.".utf8)),
                ("broken.pdf", Data("%PDF-1.4\nthis is not a real file".utf8)),
                ("empty.jpg", Data()),
                ("movie.mov", Data([0, 0, 0, 20, 0x66, 0x74, 0x79, 0x70, 0x71, 0x74, 0x20, 0x20, 0, 0, 0, 0])),
                ("pic.gif", Data("GIF89a".utf8) + Data(repeating: 0, count: 40)),
            ]
            for (name, data) in bad {
                let e = try await planError(name) { _ = try store.add(url: try pick(name, data)) }
                try expectEqual(e.code, "invalid", "\(name) code")
                try expect(!e.words.isEmpty && !e.words.contains("\u{2014}"), "\(name) words")
            }
            let txt = try await planError("txt words") { _ = try store.add(url: try pick("again.txt", Data("hello".utf8))) }
            try expectEqual(txt.words, fileWords, "the web's words for a file we cannot read")
            try expect(store.files.isEmpty, "nothing was added")
            try expectEqual(listing(dir).filter { $0 != "plan-files.json" }, [], "nothing left in the folder")
            let missing = try await planError("missing") { _ = try store.add(url: temp.appendingPathComponent("not-here.pdf")) }
            try expectEqual(missing.code, "invalid", "a file that is gone")
        }

        await check("plan files: a locked PDF is refused with its own words") {
            let (store, _) = newStore()
            let pdf = temp.appendingPathComponent("locked-\(UUID().uuidString).pdf")
            makePDF(at: pdf, pages: 1, password: "secret") { ctx, _ in drawText(ctx, "Kitchen", at: CGPoint(x: 72, y: 700)) }
            let e = try await planError("locked") { _ = try store.add(url: pdf) }
            try expectEqual(e.code, "invalid", "code")
            try expect(e.words.contains("password"), "words: \(e.words)")
            try expect(store.files.isEmpty, "nothing added")
        }

        await check("plan files: a file over 150 MB throws too-big, even if the set is small") {
            let (store, dir) = newStore()
            let big = folder().appendingPathComponent("huge.pdf")
            fm.createFile(atPath: big.path, contents: Data("%PDF-1.4\n".utf8))
            let handle = try FileHandle(forWritingTo: big)
            try handle.truncate(atOffset: UInt64(150 * 1024 * 1024 + 1))   // sparse: costs no disk
            try handle.close()
            let e = try await planError("huge") { _ = try store.add(url: big) }
            try expectEqual(e.code, "too-big", "code")
            try expectEqual(e.words, fileWords, "words")
            try expectEqual(listing(dir).filter { $0 != "plan-files.json" }, [], "nothing copied in")
        }

        // ------------------------------------------------------------ photos

        await check("plan files: photos render by long side, are never enlarged, and keep their turn") {
            let (store, _) = newStore()
            let wide = try store.add(url: try pick("wide.jpg", encodeImage(blocksImage(2000, 1000, seed: 7), as: .jpeg)))
            try expectEqual(wide.type, "image/jpeg", "type")
            try expectEqual(wide.pageCount, 1, "one page")
            let small = try store.jpeg(store.pages()[0], longSide: 768)
            try expectEqual(small.width, 768, "width")
            try expectEqual(small.height, 384, "height")
            let big = try store.jpeg(store.pages()[0], longSide: 2200)
            try expectEqual(big.width, 2000, "never enlarged")
            try expectEqual(big.height, 1000, "never enlarged")
            try expect(store.text(store.pages()[0], max: 6000) == nil, "a photo has no text")

            _ = try store.add(url: try pick("tiny.jpg", solidJPEG(500, 300)))
            let tiny = try store.jpeg(store.pages()[1], longSide: 768)
            try expectEqual(tiny.width, 500, "tiny width")
            try expectEqual(tiny.height, 300, "tiny height")

            // Stored 400 x 200 and tagged "turn right": it is a tall picture.
            _ = try store.add(url: try pick("turned.jpg", solidJPEG(400, 200, orientation: 6)))
            let turned = try store.jpeg(store.pages()[2], longSide: 768)
            try expectEqual(turned.width, 200, "turned width")
            try expectEqual(turned.height, 400, "turned height")
        }

        await check("plan files: a PNG with see-through parts is drawn on white") {
            let (store, _) = newStore()
            let png = encodeImage(makeBitmap(300, 200, alpha: true) { ctx in
                ctx.setFillColor(red: 0, green: 0, blue: 1, alpha: 1)
                ctx.fill(CGRect(x: 150, y: 0, width: 150, height: 200))   // right half blue, left half empty
            }, as: .png)
            let file = try store.add(url: try pick("drawing.png", png))
            try expectEqual(file.type, "image/png", "type")
            let page = try store.jpeg(store.pages()[0], longSide: 768)
            try expect(isWhite(try pixel(of: page.data, x: 20, y: 100)), "the empty half must be white, not black")
            let right = try pixel(of: page.data, x: 280, y: 100)
            try expect(right.b > 200 && right.r < 60, "the blue half is kept")
        }

        await check("plan files: HEIC is converted to JPEG when added") {
            let (store, _) = newStore()
            let image = blocksImage(400, 200, seed: 11)
            let out = NSMutableData()
            guard let dest = CGImageDestinationCreateWithData(out, UTType.heic.identifier as CFString, 1, nil) else {
                print("  (this Mac cannot make a HEIC picture: HEIC check skipped)")
                return
            }
            CGImageDestinationAddImage(dest, image, [kCGImagePropertyOrientation: 6] as CFDictionary)
            guard CGImageDestinationFinalize(dest) else {
                print("  (this Mac cannot make a HEIC picture: HEIC check skipped)")
                return
            }
            let file = try store.add(url: try pick("IMG_0001.HEIC", out as Data))
            try expectEqual(file.type, "image/jpeg", "type")
            try expectEqual(file.name, "IMG_0001.jpg", "name")
            let original = try Data(contentsOf: store.original(id: file.id))
            try expectEqual(original.prefix(3), Data([0xFF, 0xD8, 0xFF]), "the stored original is a JPEG")
            try expectEqual(file.size, original.count, "size is the JPEG's")
            let page = try store.jpeg(store.pages()[0], longSide: 768)
            try expectEqual(page.width, 200, "turned width")
            try expectEqual(page.height, 400, "turned height")
        }

        // ------------------------------------------------------------ scans and camera

        await check("plan files: scanned pages become one PDF, one camera photo stays a JPEG") {
            let (store, _) = newStore()
            let pages = [
                encodeImage(blocksImage(1200, 1600, seed: 21, count: 800), as: .jpeg, quality: 0.9),
                encodeImage(blocksImage(1200, 1600, seed: 22, count: 800), as: .jpeg, quality: 0.9),
                solidJPEG(400, 200, orientation: 6),
            ]
            let scan = try store.add(jpegPages: pages, name: "Scan 5")
            try expectEqual(scan.type, "application/pdf", "type")
            try expectEqual(scan.pageCount, 3, "pageCount")
            try expectEqual(scan.name, "Scan 5.pdf", "name")
            let doc = try expect(PDFDocument(url: store.original(id: scan.id)), "the original is not a PDF")
            try expectEqual(doc.pageCount, 3, "pages in the PDF")
            let jpegBytes = pages.reduce(0) { $0 + $1.count }
            try expect(scan.size < jpegBytes * 2, "the scan PDF is \(scan.size) bytes for \(jpegBytes) bytes of JPEG: pictures were not kept as JPEG")
            let refs = store.pages()
            try expectEqual(refs.count, 3, "pages()")
            let first = try store.jpeg(refs[0], longSide: 768)
            try expectEqual(first.height, 768, "first page long side")
            try expect(first.width < first.height, "first page upright")
            let third = try store.jpeg(refs[2], longSide: 768)
            try expect(third.height > third.width, "the turned page is tall: \(third.width) x \(third.height)")

            let photo = try store.add(jpegPages: [solidJPEG(300, 200)], name: "Camera")
            try expectEqual(photo.type, "image/jpeg", "single photo type")
            try expectEqual(photo.name, "Camera.jpg", "single photo name")
            try expectEqual(photo.pageCount, 1, "single photo pages")
            try expectEqual(store.pages().count, 4, "pages across both files")
            try expectEqual(store.pages().map(\.index), [0, 1, 2, 3], "indexes run across files")
            try expectEqual(store.pages().last?.fileName, "Camera.jpg", "last file name")

            var e = try await planError("no pages") { _ = try store.add(jpegPages: [], name: "Scan") }
            try expectEqual(e.code, "empty", "empty code")
            e = try await planError("not a jpeg") { _ = try store.add(jpegPages: [Data("hello".utf8)], name: "Scan") }
            try expectEqual(e.code, "invalid", "not a jpeg")
            try expectEqual(store.files.count, 2, "failed adds leave nothing")
        }

        // ------------------------------------------------------------ keeping the set

        await check("plan files: a new store on the same folder sees the same files, and removal sticks") {
            let (store, dir) = newStore()
            let pdf = temp.appendingPathComponent("persist-\(UUID().uuidString).pdf")
            makePDF(at: pdf, pages: 2) { ctx, n in drawText(ctx, n == 0 ? "Kitchen 12 ft" : "Bath", at: CGPoint(x: 72, y: 700)) }
            let a = try store.add(url: pdf)
            let b = try store.add(url: try pick("site.jpg", solidJPEG(800, 600)))

            try Data(repeating: 1, count: 100).write(to: dir.appendingPathComponent(".incoming-cut-short"))
            let again = PlanFileStore(directory: dir)
            try expect(!fm.fileExists(atPath: dir.appendingPathComponent(".incoming-cut-short").path), "a half copy from an earlier run is cleared")
            try expectEqual(again.files, [a, b], "files after relaunch")
            try expectEqual(again.pages(), store.pages(), "pages after relaunch")
            try expectEqual(again.pages().count, 3, "three pages")
            let page = try again.jpeg(again.pages()[1], longSide: 768)
            try expectEqual(max(page.width, page.height), 768, "renders after relaunch")
            try expect(again.text(again.pages()[0], max: 6000)?.contains("Kitchen") == true, "text after relaunch")

            // thumbnails: small, and kept on disk
            let thumb = again.thumb(again.pages()[0])
            let size = try expect(storedSize(of: thumb), "thumb is not an image")
            try expect(max(size.width, size.height) <= 360 && max(size.width, size.height) >= 200, "thumb size \(size.width) x \(size.height)")
            try expectEqual(again.thumb(again.pages()[0]), thumb, "thumb is the same the second time")
            try expect(again.thumb(PlanPageRef(fileID: "nope", page: 0, index: 0, fileName: "x")).isEmpty, "unknown page has an empty thumb")

            again.remove(id: a.id)
            try expectEqual(again.files, [b], "files after remove")
            try expect(!fm.fileExists(atPath: again.original(id: a.id).path), "the original is deleted")
            try expectEqual(listing(dir).filter { $0.contains(a.id) }, [], "nothing of the removed file is left")
            let thumbs = dir.appendingPathComponent("thumbs")
            try expectEqual(listing(thumbs).filter { $0.contains(a.id) }, [], "no thumbnails of the removed file are left")
            again.remove(id: "no-such-file")
            let third = PlanFileStore(directory: dir)
            try expectEqual(third.files, [b], "removal survives a relaunch")
            try expectEqual(third.pages().count, 1, "one page left")

            // A file that vanished from the folder is dropped, not shown.
            try fm.removeItem(at: third.original(id: b.id))
            try expect(PlanFileStore(directory: dir).files.isEmpty, "a missing original is dropped")
        }

        // ------------------------------------------------------------ the 200 page cap (the website's MAX_PAGES)

        let pagesWords = "That is more than 200 pages. Please send the pages with kitchens, baths, closets and millwork."
        func smallPDF(_ pages: Int) -> URL {
            let url = temp.appendingPathComponent("pages-\(pages)-\(UUID().uuidString).pdf")
            makePDF(at: url, pages: pages) { ctx, _ in ctx.stroke(CGRect(x: 100, y: 100, width: 50, height: 50)) }
            return url
        }
        func pageTotal(_ store: PlanFileStore) -> Int { store.files.reduce(0) { $0 + $1.pageCount } }

        await check("plan files: 150 pages, then 50 pages, makes exactly 200 and is allowed") {
            let (store, dir) = newStore()
            try expectEqual(try store.add(url: smallPDF(150)).pageCount, 150, "150 pages")
            try expectEqual(try store.add(url: smallPDF(50)).pageCount, 50, "50 pages")
            try expectEqual(pageTotal(store), 200, "total pages")
            try expectEqual(store.pages().count, 200, "pages()")
            try expectEqual(store.pages().last?.index, 199, "last index")

            // At 200 nothing more fits: a photo, a camera photo and a scan are each refused, in the same words.
            let before = listing(dir)
            var e = try await planError("a photo at 200") { _ = try store.add(url: try pick("one more.jpg", solidJPEG(60, 40))) }
            try expectEqual(e.code, "too-many-pages", "photo code")
            try expectEqual(e.words, pagesWords, "photo words")
            e = try await planError("a camera photo at 200") { _ = try store.add(jpegPages: [solidJPEG(60, 40)], name: "Camera") }
            try expectEqual(e.code, "too-many-pages", "camera code")
            e = try await planError("a scan at 200") { _ = try store.add(jpegPages: [solidJPEG(60, 40), solidJPEG(60, 40)], name: "Scan") }
            try expectEqual(e.code, "too-many-pages", "scan code")
            e = try await planError("a PDF at 200") { _ = try store.add(url: smallPDF(1)) }
            try expectEqual(e.code, "too-many-pages", "pdf code")
            try expectEqual(listing(dir), before, "nothing new in the folder")
            try expectEqual(pageTotal(store), 200, "still 200")
            try expect(!e.words.contains("\u{2014}"), "no em dashes")

            // A removed file frees its pages.
            store.remove(id: store.files[1].id)
            _ = try store.add(url: try pick("fits now.jpg", solidJPEG(60, 40)))
            try expectEqual(pageTotal(store), 151, "after remove and add")
        }

        await check("plan files: 150 pages, then 51 pages throws too-many-pages and leaves nothing behind") {
            let (store, dir) = newStore()
            _ = try store.add(url: smallPDF(150))
            let before = listing(dir)
            let e = try await planError("51 more pages") { _ = try store.add(url: smallPDF(51)) }
            try expectEqual(e.code, "too-many-pages", "code")
            try expectEqual(e.words, pagesWords, "words")
            try expectEqual(listing(dir), before, "the folder has no new files")
            try expectEqual(store.files.count, 1, "files")
            try expectEqual(pageTotal(store), 150, "pages")
            try expectEqual(PlanFileStore(directory: dir).files.count, 1, "the saved list is unchanged")

            // A scan that crosses the line, and one PDF that is over 200 alone.
            let scan = try await planError("scan over") { _ = try store.add(jpegPages: (0..<51).map { _ in solidJPEG(30, 20) }, name: "Scan") }
            try expectEqual(scan.code, "too-many-pages", "scan code")
            try expectEqual(listing(dir), before, "the folder is unchanged after a scan")
            let (empty, emptyDir) = newStore()
            let alone = try await planError("201 alone") { _ = try empty.add(url: smallPDF(201)) }
            try expectEqual(alone.code, "too-many-pages", "a single 201 page PDF")
            try expectEqual(listing(emptyDir).filter { $0 != "plan-files.json" }, [], "nothing stored for it")
            // 12 files is checked first.
            let (full, _) = newStore()
            for n in 0..<12 { _ = try full.add(url: try pick("p\(n).jpg", solidJPEG(30, 20))) }
            let twelve = try await planError("13th and over") { _ = try full.add(url: smallPDF(201)) }
            try expectEqual(twelve.code, "too-big", "the 12 file rule comes first")
        }

        // ------------------------------------------------------------ memory (Review Focus 2)

        await check("plan files: 120 big pages at 2200 px grow memory by under 300 MB") {
            let big = temp.appendingPathComponent("big-\(UUID().uuidString).pdf")
            let child = Process()
            child.executableURL = Bundle.main.executableURL
            child.arguments = ["--make-big-pdf", big.path]
            let out = Pipe()
            child.standardOutput = out
            try child.run()
            let embedded = Int(String(decoding: out.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)) ?? 0
            child.waitUntilExit()
            try expectEqual(child.terminationStatus, 0, "the PDF maker")
            let bytes = try fm.attributesOfItem(atPath: big.path)[.size] as? Int ?? 0
            print("  big PDF: \(bytes / 1_000_000) MB, 120 pages, \(embedded / 1_000_000) MB of JPEG inside")
            try expect(embedded > 20_000_000, "the fixture has too little picture data: \(embedded)")
            try expect(bytes > embedded * 9 / 10, "the pictures were shared between pages, not embedded per page")
            try expect(bytes < 150 * 1024 * 1024, "the fixture is over the 150 MB limit: \(bytes)")

            let (store, dir) = newStore()
            let started = Date()
            let file = try store.add(url: big)
            let addSeconds = Date().timeIntervalSince(started)
            try expectEqual(file.pageCount, 120, "pageCount")
            let before = listing(dir)
            let t0 = Date()
            let refs = store.pages()
            let pagesSeconds = Date().timeIntervalSince(t0)
            try expectEqual(refs.count, 120, "pages")
            try expectEqual(listing(dir), before, "pages() writes nothing")
            try expect(pagesSeconds < 0.05, "pages() took \(pagesSeconds) s: it must not render")

            let baseline = footprintBytes()
            var peak: UInt64 = 0
            var total = 0
            let loopStart = Date()
            for ref in refs {
                let page = try store.jpeg(ref, longSide: 2200)
                total += page.data.count
                try expectEqual(max(page.width, page.height), 2200, "page \(ref.index) long side")
                peak = max(peak, footprintBytes())
            }
            let seconds = Date().timeIntervalSince(loopStart)
            let growth = Double(peak > baseline ? peak - baseline : 0) / 1_048_576
            let afterGrowth = Double(max(footprintBytes(), baseline) - baseline) / 1_048_576
            print(String(format: "  memory: peak growth %.0f MB, growth after %.0f MB (baseline %.0f MB); add %.2f s; 120 pages at 2200 px in %.1f s (%.2f s a page, %d MB of JPEG)",
                         growth, afterGrowth, Double(baseline) / 1_048_576, addSeconds, seconds, seconds / 120, total / 1_000_000))
            try expect(growth < 300, "memory grew by \(Int(growth)) MB (limit 300 MB)")
        }
    }
}
