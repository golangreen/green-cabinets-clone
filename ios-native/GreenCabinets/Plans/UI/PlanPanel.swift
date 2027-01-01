import CryptoKit
import Observation
import os
import SwiftUI
import UIKit
import WebKit

// Price my plans: the 3D panel. The website's own three.js renderer, inside a WKWebView that shows only a
// canvas, so the room looks exactly as it does on greencabinetsny.com, in the suppliers' own photos.
// Everything around it (buttons, words) is native; the page has no text, links, scrolling or zoom.
//
// The page is plans-panel.html + plans-panel.js, built from src/lib/plans/native/panel.ts by
// scripts/build-ios-plans.mjs and loaded from the app at gcplans://app/plans-panel.html. The renderer asks
// for supplier photos at /swatch?u=...; here that is gcplans://app/swatch?u=..., which PanelSchemeHandler
// fetches from https://greencabinetsny.com/swatch (the website's own proxy) and keeps in Caches/swatches.
//
// One panel, shared (`PlanPanel.shared`), so memory stays bounded: PlanPanelView moves its web view to
// wherever it is shown. It also makes the pictures sent with a design (DesignPictures).
//
// WebKit kills the page's process now and then (memory, mostly). The panel then loads the page again, puts
// the same view and room back, and only then answers the calls that came in meanwhile (they wait up to
// 15 seconds). A call that was running when the process died is asked once more.

/// Why the panel could not do something. The words are for logs, never for customers.
enum PanelError: Error, Equatable, CustomStringConvertible {
    /// The page did not come up, or back after WebKit restarted it, within 15 seconds.
    case notReady
    /// The page refused or failed (a room it cannot lay out, no WebGL, a picture it cannot read).
    case page(String)
    /// The page answered with something that is not a picture.
    case noPicture

    var description: String {
        switch self {
        case .notReady: return "3D panel: the page is not ready"
        case .page(let message): return "3D panel: \(message)"
        case .noPicture: return "3D panel: the answer was not a picture"
        }
    }

    init(_ error: Error) {
        if let known = error as? PanelError {
            self = known
            return
        }
        let ns = error as NSError
        if ns.domain == WKError.errorDomain, let message = ns.userInfo["WKJavaScriptExceptionMessage"] as? String {
            self = .page(message)
        } else {
            self = .page(ns.localizedDescription)
        }
    }

    /// WebKit's page process went away under a call.
    static func processGone(_ error: Error) -> Bool {
        let ns = error as NSError
        return ns.domain == WKError.errorDomain && ns.code == WKError.Code.webContentProcessTerminated.rawValue
    }
}

/// What the screens can watch about the panel.
@Observable
@MainActor
final class PanelStatus {
    /// The page is up, and after a restart the last view and room are back on it.
    fileprivate(set) var ready = false
    /// How many times WebKit restarted the page's process.
    fileprivate(set) var restarts = 0
    /// Supplier photos handed to the page (from the phone's cache or from the website).
    fileprivate(set) var swatches = 0
    /// The last thing that went wrong inside the page (for logs and the debug screen).
    fileprivate(set) var lastError: String?
}

@MainActor
final class PlanPanel: NSObject, DesignPictures {
    static let shared = PlanPanel()

    /// gcplans://app/<file> is the panel's own files; gcplans://app/swatch?... is a supplier photo.
    static let scheme = "gcplans"
    static let pageURL = URL(string: "gcplans://app/plans-panel.html")!
    /// How long a call waits for the page to come up (or back).
    static let readyTimeout: Duration = .seconds(15)
    /// The 3D scene's studio grey (render3d STUDIO), shown before the first frame so nothing flashes.
    static let studio = UIColor(red: 0xE7 / 255, green: 0xE3 / 255, blue: 0xDC / 255, alpha: 1)

    let webView: WKWebView
    let status = PanelStatus()

    private let engine: PlansEngine
    private let schemeHandler: PanelSchemeHandler
    private let messages: PanelMessages
    private let log = Logger(subsystem: "com.greencabinetsny.app", category: "plans-panel")

    private enum Phase { case loading, restoring, ready }
    private var phase = Phase.loading
    /// Goes up with every page load, so work for an old page is dropped.
    private var generation = 0
    private var waiting: [UUID: CheckedContinuation<Void, Error>] = [:]

    /// A room as it was sent to the page (JSON text), to put back after a restart.
    private struct Shown: Equatable {
        var area: String
        var materials: String

        init(area: Area, materials: Materials) throws {
            let encoder = JSONEncoder()
            self.area = String(decoding: try encoder.encode(area), as: UTF8.self)
            self.materials = String(decoding: try encoder.encode(materials), as: UTF8.self)
        }
    }
    private var lastShow: Shown?
    private var lastView: String?
    /// "auto" (the live view) or "high" (while the pictures a design sends are made).
    private var lastQuality = "auto"

    /// One job on the page at a time (a room's pictures are shown and taken together).
    private var busy = false
    private var line: [CheckedContinuation<Void, Never>] = []

    /// The views that may hold the web view, the last one shown on top.
    private var hosts: [WeakHost] = []

