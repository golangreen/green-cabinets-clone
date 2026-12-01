import UIKit

/// Long-press the app icon: Text us, Measure a wall, Price my plans.
@MainActor
enum QuickActions {
    static weak var model: AppModel?
    /// An action picked before the first screen was up (the app wasn't running)
    static var pending: String?

    static func run(_ type: String) {
        guard let model else { pending = type; return }
        switch type {
        case "text":
            model.textUs()
        case "measure":
            // The Price my plans tab opens the camera measure (Check step; Plans step when no rooms yet)
            model.openPlans()
            model.flow.goTo(model.flow.spec.areas.isEmpty ? .plans : .check)
            model.pendingMeasure = true
        case "plans", "quote":
            model.openPlans()
        case "match":
            model.showColorMatch = true
        default:
            break
        }
    }

    /// Called once the first screen is up.
    static func attach(_ m: AppModel) async {
        model = m
        guard let p = pending else { return }
        pending = nil
        // Messages and the camera present over the window, so let it settle first
        try? await Task.sleep(for: .milliseconds(450))
        run(p)
    }
}

final class AppDelegate: NSObject, UIApplicationDelegate {
    func application(_ application: UIApplication, configurationForConnecting session: UISceneSession,
                     options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        if let item = options.shortcutItem { QuickActions.pending = item.type }
        let c = UISceneConfiguration(name: nil, sessionRole: session.role)
        c.delegateClass = SceneDelegate.self
        return c
    }

    /// Phones stay upright. A big screen turns every way: the iPad, and the iPhone Duo's
    /// inner screen when it is open (Info.plist lists all four so the Duo can rotate;
    /// this narrows it back to upright on every phone-sized screen, the closed Duo too).
    func application(_ application: UIApplication, supportedInterfaceOrientationsFor window: UIWindow?) -> UIInterfaceOrientationMask {
        BigScreen.isBig(window?.windowScene) ? .all : .portrait
    }
}

enum BigScreen {
    /// Shortest side of a phone screen is 440 pt or less; the open Duo and every iPad are far wider.
    static func isBig(_ scene: UIWindowScene?) -> Bool {
        if UIDevice.current.userInterfaceIdiom == .pad { return true }
        guard let screen = scene?.screen else { return false }
        return min(screen.bounds.width, screen.bounds.height) >= 600
    }
}

final class SceneDelegate: NSObject, UIWindowSceneDelegate {
    func windowScene(_ windowScene: UIWindowScene, performActionFor shortcutItem: UIApplicationShortcutItem,
                     completionHandler: @escaping (Bool) -> Void) {
        QuickActions.run(shortcutItem.type)
        completionHandler(true)
    }

    /// Opening or closing the Duo moves the app to the other screen: ask again which ways it may turn.
    @available(iOS 26.0, *)
    func windowScene(_ windowScene: UIWindowScene, didUpdateEffectiveGeometry previousEffectiveGeometry: UIWindowScene.Geometry) {
        for w in windowScene.windows { w.rootViewController?.setNeedsUpdateOfSupportedInterfaceOrientations() }
    }
}
