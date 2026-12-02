import SwiftUI

@main
struct GreenCabinetsApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate
    @State private var model: AppModel

    init() {
        Appearance.apply()
        let m = AppModel()
        _model = State(initialValue: m)
        #if DEBUG
        // Screenshots and checks only (compiled out of App Store builds):
        //   -tab home|work|plans|materials|contact   open on that tab
        let args = ProcessInfo.processInfo.arguments
        func arg(_ k: String) -> String? { args.firstIndex(of: k).flatMap { $0 + 1 < args.count ? args[$0 + 1] : nil } }
        switch arg("-tab") {
        case "work": m.tab = .work
        case "plans": m.tab = .plans
        case "materials": m.tab = .materials
        case "home": m.tab = .home
        case "contact": m.tab = .contact
        default: break
        }
        //   -panelCheck [-killPanel]         the Price my plans 3D panel check (Plans/UI/PanelCheckView.swift)
        //   -quick text|measure|match|plans       as if picked from the app icon
        if let q = arg("-quick") { QuickActions.pending = q }
        //   -seed                            a sample project (pictures, picks, lengths)
        if args.contains("-seed") {
            var b = ProjectBasket()
            for (name, title) in [("photo-natural-wood-kitchen-marble", "Cabinets in AR"), ("photo-modern-white-kitchen-pendants", "Cabinets in AR"),
                                  ("photo-marble-wood-kitchen-island", "Cabinets in AR")] {
                if let d = UIImage(named: name)?.scaledJPEG(maxSide: 1400) { b.items.append(Attachment(kind: .ar, title: title, jpeg: d)) }
            }
            b.picks = ["Shinnoki Ivory Oak (S4 IVORY OAK)", "Tafisa Cream Puff (TFL: M2034)", "Egger Natural Davos Oak (H3331 ST10)",
                       "Painted: Greige", "Look: Natural oak with a marble backsplash"]
            b.picks = b.picks.map { line in Panel.all.first { line.hasPrefix("\($0.brand) \($0.name) (") }?.requestLine ?? line }
            m.basket = b
        }
        #endif
    }

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(model)
                .preferredColorScheme(.dark)
                .tint(Brand.brass)
                #if DEBUG
                // -panelCheck: the 3D panel check over the app (-killPanel: WebKit restarts it after 3 s)
                .panelCheck()
                #endif
        }
    }
}

/// Five tabs: Home, our work, Price my plans (the builder), the materials, and
/// Contact, which sends a message with the colors and pictures collected. Each tab keeps its own navigation.
struct RootView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        @Bindable var model = model
        TabView(selection: $model.tab) {
            HomeView()
                .tabItem { Label("Home", systemImage: "house") }
                .tag(AppTab.home)
            WorkView()
                .tabItem { Label("Our work", systemImage: "photo.on.rectangle.angled") }
                .tag(AppTab.work)
            PriceMyPlansView()
                .tabItem { Label("Price my plans", systemImage: "doc.text.magnifyingglass") }
                .tag(AppTab.plans)
            MaterialsView()
                .tabItem { Label("Materials", systemImage: "square.stack.3d.up") }
                .tag(AppTab.materials)
            ContactView()
                .tabItem { Label("Contact", systemImage: "paperplane") }
                .tag(AppTab.contact)
        }
        .minimizesTabBarOnScroll()
        .sensoryFeedback(.selection, trigger: model.tab)
        .overlay(alignment: .top) {
            if let toast = model.toast {
                ToastView(text: toast)
                    .padding(.top, Space.s)
                    // In from the top, out a little faster as a fade
                    .transition(reduceMotion ? .opacity : .asymmetric(insertion: .move(edge: .top).combined(with: .opacity),
                                                                      removal: .opacity.animation(.easeOut(duration: 0.18))))
                    .onTapGesture { model.toast = nil }
                    .accessibilityAddTraits(.updatesFrequently)
            }
        }
        .animation(Motion.ui(reduceMotion), value: model.toast)
        .background(Brand.ink.ignoresSafeArea())
        // The Price my plans draft is kept whenever the app leaves the screen
        .onChange(of: scenePhase) { _, phase in if phase == .background { model.flow.save() } }
        .sheet(isPresented: $model.showColorMatch) { ColorMatchView() }
        .task {
            SwatchImages.shared.warmAR()
            await QuickActions.attach(model)
        }
    }
}