    /// `engine` is the app's own (PlansEngine.shared) unless a check gives another.
    init(engine: PlansEngine? = nil) {
        self.engine = engine ?? .shared
        let handler = PanelSchemeHandler()
        let messages = PanelMessages()
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(handler, forURLScheme: Self.scheme)
        config.userContentController.add(messages, name: "gc")
        // nothing kept between launches, nothing a long press or a tap could turn into a link or a selection
        config.websiteDataStore = .nonPersistent()
        config.dataDetectorTypes = []
        config.preferences.isTextInteractionEnabled = false
        config.allowsInlineMediaPlayback = false
        config.suppressesIncrementalRendering = false
        let web = WKWebView(frame: CGRect(x: 0, y: 0, width: 400, height: 250), configuration: config)
        webView = web
        schemeHandler = handler
        self.messages = messages
        super.init()

        messages.panel = self
        handler.status = status
        web.navigationDelegate = self
        web.uiDelegate = self
        web.isOpaque = true
        web.backgroundColor = Self.studio
        web.scrollView.backgroundColor = Self.studio
        web.allowsLinkPreview = false
        web.allowsBackForwardNavigationGestures = false
        let scroll = web.scrollView
        scroll.isScrollEnabled = false
        scroll.bounces = false
        scroll.bouncesZoom = false
        scroll.minimumZoomScale = 1
        scroll.maximumZoomScale = 1
        scroll.showsVerticalScrollIndicator = false
        scroll.showsHorizontalScrollIndicator = false
        scroll.contentInsetAdjustmentBehavior = .never
        scroll.pinchGestureRecognizer?.isEnabled = false
        scroll.delegate = self
        // one picture to VoiceOver, named as the website names its canvas
        web.isAccessibilityElement = true
        web.accessibilityLabel = "3D view of your design"
        web.accessibilityTraits = .image
        #if DEBUG
        web.isInspectable = true
        #endif
        load()
    }

    // MARK: - What the screens call

    /// Shows a room, exactly as the website draws it (`materials` are the room's own, see engine `materials`).
    func show(_ area: Area, _ materials: Materials) async throws {
        let shown: Shown
        do {
            shown = try Shown(area: area, materials: materials)
        } catch {
            throw PanelError.page("the room could not be encoded: \(error)")
        }
        try await exclusive { try await showNow(shown) }
    }

    /// "angle", "front" or "top". The room turns to it (a plan view for "top").
    func setView(_ v: String) {
        guard ["angle", "front", "top"].contains(v) else {
            log.error("3D panel: unknown view \(v, privacy: .public)")
            return
        }
        lastView = v
        // while the page is (re)loading it gets the view when it is back
        guard phase == .ready else { return }
        Task {
            do {
                _ = try await js("return gcPanel.setView(view)", ["view": v])
            } catch {
                log.error("3D panel: setView failed: \(PanelError(error).description, privacy: .public)")
            }
        }
    }

    /// A PNG of the room shown, `width` x `height` px, framed for that shape from `view`.
    func capture(width: Int, height: Int, view: String) async throws -> Data {
        try await exclusive { try await captureNow(width: width, height: height, view: view) }
    }

    /// A drawing (SVG text) as a PNG `width` px wide (drawings/index.ts svgToPng).
    func png(svg: String, width: Int) async throws -> Data {
        try await exclusive {
            try Self.picture(try await call("return await gcPanel.svgToPng(svg, width)", ["svg": svg, "width": width]))
        }
    }

    /// markup.ts `markPage` options, plus the JPEG quality of the answer (default 0.88, as the website shows pages).
    struct MarkOptions: Encodable {
        enum Legend: Encodable {
            /// No legend strip (the default).
            case none
            /// "K1 Kitchen", "V1 Bathroom vanity" ... from the marks.
            case fromMarks
            /// Your own rows.
            case rows([Row])

            func encode(to encoder: Encoder) throws {
                var c = encoder.singleValueContainer()
                switch self {
                case .none: try c.encode(false)
                case .fromMarks: try c.encode(true)
                case .rows(let rows): try c.encode(rows)
                }
            }
        }
        struct Row: Encodable {
            var tag: String
            var kind: AreaKind
            var label: String
        }
        /// Longest side of the result in px (markup.ts default 1800, never enlarged).
        var maxSide: Int?
        var legend: Legend?
        /// How far toward white the plan fades (markup.ts default 0.55).
        var fade: Double?
        var quality: Double?
    }

    /// markup.ts `cropArea` options, plus the JPEG quality of the answer (default 0.88).
    struct CropOptions: Encodable {
        /// Context around the box, in 0 to 1000 units (markup.ts default 40).
        var pad: Double?
        /// Longest side of the result in px (markup.ts default 900, never enlarged).
        var maxSide: Int?
        /// Smallest crop span in 0 to 1000 units (markup.ts default 160).
        var minSpan: Double?
        var quality: Double?
    }

