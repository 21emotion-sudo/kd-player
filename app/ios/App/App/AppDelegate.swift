import UIKit
import Capacitor
import CryptoKit
import Security
import LocalAuthentication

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

    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(VaultKeyPlugin())   // 비밀 자료함 보안 칩 열쇠 (native/vaultkey.js) – 1.0.7
        bridge?.registerPluginInstance(VaultBioPlugin())   // 비밀 자료함 지문·얼굴 열쇠 (KDP_VKEY.bio) – 1.0.8
    }
}

/**
 비밀 자료함 – 방 열쇠를 Secure Enclave 열쇠로 한 번 더 잠그기 (1.0.7 · 자료함 1.9.0) ※ Mac 에서 아직 빌드·시험 안 함
 - 방마다 Secure Enclave P-256 열쇠 (태그 com.airportdiaries.app.vk.<id>) · 꺼낼 수 없음
 - kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly → 이 기기에서만 · iCloud 동기화·백업 제외
 - 감싸기: ECIES (eciesEncryptionCofactorVariableIVX963SHA256AESGCM) · 잠긴 값 = base64( 1바이트 판 번호 1 | ECIES 결과 )
 - 앱을 지워도 키체인이 남을 수 있음 → 새로 설치한 첫 실행 때 옛 열쇠 모두 지움 (UserDefaults 는 앱과 함께 지워짐)
 - 열쇠 값·내용은 기록하지 않음. 브리지는 앱 화면에서만 열림.
 */
