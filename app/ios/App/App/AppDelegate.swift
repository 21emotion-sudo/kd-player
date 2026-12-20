import UIKit
import Capacitor

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        // Override point for customization after application launch.
        return true
    }

    func applicationWillResignActive(_ application: UIApplication) {
        // Sent when the application is about to move from active to inactive state. This can occur for certain types of temporary interruptions (such as an incoming phone call or SMS message) or when the user quits the application and it begins the transition to the background state.
        // Use this method to pause ongoing tasks, disable timers, and invalidate graphics rendering callbacks. Games should use this method to pause the game.
    }

    func applicationDidEnterBackground(_ application: UIApplication) {
        // Use this method to release shared resources, save user data, invalidate timers, and store enough application state information to restore your application to its current state in case it is terminated later.
        // If your application supports background execution, this method is called instead of applicationWillTerminate: when the user quits.
    }

    func applicationWillEnterForeground(_ application: UIApplication) {
        // Called as part of the transition from the background to the active state; here you can undo many of the changes made on entering the background.
    }

    func applicationDidBecomeActive(_ application: UIApplication) {
        // Restart any tasks that were paused (or not yet started) while the application was inactive. If the application was previously in the background, optionally refresh the user interface.
    }

    func applicationWillTerminate(_ application: UIApplication) {
        // Called when the application is about to terminate. Save data if appropriate. See also applicationDidEnterBackground:.
    }

    func application(_ application: UIApplication,
                     configurationForConnecting connectingSceneSession: UISceneSession,
                     options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let config = UISceneConfiguration(name: "Default Configuration",
                                          sessionRole: connectingSceneSession.role)
        config.delegateClass = SceneDelegate.self
        return config
    }
}

// MARK: - 앱 실시간 갱신 (native/live.js · Android LiveLayer.java 와 짝)
// Library/live/ 아래: next(JS 가 다 받은 새 판 id, "-" = 앱에 든 판으로) · active(지금 판) · trial(시험 중) · bad(되돌린 판)
// 페이지(index.html)를 열 때마다 next → active 반영, 시험 중인 판이 두 번 확인 없이 열리면 앱에 든 판으로 되돌림.
// 파일 요청마다 Library/live/<active>/<경로> 가 있으면 그 파일, 없으면 앱에 든 파일.
enum LiveLayer {
    static var root: URL {
        return FileManager.default.urls(for: .libraryDirectory, in: .userDomainMask)[0].appendingPathComponent("live")
    }

    static func read(_ u: URL) -> String {
        return (try? String(contentsOf: u, encoding: .utf8))?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    }

    static func write(_ u: URL, _ s: String) {
        try? s.write(to: u, atomically: true, encoding: .utf8)
    }

    static func okId(_ s: String) -> Bool {
        return !s.isEmpty && s.count <= 80 && s.range(of: "^[A-Za-z0-9._-]+$", options: .regularExpression) != nil
    }

    static func isDir(_ u: URL) -> Bool {
        var d: ObjCBool = false
        return FileManager.default.fileExists(atPath: u.path, isDirectory: &d) && d.boolValue
    }

    static func prepare() -> String? {
        let fm = FileManager.default
        let r = root
        guard isDir(r) else { return nil }
        let next = r.appendingPathComponent("next"), active = r.appendingPathComponent("active")
        let trial = r.appendingPathComponent("trial"), bad = r.appendingPathComponent("bad")
        if fm.fileExists(atPath: next.path) {
            let id = read(next)
            try? fm.removeItem(at: next)
            if id == "-" {
                try? fm.removeItem(at: active)
                try? fm.removeItem(at: trial)
            } else if okId(id) && isDir(r.appendingPathComponent(id)) {
                write(active, id)
                write(trial, "0")
            }
        } else if fm.fileExists(atPath: trial.path) {
            let n = Int(read(trial)) ?? 9
            if n >= 1 {
                let id = read(active), old = read(bad)
                write(bad, old.isEmpty ? id : old + "\n" + id)
                try? fm.removeItem(at: active)
                try? fm.removeItem(at: trial)
            } else {
                write(trial, String(n + 1))
            }
        }
        let id = read(active)
        guard okId(id) else { return nil }
        let d = r.appendingPathComponent(id)
        return isDir(d) ? d.path : nil
    }
}

final class LiveRouter: Router {
    var basePath: String = ""
    private var liveDir: String?

    func route(for path: String) -> String {
        let page = URL(fileURLWithPath: path).pathExtension.isEmpty
        let p = page ? "/index.html" : path
        if p == "/index.html" { liveDir = LiveLayer.prepare() }
        if let d = liveDir, !p.contains(".."), !p.hasPrefix("/."), FileManager.default.fileExists(atPath: d + p) {
            return d + p
        }
        return basePath + p
    }
}

class MainViewController: CAPBridgeViewController {
    override func router() -> Router {
        return LiveRouter()
    }
}