    /// A plan page (JPEG) faded grey, with each room filled in its color and tagged. Answers a JPEG.
    func markPage(jpeg: Data, marks: [PlanMark], options: MarkOptions = MarkOptions()) async throws -> Data {
        let args: [String: Any] = ["jpeg": jpeg.base64EncodedString(), "marks": try Self.json(marks), "opts": try Self.json(options)]
        return try await exclusive {
            try Self.picture(try await call("return await gcPanel.markPage(jpeg, JSON.parse(marks), JSON.parse(opts))", args))
        }
    }

    /// A crop of a page (JPEG) around a [ymin, xmin, ymax, xmax] 0 to 1000 box. Answers a JPEG.
    func cropArea(jpeg: Data, box: [Double], options: CropOptions = CropOptions()) async throws -> Data {
        let args: [String: Any] = ["jpeg": jpeg.base64EncodedString(), "box": try Self.json(box), "opts": try Self.json(options)]
        return try await exclusive {
            try Self.picture(try await call("return await gcPanel.cropArea(jpeg, JSON.parse(box), JSON.parse(opts))", args))
        }
    }

    // MARK: - The pictures sent with a design (submit.ts)

    func roomPictures(_ spec: ProjectSpec) async throws -> [NamedFile] {
        // the high scene's full-size supplier photos, on the phone before it asks for them (at most 20 s)
        #if DEBUG
        let warmStart = Date()
        #endif
        await Self.wait(for: warmPhotos(spec), atMost: Self.warmWait)
        #if DEBUG
        let swatches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("swatches")
        let kept = (try? FileManager.default.contentsOfDirectory(atPath: swatches.path).count) ?? 0
        debugWarmInfo = "warm-up \(String(format: "%.1f", Date().timeIntervalSince(warmStart))) s for \(capturePhotoURLs(spec).count) photos, \(kept) kept after it"
        #endif
        return try await onStage {
            try await exclusive {
                let before = lastShow
                // The website makes the pictures it sends in its high-quality scene (captures.ts: ambient occlusion,
                // full-size textures). The live scene goes first and comes back after: never both at once.
                do {
                    try await setQualityNow("high")
                } catch {
                    lastQuality = "auto"
                    log.error("3D panel: no pictures, the page did not switch: \(PanelError(error).description, privacy: .public)")
                    return []
                }
                var out: [NamedFile] = []
                var stopped: Error?
                for area in spec.areas {
                    if Task.isCancelled {
                        stopped = CancellationError()
                        break
                    }
                    do {
                        let materials: Materials = try engine.call("materials", RoomArgs(spec: spec, area: area))
                        let shown = try Shown(area: area, materials: materials)
                        try await showNow(shown)
                        #if DEBUG
                        debugCaptureInfo = try? await call("return JSON.stringify(gcPanel.info())", [:])
                        #endif
                        var shots: [NamedFile] = []
                        for view in DesignPictureRules.roomViews {
                            let size = DesignPictureRules.roomPictureSize
                            // a spoiled picture (a lost WebGL context) is taken again on a new scene, else left out
                            let png = try await DesignPictureRules.usablePicture(
                                take: { try await captureNow(width: size.width, height: size.height, view: view) },
                                contextLost: { try await contextLostNow() },
                                rebuild: { try await rebuildNow(shown) },
                                spoiled: { spoiledPicture(area.id, view, $0) })
                            guard let png else { continue }
                            shots.append(NamedFile(name: DesignPictureRules.roomPictureName(areaId: area.id, view: view), kind: "render3d", type: "image/png", data: png))
                        }
                        out += shots
                    } catch {
                        // A device without 3D still sends the design; we make the views ourselves (as the website).
                        log.error("3D panel: no pictures of a room: \(PanelError(error).description, privacy: .public)")
                    }
                }
                // back to the live scene, with the room (and view) the customer was looking at
                try? await setQualityNow("auto")
                if let before {
                    try? await showNow(before)
                } else {
                    lastShow = nil
                }
                if let stopped { throw stopped }
                return out
            }
        }
    }

    /// The angle and front pictures of one room for the Design step: the live scene (not the slower high-quality one
    /// a sent design uses), `width` x `height` px. The room is shown and both pictures taken with the page to
    /// itself, so nothing else can change the room in between. A spoiled picture is taken again on a new scene.
    func roomStills(_ area: Area, _ materials: Materials, width: Int, height: Int) async throws -> (angle: Data, front: Data) {
        let shown: Shown
        do {
            shown = try Shown(area: area, materials: materials)
        } catch {
            throw PanelError.page("the room could not be encoded: \(error)")
        }
        return try await onStage {
            try await exclusive {
                try await showNow(shown)
                var out: [String: Data] = [:]
                for view in DesignPictureRules.roomViews {
                    let png = try await DesignPictureRules.usablePicture(
                        take: { try await captureNow(width: width, height: height, view: view) },
                        contextLost: { try await contextLostNow() },
                        rebuild: { try await rebuildNow(shown) },
                        spoiled: { spoiledPicture(area.id, view, $0) })
                    guard let png else { throw PanelError.noPicture }
                    out[view] = png
                }
                guard let angle = out["angle"], let front = out["front"] else { throw PanelError.noPicture }
                return (angle, front)
            }
        }
    }