@objc(VaultKeyPlugin)
public class VaultKeyPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "VaultKeyPlugin"
    public let jsName = "VaultKey"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "available", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "make", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "wrap", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "unwrap", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "drop", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "list", returnType: CAPPluginReturnPromise)
    ]
    static let pfx = "com.airportdiaries.app.vk."
    static let alg = SecKeyAlgorithm.eciesEncryptionCofactorVariableIVX963SHA256AESGCM
    static let ver: UInt8 = 1

    override public func load() {
        let d = UserDefaults.standard
        if !d.bool(forKey: "mnm.vk.installed") {
            for id in VaultKeyPlugin.ids() { VaultKeyPlugin.del(id) }
            d.set(true, forKey: "mnm.vk.installed")
        }
    }

    static func validId(_ call: CAPPluginCall) -> String? {
        guard let s = call.getString("id"), s.range(of: "^[A-Za-z0-9]{1,40}$", options: .regularExpression) != nil else { return nil }
        return s
    }
    static func tag(_ id: String) -> Data { return Data((pfx + id).utf8) }

    static func priv(_ id: String) -> SecKey? {
        let q: [String: Any] = [
            kSecClass as String: kSecClassKey,
            kSecAttrApplicationTag as String: tag(id),
            kSecAttrKeyType as String: kSecAttrKeyTypeECSECPrimeRandom,
            kSecReturnRef as String: true
        ]
        var item: CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary, &item) == errSecSuccess, let it = item else { return nil }
        return (it as! SecKey)
    }

    static func del(_ id: String) {
        let q: [String: Any] = [kSecClass as String: kSecClassKey, kSecAttrApplicationTag as String: tag(id)]
        SecItemDelete(q as CFDictionary)
    }

    static func ids() -> [String] {
        let q: [String: Any] = [
            kSecClass as String: kSecClassKey,
            kSecAttrKeyType as String: kSecAttrKeyTypeECSECPrimeRandom,
            kSecReturnAttributes as String: true,
            kSecMatchLimit as String: kSecMatchLimitAll
        ]
        var items: CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary, &items) == errSecSuccess, let arr = items as? [[String: Any]] else { return [] }
        var out: [String] = []
        for a in arr {
            if let t = a[kSecAttrApplicationTag as String] as? Data, let s = String(data: t, encoding: .utf8), s.hasPrefix(pfx) {
                let id = String(s.dropFirst(pfx.count)); if !out.contains(id) { out.append(id) }
            }
        }
        return out
    }

    @objc func available(_ call: CAPPluginCall) {
        call.resolve(["value": SecureEnclave.isAvailable, "strongBox": SecureEnclave.isAvailable])
    }

    @objc func make(_ call: CAPPluginCall) {
        guard let id = VaultKeyPlugin.validId(call) else { call.reject("bad id", "BAD_ID"); return }
        if VaultKeyPlugin.priv(id) != nil { call.resolve(["existed": true, "strongBox": true]); return }
        guard SecureEnclave.isAvailable else { call.reject("no secure enclave", "MAKE_FAILED"); return }
        var err: Unmanaged<CFError>?
        guard let ac = SecAccessControlCreateWithFlags(nil, kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly, .privateKeyUsage, &err) else {
            call.reject("make failed", "MAKE_FAILED"); return
        }
        let attrs: [String: Any] = [
            kSecAttrKeyType as String: kSecAttrKeyTypeECSECPrimeRandom,
            kSecAttrKeySizeInBits as String: 256,
            kSecAttrTokenID as String: kSecAttrTokenIDSecureEnclave,
            kSecPrivateKeyAttrs as String: [
                kSecAttrIsPermanent as String: true,
                kSecAttrApplicationTag as String: VaultKeyPlugin.tag(id),
                kSecAttrAccessControl as String: ac
            ]
        ]
        guard SecKeyCreateRandomKey(attrs as CFDictionary, &err) != nil else { call.reject("make failed", "MAKE_FAILED"); return }
        call.resolve(["existed": false, "strongBox": true])
    }

    @objc func wrap(_ call: CAPPluginCall) {
        guard let id = VaultKeyPlugin.validId(call) else { call.reject("bad id", "BAD_ID"); return }
        guard let b = call.getString("data"), let plain = Data(base64Encoded: b), plain.count == 32 else { call.reject("data must be 32 bytes", "BAD_DATA"); return }
        guard let k = VaultKeyPlugin.priv(id), let pub = SecKeyCopyPublicKey(k) else { call.reject("no key", "NO_KEY"); return }
        var err: Unmanaged<CFError>?
        guard let ct = SecKeyCreateEncryptedData(pub, VaultKeyPlugin.alg, plain as CFData, &err) as Data? else { call.reject("wrap failed", "WRAP_FAILED"); return }
        var out = Data([VaultKeyPlugin.ver]); out.append(ct)
        call.resolve(["value": out.base64EncodedString()])
    }

    @objc func unwrap(_ call: CAPPluginCall) {
        guard let id = VaultKeyPlugin.validId(call) else { call.reject("bad id", "BAD_ID"); return }
        guard let b = call.getString("data"), let inp = Data(base64Encoded: b), inp.count > 1, inp.first == VaultKeyPlugin.ver else { call.reject("bad data", "BAD_DATA"); return }
        guard let k = VaultKeyPlugin.priv(id) else { call.reject("no key", "NO_KEY"); return }
        var err: Unmanaged<CFError>?
        guard let pt = SecKeyCreateDecryptedData(k, VaultKeyPlugin.alg, inp.dropFirst() as CFData, &err) as Data? else { call.reject("unwrap failed", "UNWRAP_FAILED"); return }
        call.resolve(["value": pt.base64EncodedString()])
    }

    @objc func drop(_ call: CAPPluginCall) {
        guard let id = VaultKeyPlugin.validId(call) else { call.reject("bad id", "BAD_ID"); return }
        VaultKeyPlugin.del(id)
        call.resolve()
    }

    @objc func list(_ call: CAPPluginCall) {
        call.resolve(["ids": VaultKeyPlugin.ids()])
    }
}


/**
 비밀 자료함 – 얼굴(Face ID)·지문(Touch ID)이 있어야만 풀리는 Secure Enclave 열쇠 (1.0.8) ※ Mac 에서 아직 빌드·시험 안 함
 - 접근 조건 [.privateKeyUsage, .biometryCurrentSet] + kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly
   → 열쇠 자체가 생체 확인 없이는 쓰이지 않음 · 기기 암호로 대신 안 풀림 · 얼굴·지문이 새로 등록되면 열쇠 무효(NO_KEY)
 - 풀 때마다 새 LAContext 로 확인 (다시 쓰기 0초) · '암호 입력' 대체 단추 숨김
 - 잠그기(wrap)는 공개 열쇠로 해서 창이 뜨지 않음 · 태그 com.airportdiaries.app.bk.<id> (VaultKey 와 따로)
 - 잠긴 값 = base64( 판 번호 2 | ECIES 결과 )
 */
