#if DEBUG
import os
import SwiftUI
import UIKit
import WebKit

// Debug builds only. Launch with -panelCheck to open this over the app:
//   1. the pictures a design sends, made while the panel is on no screen: a kitchen in Shinnoki Pure Walnut
//      with brass handles (3D angle and front), its drawings, and a made-up plan page marked and cropped;
//   2. then the live panel with the same kitchen.
// With -killPanel as well, WebKit's page process is killed 3 s after the room shows (as iOS does for
// memory): the panel must come back by itself with the same room, and a picture is taken after it.
// With -panelCover instead: the live panel shows first, a screen is pushed over it (the panel is then on no
// screen, as under the app's next step), the pictures a design sends are made under it, and it is popped: the
// panel must show the room again, not an empty grey box. The angle picture is kept in Documents/panel-check-angle.png.
// The log also counts the photos kept in Caches/swatches before the pictures, after the photo warm-up and after
// the pictures (the same count: the capture scene asked for nothing the warm-up did not fetch).
// With -panelSpoil as well, the first 3D picture comes back spoiled (1 x 1): it must be taken again on a new scene.

extension View {
    /// -panelCheck: the 3D panel check, full screen over whatever the app shows.
    func panelCheck() -> some View {
        fullScreenCover(isPresented: .constant(ProcessInfo.processInfo.arguments.contains("-panelCheck"))) {
            PanelCheckView()
        }
    }
}

struct PanelCheckView: View {
    @State private var pictures: [NamedFile] = []
    @State private var crop: Data?
    @State private var afterRestart: Data?
    @State private var live = false
    @State private var covered = false
    @State private var notes: [String] = []
    private let panel = PlanPanel.shared
    @State private var opened = Date()

    var body: some View {
        // a pushed screen takes the one under it off the window (a full-screen cover may not)
        NavigationStack {
            content
                .toolbar(.hidden, for: .navigationBar)
                .navigationDestination(isPresented: $covered) {
                    Brand.ink.ignoresSafeArea()
                        .overlay { Text("Covering the panel").foregroundStyle(Brand.ivory) }
                        .toolbar(.hidden, for: .navigationBar)
                }
        }
        // on the stack, not the screen under the pushed one (its task would be cancelled)
        .task { await run() }
        .onChange(of: panel.status.ready) { _, ready in note("page \(ready ? "ready" : "loading") at \(String(format: "%.1f s", Date().timeIntervalSince(opened)))") }
    }

    private var content: some View {
        VStack(alignment: .leading, spacing: Space.s) {
            Group {
                if live {
                    PlanPanelView(panel: panel)
                } else {
                    Color(PlanPanel.studio)
                }
            }
            .frame(height: 300)
            .clipShape(RoundedRectangle(cornerRadius: Radius.photo))

            HStack {
                ForEach(["angle", "front", "top"], id: \.self) { view in
                    Button(view.capitalized) { panel.setView(view) }
                        .buttonStyle(.bordered)
                }
            }

            ScrollView(.horizontal) {
                HStack(spacing: Space.s) {
                    ForEach(pictures, id: \.name) { thumb($0.data) }
                    if let crop { thumb(crop) }
                    if let afterRestart { thumb(afterRestart).overlay(alignment: .bottomLeading) { tag("after restart") } }
                }
            }
            .frame(height: 80)

            Text("ready \(panel.status.ready ? "yes" : "no")  ·  restarts \(panel.status.restarts)  ·  photos \(panel.status.swatches)")
                .font(.footnote.monospaced())
                .foregroundStyle(Brand.ivory)
            if let error = panel.status.lastError {
                Text("page: \(error)").font(.caption2.monospaced()).foregroundStyle(Brand.error)
            }
            ForEach(Array(notes.enumerated()), id: \.offset) { _, line in
                Text(line).font(.caption2.monospaced()).foregroundStyle(Brand.stone)
            }
            Spacer(minLength: 0)
        }
        .padding(Space.l)
        .background(Brand.ink.ignoresSafeArea())
    }