    func drawingPictures(_ spec: ProjectSpec) async throws -> [NamedFile] {
        var out: [NamedFile] = []
        for area in spec.areas {
            try Task.checkCancellation()
            let drawings: [SendDrawing]
            do {
                drawings = try engine.call("sendDrawings", DrawingArgs(area: area, spec: spec))
            } catch {
                log.error("3D panel: no drawings of a room: \(String(describing: error), privacy: .public)")
                continue
            }
            for drawing in drawings {
                do {
                    out.append(NamedFile(name: drawing.name, kind: "drawing", type: "image/png", data: try await png(svg: drawing.svg, width: drawing.width)))
                } catch {
                    // skip this drawing, as the website does
                }
            }
        }
        return out
    }

    func markedPages(_ areas: [Area], store: PlanFileStore) async throws -> [NamedFile] {
        let pages = store.pages()
        guard !pages.isEmpty else { return [] }
        let tags: [String: String] = (try? engine.call("tags", TagArgs(areas: areas))) ?? [:]
        var out: [NamedFile] = []
        for group in DesignPictureRules.marksByPage(areas, tags: tags) {
            try Task.checkCancellation()
            guard let page = pages.first(where: { $0.index == group.page }) else { continue }
            do {
                let jpeg = try await Self.pageJPEG(store, page, longSide: DesignPictureRules.markedPageSide)
                let options = MarkOptions(maxSide: DesignPictureRules.markedPageSide, legend: .fromMarks, quality: DesignPictureRules.markedPageQuality)
                let marked = try await markPage(jpeg: jpeg, marks: group.marks, options: options)
                out.append(NamedFile(name: DesignPictureRules.markedPageName(pageNo: page.page + 1, fileName: page.fileName), kind: "marked", type: "image/jpeg", data: marked))
            } catch {
                // skip this page, as the website does
            }
        }
        return out
    }

    // MARK: - Where the web view lives

    /// Puts the web view in `host` (the newest place it is shown wins).
    fileprivate func attach(to host: PanelHostView) {
        hosts.removeAll { $0.view == nil || $0.view === host }
        hosts.append(WeakHost(view: host))
        place(in: host)
    }

    /// `host` is going away: the web view goes back to the place shown before it, if any.
    fileprivate func detach(from host: PanelHostView) {
        hosts.removeAll { $0.view == nil || $0.view === host }
        guard webView.superview === host else { return }
        webView.removeFromSuperview()
        if let previous = hosts.last?.view { place(in: previous) }
    }

    private func place(in host: UIView) {
        guard webView.superview !== host else { return }
        webView.removeFromSuperview()
        webView.frame = host.bounds
        webView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        host.addSubview(webView)
    }

    /// Pictures made while the panel is on no screen: the web view waits in the window, out of sight, so WebKit
    /// draws as it would on screen. A PlanPanelView that appears meanwhile takes it.
    private func onStage<T>(_ body: () async throws -> T) async throws -> T {
        guard webView.window == nil, let window = Self.keyWindow() else { return try await body() }
        let stand = UIView(frame: CGRect(x: -4000, y: 0, width: 800, height: 500))
        stand.isUserInteractionEnabled = false
        stand.accessibilityElementsHidden = true
        window.insertSubview(stand, at: 0)
        place(in: stand)
        defer {
            if webView.superview === stand {
                webView.removeFromSuperview()
                // back to the panel it was taken from: still there, only off screen (under a pushed screen or a cover)
                if let previous = hosts.last?.view { place(in: previous) }
            }
            stand.removeFromSuperview()
        }
        return try await body()
    }

    /// A panel back on screen takes the web view when nothing holds it.
    fileprivate func hostShown(_ host: PanelHostView) {
        guard webView.superview == nil, hosts.contains(where: { $0.view === host }) else { return }
        place(in: host)
    }

    private static func keyWindow() -> UIWindow? {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        return scenes.compactMap(\.keyWindow).first ?? scenes.flatMap(\.windows).first
    }

    // MARK: - The page

    private func load() {
        generation += 1
        phase = .loading
        status.ready = false
        webView.load(URLRequest(url: Self.pageURL))
    }

    fileprivate func received(_ body: Any) {
        guard let message = body as? [String: Any], let type = message["type"] as? String else { return }
        switch type {
        case "ready":
            pageReady()
        case "error":
            let text = message["message"] as? String ?? "an error"
            status.lastError = text
            log.error("3D panel page: \(text, privacy: .public)")
        default:
            break
        }
    }

    /// The page is up. After a restart the same view and room go back first, then the waiting calls run.
    private func pageReady() {
        guard phase == .loading else { return }
        log.info("3D panel: page up (load \(self.generation))")
        phase = .restoring
        let loaded = generation
        let view = lastView
        let shown = lastShow
        let quality = lastQuality
        Task {
            // a fresh page starts on the live scene
            if quality != "auto" {
                _ = try? await js("return gcPanel.setQuality(quality)", ["quality": quality])
            }
            if let view {
                _ = try? await js("return gcPanel.setView(view)", ["view": view])
            }
            if let shown {
                do {
                    _ = try await js("return await gcPanel.show(area, materials)", ["area": shown.area, "materials": shown.materials])
                } catch {
                    log.error("3D panel: the room did not come back: \(PanelError(error).description, privacy: .public)")
                }
            }
            // restarted again meanwhile: the next "ready" finishes the job
            guard loaded == generation else { return }
            phase = .ready
            status.ready = true
            let all = waiting
            waiting = [:]
            for continuation in all.values { continuation.resume() }
        }
    }