@objc(VaultBioPlugin)
public class VaultBioPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "VaultBioPlugin"
    public let jsName = "VaultBio"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "available", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "make", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "wrap", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "unwrap", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "drop", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "list", returnType: CAPPluginReturnPromise)
    ]
    static let pfx = "com.airportdiaries.app.bk."
    static let alg = SecKeyAlgorithm.eciesEncryptionCofactorVariableIVX963SHA256AESGCM
    static let ver: UInt8 = 2

    override public func load() {
        let d = UserDefaults.standard
        if !d.bool(forKey: "mnm.bk.installed") {
            for id in VaultBioPlugin.ids() { VaultBioPlugin.del(id) }
            d.set(true, forKey: "mnm.bk.installed")
        }
    }

    static func validId(_ call: CAPPluginCall) -> String? {
        guard let s = call.getString("id"), s.range(of: "^mnb[0-9a-fA-F]{32}$", options: .regularExpression) != nil else { return nil }
        return s
    }
    static func tag(_ id: String) -> Data { return Data((pfx + id).utf8) }
    static func title(_ call: CAPPluginCall) -> String {
        let t = call.getObject("opts")?["title"] as? String ?? ""
        return t.isEmpty ? "공부방을 열려면 확인해 주세요" : t
    }

    static func priv(_ id: String, _ ctx: LAContext?) -> SecKey? {
        var q: [String: Any] = [
            kSecClass as String: kSecClassKey,
            kSecAttrApplicationTag as String: tag(id),
            kSecAttrKeyType as String: kSecAttrKeyTypeECSECPrimeRandom,
            kSecReturnRef as String: true
        ]
        if let c = ctx { q[kSecUseAuthenticationContext as String] = c }
        var item: CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary, &item) == errSecSuccess, let it = item else { return nil }
        return (it as! SecKey)
    }

    static func del(_ id: String) {
        SecItemDelete([kSecClass as String: kSecClassKey, kSecAttrApplicationTag as String: tag(id)] as CFDictionary)
    }

    static func ids() -> [String] {
        let q: [String: Any] = [
            kSecClass as String: kSecClassKey,
            kSecAttrKeyType as String: kSecAttrKeyTypeECSECPrimeRandom,
            kSecReturnAttributes as String: true,
            kSecMatchLimit as String: kSecMatchLimitAll
        ]
        var items: CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary, &items) == errSecSuccess, let arr = items as? [[String: Any]] else { return [] }
        var out: [String] = []
        for a in arr {
            if let t = a[kSecAttrApplicationTag as String] as? Data, let s = String(data: t, encoding: .utf8), s.hasPrefix(pfx) {
                let id = String(s.dropFirst(pfx.count)); if !out.contains(id) { out.append(id) }
            }
        }
        return out
    }

    static func why() -> String {
        let c = LAContext(); var e: NSError?
        if c.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: &e) { return "" }
        switch LAError.Code(rawValue: e?.code ?? 0) {
        case .biometryNotEnrolled?: return "NONE_ENROLLED"
        case .biometryNotAvailable?: return "NO_HARDWARE"
        case .biometryLockout?: return "LOCKED"
        default: return "OTHER"
        }
    }

    @objc func available(_ call: CAPPluginCall) {
        let w = VaultBioPlugin.why()
        call.resolve(["ok": w.isEmpty && SecureEnclave.isAvailable, "why": SecureEnclave.isAvailable ? w : "NO_HARDWARE"])
    }

    @objc func make(_ call: CAPPluginCall) {
        guard let id = VaultBioPlugin.validId(call) else { call.reject("bad id", "BAD_ID"); return }
        if VaultBioPlugin.priv(id, nil) != nil { call.resolve(["existed": true]); return }
        let w = VaultBioPlugin.why()
        if !w.isEmpty { call.reject("biometric not available", w == "NONE_ENROLLED" ? "NONE_ENROLLED" : "NO_HARDWARE"); return }
        var err: Unmanaged<CFError>?
        guard let ac = SecAccessControlCreateWithFlags(nil, kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly, [.privateKeyUsage, .biometryCurrentSet], &err) else {
            call.reject("make failed", "MAKE_FAILED"); return
        }
        let attrs: [String: Any] = [
            kSecAttrKeyType as String: kSecAttrKeyTypeECSECPrimeRandom,
            kSecAttrKeySizeInBits as String: 256,
            kSecAttrTokenID as String: kSecAttrTokenIDSecureEnclave,
            kSecPrivateKeyAttrs as String: [
                kSecAttrIsPermanent as String: true,
                kSecAttrApplicationTag as String: VaultBioPlugin.tag(id),
                kSecAttrAccessControl as String: ac
            ]
        ]
        guard SecKeyCreateRandomKey(attrs as CFDictionary, &err) != nil else { call.reject("make failed", "MAKE_FAILED"); return }
        call.resolve(["existed": false])
    }

    @objc func wrap(_ call: CAPPluginCall) {
        guard let id = VaultBioPlugin.validId(call) else { call.reject("bad id", "BAD_ID"); return }
        guard let b = call.getString("data"), let plain = Data(base64Encoded: b), plain.count == 32 else { call.reject("data must be 32 bytes", "BAD_DATA"); return }
        guard let k = VaultBioPlugin.priv(id, nil), let pub = SecKeyCopyPublicKey(k) else { call.reject("no key", "NO_KEY"); return }
        var err: Unmanaged<CFError>?
        guard let ct = SecKeyCreateEncryptedData(pub, VaultBioPlugin.alg, plain as CFData, &err) as Data? else { call.reject("wrap failed", "BIO_FAILED"); return }
        var out = Data([VaultBioPlugin.ver]); out.append(ct)
        call.resolve(["value": out.base64EncodedString()])
    }

    @objc func unwrap(_ call: CAPPluginCall) {
        guard let id = VaultBioPlugin.validId(call) else { call.reject("bad id", "BAD_ID"); return }
        guard let b = call.getString("data"), let inp = Data(base64Encoded: b), inp.count > 1, inp.first == VaultBioPlugin.ver else { call.reject("bad data", "BAD_DATA"); return }
        guard VaultBioPlugin.priv(id, nil) != nil else { call.reject("no key", "NO_KEY"); return }
        let ctx = LAContext()
        ctx.localizedFallbackTitle = ""            // '암호 입력' 단추 숨김
        ctx.touchIDAuthenticationAllowableReuseDuration = 0
        ctx.evaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, localizedReason: VaultBioPlugin.title(call)) { ok, e in
            if !ok {
                switch LAError.Code(rawValue: (e as NSError?)?.code ?? 0) {
                case .userCancel?, .appCancel?, .systemCancel?, .userFallback?: call.reject("canceled", "CANCELED")
                case .biometryLockout?: call.reject("locked", "BIO_LOCKED")
                default: call.reject("biometric failed", "BIO_FAILED")
                }
                return
            }
            guard let k = VaultBioPlugin.priv(id, ctx) else { call.reject("no key", "NO_KEY"); return }
            var err: Unmanaged<CFError>?
            if let pt = SecKeyCreateDecryptedData(k, VaultBioPlugin.alg, inp.dropFirst() as CFData, &err) as Data? {
                call.resolve(["value": pt.base64EncodedString()])
            } else {
                // 얼굴·지문이 새로 등록되면(biometryCurrentSet) 열쇠를 쓸 수 없음 → 지우고 NO_KEY
                let code = (err?.takeRetainedValue() as Error? as NSError?)?.code ?? 0
                if code == Int(errSecItemNotFound) || code == Int(errSecAuthFailed) || code == -25293 { VaultBioPlugin.del(id); call.reject("key invalidated", "NO_KEY") }
                else { call.reject("unwrap failed", "BIO_FAILED") }
            }
        }
    }

    @objc func drop(_ call: CAPPluginCall) {
        guard let id = VaultBioPlugin.validId(call) else { call.reject("bad id", "BAD_ID"); return }
        VaultBioPlugin.del(id)
        call.resolve()
    }

    @objc func list(_ call: CAPPluginCall) {
        call.resolve(["ids": VaultBioPlugin.ids()])
    }
}