    private func thumb(_ data: Data) -> some View {
        Image(uiImage: UIImage(data: data) ?? UIImage())
            .resizable()
            .scaledToFit()
            .frame(height: 76)
            .background(Color.white)
    }

    private func tag(_ text: String) -> some View {
        Text(text).font(.caption2).padding(2).background(Brand.ink.opacity(0.7)).foregroundStyle(Brand.ivory)
    }

    private func note(_ text: String) {
        notes.append(text)
        Logger(subsystem: "com.greencabinetsny.app", category: "panel-check").notice("\(text, privacy: .public)")
    }

    /// The supplier photos kept in Caches/swatches.
    private func keptPhotos() -> Int {
        let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("swatches")
        return (try? FileManager.default.contentsOfDirectory(atPath: caches.path).count) ?? 0
    }

    /// Waits until the condition holds, or the time is up.
    private func until(seconds: Double, _ done: () -> Bool) async throws {
        let end = Date().addingTimeInterval(seconds)
        while !done(), Date() < end { try await Task.sleep(for: .milliseconds(200)) }
    }

    private func run() async {
        let started = opened
        func took() -> String { String(format: "%.1f s", Date().timeIntervalSince(started)) }
        do {
            var kitchen: Area = try PlansEngine.shared.call("makeArea", ["kind": "kitchen"])
            kitchen.sources = [SourceBox(page: 0, box: [240, 180, 720, 820])]
            let materials = Materials(door: .slimShaker, finish: "shinnoki-s4-pure-walnut", counter: "raphael-calacatta-statuario", hardware: .brass)
            let spec = ProjectSpec(areas: [kitchen], materials: materials)

            if ProcessInfo.processInfo.arguments.contains("-panelCover") {
                live = true
                try await panel.show(kitchen, materials)
                note("live room shown at \(took()), in a window: \(panel.webView.window != nil)")
                // no animation: a busy machine can take many seconds to finish a push
                withTransaction(Transaction.quick) { covered = true }
                try await until(seconds: 60) { panel.webView.window == nil }
                note("covered at \(took()), panel in a window: \(panel.webView.window != nil)")
                note("photos kept before the pictures: \(keptPhotos())")
                panel.debugSpoilNextPicture = ProcessInfo.processInfo.arguments.contains("-panelSpoil")
                let rooms = try await panel.roomPictures(spec)
                note("\(panel.debugWarmInfo ?? "no warm-up"); photos kept after the pictures: \(keptPhotos())")
                if !panel.debugSpoiled.isEmpty { note("spoiled: \(panel.debugSpoiled.joined(separator: " | "))") }
                pictures = rooms
                if let angle = rooms.first {
                    let docs = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
                    try angle.data.write(to: docs.appendingPathComponent("panel-check-angle.png"))
                }
                note("3D under the cover \(rooms.map { "\($0.name) \($0.data.count / 1024) KB" }.joined(separator: ", ")) at \(took())")
                note("capture scene: \(panel.debugCaptureInfo ?? "-")")
                withTransaction(Transaction.quick) { covered = false }
                try await until(seconds: 60) { panel.webView.window != nil }
                try await Task.sleep(for: .seconds(1))
                note("uncovered at \(took()): panel in a window \(panel.webView.window != nil), in its host \(panel.webView.superview is PanelHostView)")
                note("live scene: \(await panel.debugInfo() ?? "-")")
                return
            }

            let rooms = try await panel.roomPictures(spec)
            note("3D \(rooms.map { "\($0.name) \($0.data.count / 1024) KB" }.joined(separator: ", ")) at \(took())")
            let drawings = try await panel.drawingPictures(spec)
            note("drawings \(drawings.map(\.name).joined(separator: ", ")) at \(took())")
            let store = PlanFileStore(directory: FileManager.default.temporaryDirectory.appendingPathComponent("panel-check-\(UUID().uuidString)"))
            try store.add(jpegPages: [Self.madeUpPlan()], name: "Check plan.jpg")
            let marked = try await panel.markedPages(spec.areas, store: store)
            note("marked \(marked.map { "\($0.name) \($0.data.count / 1024) KB" }.joined(separator: ", ")) at \(took())")
            if let page = marked.first {
                crop = try await panel.cropArea(jpeg: page.data, box: [240, 180, 720, 820], options: .init(maxSide: 960))
            }
            pictures = rooms + drawings.prefix(1) + marked

            live = true
            try await panel.show(kitchen, materials)
            note("live room shown at \(took())")
            let finish: FinishInfo? = try PlansEngine.shared.call("finish", ["id": materials.finish])
            note(await photoProbe(finish?.image ?? ""))

            if ProcessInfo.processInfo.arguments.contains("-killPanel") {
                try await Task.sleep(for: .seconds(3))
                note("killing the page at \(took())")
                panel.debugKillPage()
                afterRestart = try await panel.capture(width: 800, height: 500, view: "angle")
                note("back after the restart at \(took()) (restarts \(panel.status.restarts))")
            }
        } catch {
            note("FAILED at \(took()): \(error)")
        }
    }