    private func webContentGone() {
        status.restarts += 1
        log.error("3D panel: WebKit restarted the page (restart \(self.status.restarts))")
        load()
    }

    /// Waits until the page is ready, at most 15 seconds.
    private func untilReady() async throws {
        if phase == .ready { return }
        let id = UUID()
        let timer = Task { [weak self] in
            try? await Task.sleep(for: Self.readyTimeout)
            guard !Task.isCancelled else { return }
            self?.waiting.removeValue(forKey: id)?.resume(throwing: PanelError.notReady)
        }
        defer { timer.cancel() }
        try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
            waiting[id] = continuation
        }
    }

    /// One call to the page when it is ready. If WebKit restarted the page under it, it is asked once more
    /// when the page is back (with the same room on it).
    private func call(_ body: String, _ args: [String: Any]) async throws -> String? {
        var retried = false
        while true {
            try await untilReady()
            let loaded = generation
            do {
                return try await js(body, args)
            } catch {
                if !retried, loaded != generation || PanelError.processGone(error) {
                    retried = true
                    continue
                }
                throw PanelError(error)
            }
        }
    }

    /// The page's answer as text (pictures come back as base64), nil for anything else.
    private func js(_ body: String, _ args: [String: Any]) async throws -> String? {
        try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<String?, Error>) in
            webView.callAsyncJavaScript(body, arguments: args, in: nil, in: .page) { result in
                switch result {
                case .success(let value): continuation.resume(returning: value as? String)
                case .failure(let error): continuation.resume(throwing: error)
                }
            }
        }
    }

    private func showNow(_ shown: Shown) async throws {
        let before = lastShow
        // set first: if WebKit restarts the page during the show, this is the room that comes back
        lastShow = shown
        do {
            _ = try await call("return await gcPanel.show(area, materials)", ["area": shown.area, "materials": shown.materials])
        } catch {
            if lastShow == shown { lastShow = before }
            throw error
        }
    }

    /// "high" for the pictures a design sends, "auto" for the live view. Kept, so a restarted page gets it back.
    private func setQualityNow(_ quality: String) async throws {
        lastQuality = quality
        _ = try await call("return gcPanel.setQuality(quality)", ["quality": quality])
    }

    private func captureNow(width: Int, height: Int, view: String) async throws -> Data {
        let png = try Self.picture(try await call("return await gcPanel.capture({ width, height, view })", ["width": width, "height": height, "view": view]))
        #if DEBUG
        if debugSpoilNextPicture {
            debugSpoilNextPicture = false
            return Data(base64Encoded: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=") ?? Data()
        }
        #endif
        return png
    }

    /// Whether the page's scene lost its WebGL context since it was made (gcPanel.info().contextLost).
    private func contextLostNow() async throws -> Bool {
        struct Info: Decodable { var contextLost: Bool? }
        guard let text = try await call("return JSON.stringify(gcPanel.info())", [:]) else { return false }
        return (try? JSONDecoder().decode(Info.self, from: Data(text.utf8)))?.contextLost ?? false
    }

    /// The page's scene made afresh (same quality) with the room on it, for a picture a lost context spoiled.
    private func rebuildNow(_ shown: Shown) async throws {
        _ = try await call("return gcPanel.reset()", [:])
        try await showNow(shown)
    }

    /// A 3D picture that could not be sent as it was (debug builds log why).
    private func spoiledPicture(_ areaId: String, _ view: String, _ why: String) {
        #if DEBUG
        log.error("3D panel: the \(view, privacy: .public) picture of \(areaId, privacy: .public) was spoiled: \(why, privacy: .public)")
        debugSpoiled.append("\(areaId) \(view): \(why)")
        #endif
    }

    // MARK: - Photos for the capture scene

    /// How long the pictures wait for the photos before they are made anyway.
    static let warmWait: Duration = .seconds(20)

    /// Puts on the phone (Caches/swatches) every supplier photo the high-quality capture scene will ask for in
    /// `spec`, every room's own picks included, from the exact URLs it uses (the engine's `capturePhotos`: 2048 px,
    /// through the page's /swatch), so the pictures a design sends have the photos, not flat colour.
    /// It runs in the background; a photo already kept, or already coming for the page or another warm-up, is not
    /// fetched twice; failures are ignored. Cancelling the returned task calls off the downloads this call started
    /// (the page fetches any it then still needs itself).
    @discardableResult
    func warmPhotos(_ spec: ProjectSpec) -> Task<Void, Never> {
        var waits: [Task<Data?, Never>] = []
        var mine: [Task<Data?, Never>] = []
        for url in capturePhotoURLs(spec) {
            guard let photo = schemeHandler.photoRequest(url), !FileManager.default.fileExists(atPath: photo.file.path) else { continue }
            let (download, isNew) = schemeHandler.fetch(photo)
            waits.append(download)
            if isNew { mine.append(download) }
        }
        let all = waits
        let started = mine
        return Task {
            await withTaskCancellationHandler {
                for download in all { _ = await download.value }
            } onCancel: {
                for download in started { download.cancel() }
            }
        }
    }

    /// A supplier photo (a FinishInfo thumb or image URL) as picture data, through the same cache and the same
    /// proxy as the 3D page: kept in Caches/swatches, fetched once. Nil for a host the website would refuse or a
    /// download that failed.
    func swatchData(_ supplierURL: String, width: Int = 240) async -> Data? {
        let unreserved = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.!~*'()")
        guard let encoded = supplierURL.addingPercentEncoding(withAllowedCharacters: unreserved),
              let url = URL(string: supplierURL.hasPrefix("/") ? "\(Self.scheme)://app\(supplierURL)" : "\(Self.scheme)://app/swatch?w=\(width)&u=\(encoded)"),
              let photo = schemeHandler.photoRequest(url) else { return nil }
        return await schemeHandler.fetch(photo).task.value
    }

    /// The page URLs (gcplans://app/swatch?w=2048&u=...) of the photos the capture scene asks for in `spec`.
    private func capturePhotoURLs(_ spec: ProjectSpec) -> [URL] {
        guard let paths: [String] = try? engine.call("capturePhotos", ["spec": spec]) else { return [] }
        return paths.compactMap { URL(string: $0, relativeTo: Self.pageURL)?.absoluteURL }
    }

    /// Waits for `task`, at most `limit` (or until the waiting task is cancelled); `task` itself goes on.
    private static func wait(for task: Task<Void, Never>, atMost limit: Duration) async {
        let gate = Gate()
        await withTaskCancellationHandler {
            await withCheckedContinuation { (done: CheckedContinuation<Void, Never>) in
                gate.hold(done)
                let timer = Task {
                    try? await Task.sleep(for: limit)
                    gate.open()
                }
                gate.onOpen = { timer.cancel() }
                Task {
                    await task.value
                    gate.open()
                }
            }
        } onCancel: {
            Task { @MainActor in gate.open() }
        }
    }

    /// Runs `body` with the page to itself.
    private func exclusive<T>(_ body: () async throws -> T) async throws -> T {
        if busy {
            await withCheckedContinuation { line.append($0) }
        } else {
            busy = true
        }
        defer {
            if line.isEmpty { busy = false } else { line.removeFirst().resume() }
        }
        return try await body()
    }

    private static func picture(_ base64: String?) throws -> Data {
        guard let base64, let data = Data(base64Encoded: base64), !data.isEmpty else { throw PanelError.noPicture }
        return data
    }

    private static func json<T: Encodable>(_ value: T) throws -> String {
        String(decoding: try JSONEncoder().encode(value), as: UTF8.self)
    }

    /// A plan page drawn as a JPEG, off the main thread (a big PDF page takes a while).
    @concurrent
    private nonisolated static func pageJPEG(_ store: PlanFileStore, _ page: PlanPageRef, longSide: Int) async throws -> Data {
        try store.jpeg(page, longSide: longSide).data
    }

    private struct RoomArgs: Encodable {
        var spec: ProjectSpec
        var area: Area
    }

    private struct DrawingArgs: Encodable {
        var area: Area
        var spec: ProjectSpec
    }

    private struct TagArgs: Encodable {
        var areas: [Area]
    }

    /// One drawing as the website sends it (engine `sendDrawings`).
    private struct SendDrawing: Decodable {
        var name: String
        var svg: String
        var width: Int
    }

    #if DEBUG
    /// Debug builds only (-killPanel): kills WebKit's page process, as iOS does for memory.
    func debugKillPage() {
        webView.perform(Selector(("_killWebContentProcess")))
    }

    /// Debug builds only: the page's gcPanel.info() while the last room pictures were made.
    private(set) var debugCaptureInfo: String?
    /// Debug builds only: how long the last photo warm-up took, and for how many photos.
    private(set) var debugWarmInfo: String?
    /// Debug builds only: the pictures found spoiled (and why) since launch.
    private(set) var debugSpoiled: [String] = []
    /// Debug builds only (-panelSpoil): the next 3D picture comes back as the 1 x 1 PNG a lost context gives.
    var debugSpoilNextPicture = false

    /// Debug builds only: the page's gcPanel.info() now (quality, ambient occlusion, photo sources).
    func debugInfo() async -> String? {
        try? await exclusive { try await call("return JSON.stringify(gcPanel.info())", [:]) }
    }
    #endif
}

// MARK: - WebKit callbacks

extension PlanPanel: WKNavigationDelegate, WKUIDelegate, UIScrollViewDelegate {
    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        // only the panel page itself: nothing in it can lead anywhere else
        let url = navigationAction.request.url
        decisionHandler(url?.scheme == Self.scheme && url?.host == "app" ? .allow : .cancel)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        log.info("3D panel: page loaded")
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        webContentGone()
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        status.lastError = error.localizedDescription
        log.error("3D panel: the page did not load: \(error.localizedDescription, privacy: .public)")
    }

    func webView(_ webView: WKWebView, contextMenuConfigurationForElement elementInfo: WKContextMenuElementInfo, completionHandler: @escaping (UIContextMenuConfiguration?) -> Void) {
        completionHandler(nil)
    }

    func viewForZooming(in scrollView: UIScrollView) -> UIView? {
        nil
    }
}

/// Forwards the page's messages without the content controller keeping the panel alive.
@MainActor
private final class PanelMessages: NSObject, WKScriptMessageHandler {
    weak var panel: PlanPanel?

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        panel?.received(message.body)
    }
}

// MARK: - gcplans://app

/// Serves the panel page and its script from the app, and supplier photos through the website's /swatch.
@MainActor
final class PanelSchemeHandler: NSObject, WKURLSchemeHandler {
    /// The only files the page may load from the app.
    static let pageFiles: [String: String] = ["plans-panel.html": "text/html", "plans-panel.js": "text/javascript"]
    /// The supplier photo hosts the website's /swatch proxy allows (worker/index.ts SWATCH_HOSTS).
    static let swatchHosts: Set<String> = ["tafisa.ca", "ods.decospan.com", "www.raphaelstoneusa.com", "cdn.egger.com"]
    static let swatchProxy = URL(string: "https://greencabinetsny.com/swatch")!
    /// Photos the website keeps itself (Egger's woods): the page asks for them by their path there.
    static let ownPhotos = "/finishes/"
    static let website = URL(string: "https://greencabinetsny.com")!
    /// The website caps a photo at 8 MB.
    nonisolated static let swatchMaxBytes = 8 * 1024 * 1024