    /// Whether the page can read the supplier photo's pixels, as the 3D view must (render3d's blockSpread reads
    /// them; a tainted photo would make it fall back to a drawn wood grain).
    private func photoProbe(_ url: String) async -> String {
        let body = """
        const img = new Image();
        img.crossOrigin = "anonymous";
        await new Promise((ok, no) => { img.onload = ok; img.onerror = () => no(new Error("the photo did not load")); img.src = "/swatch?w=1024&u=" + encodeURIComponent(u); });
        const c = document.createElement("canvas");
        c.width = 8; c.height = 8;
        const x = c.getContext("2d");
        x.drawImage(img, 0, 0, 8, 8);
        const d = x.getImageData(0, 0, 8, 8).data;
        return "finish photo readable " + img.naturalWidth + "x" + img.naturalHeight + ", first pixel " + d[0] + "," + d[1] + "," + d[2];
        """
        return await withCheckedContinuation { (done: CheckedContinuation<String, Never>) in
            panel.webView.callAsyncJavaScript(body, arguments: ["u": url], in: nil, in: .page) { result in
                switch result {
                case .success(let value): done.resume(returning: value as? String ?? "probe: no answer")
                case .failure(let error): done.resume(returning: "probe failed: \(PanelError(error))")
                }
            }
        }
    }

    /// A plain line drawing standing in for a customer's plan page.
    private static func madeUpPlan() -> Data {
        let size = CGSize(width: 1400, height: 1000)
        let image = UIGraphicsImageRenderer(size: size, format: { let f = UIGraphicsImageRendererFormat(); f.scale = 1; return f }()).image { ctx in
            UIColor.white.setFill()
            ctx.fill(CGRect(origin: .zero, size: size))
            UIColor.black.setStroke()
            let walls = UIBezierPath(rect: CGRect(x: 120, y: 120, width: 1160, height: 760))
            walls.lineWidth = 14
            walls.stroke()
            let inner = UIBezierPath()
            inner.move(to: CGPoint(x: 700, y: 120))
            inner.addLine(to: CGPoint(x: 700, y: 520))
            inner.move(to: CGPoint(x: 300, y: 260))
            inner.addLine(to: CGPoint(x: 1100, y: 260))
            inner.lineWidth = 6
            inner.stroke()
        }
        return image.jpegData(compressionQuality: 0.85) ?? Data()
    }
}

private extension Transaction {
    /// A change shown at once, without its animation.
    static var quick: Transaction {
        var t = Transaction()
        t.disablesAnimations = true
        return t
    }
}
#endif