    weak var status: PanelStatus?
    private let session: URLSession
    private let cache: URL
    /// Requests WebKit still wants an answer to (answering a stopped one is a crash).
    private var running = Set<ObjectIdentifier>()
    /// Photos on their way, by the file they will be kept in: the page and PlanPanel.warmPhotos share one download.
    private var fetching: [URL: Task<Data?, Never>] = [:]

    /// A supplier photo the page asks for: where the website's /swatch serves it, and where the phone keeps it.
    struct PhotoRequest {
        var remote: URL
        var file: URL
    }

    init(session: URLSession = .shared, cache: URL? = nil) {
        self.session = session
        let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first ?? FileManager.default.temporaryDirectory
        self.cache = cache ?? caches.appendingPathComponent("swatches", isDirectory: true)
        try? FileManager.default.createDirectory(at: self.cache, withIntermediateDirectories: true)
        super.init()
    }

    func webView(_ webView: WKWebView, start task: any WKURLSchemeTask) {
        guard let url = task.request.url, url.host == "app" else { return answer(task, status: 404) }
        let name = String(url.path.drop { $0 == "/" })
        if name == "swatch" || url.path.hasPrefix(Self.ownPhotos) {
            swatch(url, task)
        } else if let type = Self.pageFiles[name], let file = Bundle.main.url(forResource: name, withExtension: nil), let data = try? Data(contentsOf: file) {
            answer(task, status: 200, type: "\(type); charset=utf-8", data: data)
        } else {
            answer(task, status: 404)
        }
    }

    func webView(_ webView: WKWebView, stop task: any WKURLSchemeTask) {
        running.remove(ObjectIdentifier(task))
    }

    /// The photo behind a page URL gcplans://app/swatch?w=...&u=<supplier photo>, nil for one the website would
    /// refuse (a host it does not proxy).
    func photoRequest(_ url: URL) -> PhotoRequest? {
        if url.scheme == PlanPanel.scheme, url.host == "app", url.path.hasPrefix(Self.ownPhotos), !url.path.contains("..") {
            return PhotoRequest(remote: Self.website.appendingPathComponent(url.path), file: cache.appendingPathComponent(Self.cacheKey(url.absoluteString)))
        }
        guard url.scheme == PlanPanel.scheme, url.host == "app", url.path == "/swatch",
              let query = URLComponents(url: url, resolvingAgainstBaseURL: false),
              let target = query.queryItems?.first(where: { $0.name == "u" })?.value.flatMap(URL.init(string:)),
              target.scheme == "https", let host = target.host?.lowercased(), Self.swatchHosts.contains(host),
              var remote = URLComponents(url: Self.swatchProxy, resolvingAgainstBaseURL: false)
        else { return nil }
        remote.percentEncodedQuery = url.query(percentEncoded: true)
        guard let remoteURL = remote.url else { return nil }
        return PhotoRequest(remote: remoteURL, file: cache.appendingPathComponent(Self.cacheKey(url.absoluteString)))
    }

    /// The download of one photo into the cache: the one already on its way, else a new one (`isNew`).
    func fetch(_ photo: PhotoRequest) -> (task: Task<Data?, Never>, isNew: Bool) {
        if let going = fetching[photo.file] { return (going, false) }
        let session = session
        let download = Task {
            let data = await Self.photo(photo.remote, file: photo.file, session: session)
            fetching[photo.file] = nil
            return data
        }
        fetching[photo.file] = download
        return (download, true)
    }

    /// A supplier photo: from Caches/swatches, else from the website (and kept). Hosts the website would refuse are 404.
    private func swatch(_ url: URL, _ task: any WKURLSchemeTask) {
        guard let photo = photoRequest(url) else { return answer(task, status: 404) }
        let id = ObjectIdentifier(task)
        running.insert(id)
        Task {
            let download = fetch(photo).task
            var data = await download.value
            // a warm-up called off under it: the page still wants the photo
            if data == nil, download.isCancelled { data = await fetch(photo).task.value }
            guard running.remove(id) != nil else { return }
            if let data {
                status?.swatches += 1
                answer(task, status: 200, type: Self.imageType(data), data: data)
            } else {
                answer(task, status: 404)
            }
        }
    }

    /// The photo's bytes: the kept copy, else the website's (kept for next time). Nil when there is none.
    @concurrent
    private nonisolated static func photo(_ remote: URL, file: URL, session: URLSession) async -> Data? {
        if let kept = try? Data(contentsOf: file), !kept.isEmpty { return kept }
        var request = URLRequest(url: remote, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 20)
        request.setValue("image/*", forHTTPHeaderField: "Accept")
        guard let (data, response) = try? await session.data(for: request),
              (response as? HTTPURLResponse)?.statusCode == 200,
              !data.isEmpty, data.count <= swatchMaxBytes,
              imageType(data) != nil
        else { return nil }
        try? data.write(to: file, options: .atomic)
        return data
    }

    /// The content type of an image by its first bytes (JPEG, PNG, WebP, GIF, AVIF or HEIC), nil for anything else.
    nonisolated static func imageType(_ data: Data) -> String? {
        let b = [UInt8](data.prefix(12))
        guard b.count >= 12 else { return nil }
        if b[0] == 0xFF, b[1] == 0xD8 { return "image/jpeg" }
        if b[0] == 0x89, b[1] == 0x50, b[2] == 0x4E, b[3] == 0x47 { return "image/png" }
        if b[0...3] == [0x52, 0x49, 0x46, 0x46], b[8...11] == [0x57, 0x45, 0x42, 0x50] { return "image/webp" }
        if b[0...2] == [0x47, 0x49, 0x46] { return "image/gif" }
        if b[4...7] == [0x66, 0x74, 0x79, 0x70] {
            let brand = String(decoding: b[8...11], as: UTF8.self)
            return brand.hasPrefix("avi") ? "image/avif" : "image/heic"
        }
        return nil
    }

    /// The cached file's name: the SHA-256 of the full gcplans URL (the size and the photo are both in it).
    nonisolated static func cacheKey(_ url: String) -> String {
        SHA256.hash(data: Data(url.utf8)).map { String(format: "%02x", $0) }.joined()
    }

    private func answer(_ task: any WKURLSchemeTask, status code: Int, type: String? = nil, data: Data = Data()) {
        var headers = ["Content-Length": String(data.count), "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*"]
        if let type { headers["Content-Type"] = type }
        let url = task.request.url ?? PlanPanel.pageURL
        guard let response = HTTPURLResponse(url: url, statusCode: code, httpVersion: "HTTP/1.1", headerFields: headers) else { return }
        task.didReceive(response)
        if !data.isEmpty { task.didReceive(data) }
        task.didFinish()
    }
}

// MARK: - SwiftUI

/// The shared 3D panel, shown here. The one web view moves to the newest PlanPanelView on screen and back
/// to the previous one when that goes away (the full-screen view over the step's own, say).
struct PlanPanelView: UIViewRepresentable {
    var panel: PlanPanel = .shared

    func makeUIView(context: Context) -> PanelHostView {
        let host = PanelHostView()
        host.backgroundColor = PlanPanel.studio
        host.clipsToBounds = true
        host.panel = panel
        panel.attach(to: host)
        return host
    }

    func updateUIView(_ host: PanelHostView, context: Context) {}

    static func dismantleUIView(_ host: PanelHostView, coordinator: ()) {
        host.panel?.detach(from: host)
    }
}

/// Holds the panel's web view for one PlanPanelView.
final class PanelHostView: UIView {
    fileprivate weak var panel: PlanPanel?

    override func didMoveToWindow() {
        super.didMoveToWindow()
        if window != nil { panel?.hostShown(self) }
    }
}

/// Lets one waiter go, once, at the first `open`.
@MainActor
private final class Gate {
    private var waiter: CheckedContinuation<Void, Never>?
    private var opened = false
    var onOpen: (() -> Void)?

    func hold(_ waiter: CheckedContinuation<Void, Never>) {
        if opened { waiter.resume() } else { self.waiter = waiter }
    }

    func open() {
        guard !opened else { return }
        opened = true
        waiter?.resume()
        waiter = nil
        onOpen?()
        onOpen = nil
    }
}

private struct WeakHost {
    weak var view: PanelHostView?
}
