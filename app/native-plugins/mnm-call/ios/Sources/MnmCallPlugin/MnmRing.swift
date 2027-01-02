import Foundation
import AVFoundation
import CallKit
import PushKit
import UIKit
import Security

/// 아이폰의 진짜 전화 화면: 애플 전화 알림(PushKit) → CallKit. 잠긴 화면 · 꺼진 앱에서도 바로 뜸
/// · 알림에는 전화인지 · 시각 · 한 번만 쓰는 번호표만 옴. 이름은 휴대폰이 번호표로 서버에 물어 채움 (보안 대화방은 이름 없음)
/// · 받기 → 번호표를 ans() 로 웹에 넘김 (안드로이드와 같은 약속). 웹은 번호표가 그 전화의 것일 때만 바로 받음
/// · 전화 알림을 받으면 꼭 CallKit 에 알려야 함(애플 규칙) → 울리면 안 되는 것도 알린 뒤 바로 끝냄
/// · 통화 기록(최근 통화)에는 남기지 않음
@objc(MnmRing)
public final class MnmRing: NSObject, PKPushRegistryDelegate, CXProviderDelegate {
    public static let shared = MnmRing()
    public static let warm = Notification.Name("MnmRingWarm")   // 앱이 화면 없이 깨어남 → AppDelegate 가 웹 화면을 미리 만듦

    public static let signedOut = Notification.Name("MnmSignedOut")   // MnmCall.off() → AppDelegate 가 공유로 받아 둔 것을 지움

    private final class Ring { let uuid = UUID(), id: String; var answered = false, begun = false, alive = MnmRingRule.Alive(); init(_ id: String) { self.id = id } }
    private var reg: PKPushRegistry?, cur: Ring?, tick: Timer?, ticks = 0
    private(set) var token = ""
    private var ansAt: Double = 0, ansId = ""
    weak var plugin: MnmCallPlugin?

    private lazy var provider: CXProvider = {
        let c = CXProviderConfiguration()
        c.supportsVideo = false; c.maximumCallGroups = 1; c.maximumCallsPerCallGroup = 1
        c.supportedHandleTypes = [.generic]; c.includesCallsInRecents = false
        let p = CXProvider(configuration: c); p.setDelegate(self, queue: nil); return p
    }()
    private let net: URLSession = {
        let c = URLSessionConfiguration.ephemeral; c.timeoutIntervalForRequest = 4; c.httpShouldSetCookies = false; c.urlCache = nil; return URLSession(configuration: c)
    }()

    /// 앱이 켜지자마자 부름 (화면이 없어도). 전화 벨을 켠 적이 없으면 아무것도 안 함
    @objc public static func boot() { if UserDefaults.standard.bool(forKey: "mnm.voip") { shared.on() } }

    func on() {
        UserDefaults.standard.set(true, forKey: "mnm.voip")
        if reg != nil { return }
        _ = provider
        let r = PKPushRegistry(queue: .main); r.delegate = self; r.desiredPushTypes = [.voIP]; reg = r
        if let t = r.pushToken(for: .voIP) { token = MnmRing.hex(t) }
    }

    func off() {
        UserDefaults.standard.set(false, forKey: "mnm.voip")
        reg?.desiredPushTypes = []; reg = nil; token = ""; ansAt = 0; ansId = ""; MnmRing.save(nil); close(.failed)
    }

    private static func hex(_ d: Data) -> String { d.map { String(format: "%02x", $0) }.joined() }

    // MARK: 전화 알림
    public func pushRegistry(_ r: PKPushRegistry, didUpdate c: PKPushCredentials, for type: PKPushType) { token = MnmRing.hex(c.token) }
    public func pushRegistry(_ r: PKPushRegistry, didInvalidatePushTokenFor type: PKPushType) { token = "" }

    public func pushRegistry(_ r: PKPushRegistry, didReceiveIncomingPushWith p: PKPushPayload, for type: PKPushType, completion: @escaping () -> Void) {
        let id = MnmRingRule.callId(p.dictionaryPayload, now: Date().timeIntervalSince1970 * 1000)
        let n = Ring(id ?? ""), up = CXCallUpdate()
        up.remoteHandle = CXHandle(type: .generic, value: "말앤말"); up.localizedCallerName = MnmRingRule.plain
        up.hasVideo = false; up.supportsHolding = false; up.supportsGrouping = false; up.supportsUngrouping = false; up.supportsDTMF = false
        // 울리지 않을 것: 잘못되거나 늦은 알림 · 이미 통화(벨) 중 · 말앤말 화면을 보고 있어 웹이 직접 울리는 중
        let busy = cur != nil || plugin?.inCall == true, seen = plugin?.web == true && UIApplication.shared.applicationState == .active
        let ring = id != nil && !busy && !seen
        if ring { cur = n }
        if busy, let id = id, id != cur?.id { ask("PUT", id) { _, _ in } }   // 건 쪽에 '다른 통화 중'
        provider.reportNewIncomingCall(with: n.uuid, update: up) { err in
            DispatchQueue.main.async {
                if !ring { self.provider.reportCall(with: n.uuid, endedAt: nil, reason: seen ? .answeredElsewhere : .unanswered) }
                else if err != nil { if self.cur === n { self.clear() } }   // 집중 모드 등으로 아이폰이 막음
                else { self.started(n) }
                completion()
            }
        }
    }

    private func started(_ n: Ring) {
        guard cur === n else { return }
        NotificationCenter.default.post(name: MnmRing.warm, object: nil)   // 받기 전에 미리 연결을 준비
        plugin?.ringIn(n.id)
        ask("GET", n.id) { code, d in
            guard self.cur === n, code == 200, let d = d, let j = try? JSONSerialization.jsonObject(with: d) as? [String: Any] else { return }
            let u = CXCallUpdate(); u.localizedCallerName = MnmRingRule.title(j); self.provider.reportCall(with: n.uuid, updated: u)
        }
        ticks = 0; tick?.invalidate()
        tick = Timer.scheduledTimer(withTimeInterval: 0.5, repeats: true) { _ in self.step(n) }
    }

    /// 0.5초마다: 뒤에 있는 웹이 잠들지 않게 부르고, 상대가 먼저 끊었는지 · 너무 오래됐는지 봄
    private func step(_ n: Ring) {
        guard cur === n else { return }
        ticks += 1; plugin?.poke()
        if n.begun { return }
        if n.answered { if ticks > 90 { close(.failed); plugin?.hang() }; return }   // 받았는데 45초 동안 통화가 시작되지 않음
        if ticks > 100 { close(.unanswered); return }
        if ticks % 4 == 0 { ask("PUT", n.id, up: true) { code, _ in if self.cur === n, !n.answered, n.alive.ended(code) { self.close(.remoteEnded) } } }
    }

    private func clear() { tick?.invalidate(); tick = nil; cur = nil }
    private func close(_ why: CXCallEndedReason) { guard let n = cur else { return }; clear(); provider.reportCall(with: n.uuid, endedAt: nil, reason: why) }

    // MARK: 웹이 부름
    /// 받기를 누른 때와 번호표. 한 번 읽으면 지움
    func takeAns() -> (Double, String) { let r = (ansAt, ansId); ansAt = 0; ansId = ""; return r }
    /// 통화 시작. 전화 화면에서 받은 통화면 true (소리 길은 아이폰이 엶)
    func begin() -> Bool { guard let n = cur else { return false }; if n.answered { n.begun = true; return true }; close(.answeredElsewhere); return false }   // 벨 중에 앱 화면에서 받음
    func end() { close(.remoteEnded) }

    // MARK: 전화 화면의 단추
    public func providerDidReset(_ p: CXProvider) { clear(); plugin?.hang() }

    public func provider(_ p: CXProvider, perform a: CXAnswerCallAction) {
        guard let n = cur, n.uuid == a.callUUID else { a.fail(); return }
        n.answered = true; ticks = 0; ansAt = Date().timeIntervalSince1970 * 1000; ansId = n.id
        let s = AVAudioSession.sharedInstance(); try? s.setCategory(.playAndRecord, mode: .voiceChat, options: [.allowBluetooth, .allowBluetoothA2DP])
        a.fulfill()
        if let w = plugin { w.ringTapped() } else { MnmCallPlugin.pendingCall = true }
    }

    public func provider(_ p: CXProvider, perform a: CXEndCallAction) {
        guard let n = cur, n.uuid == a.callUUID else { a.fulfill(); return }
        clear(); if !n.answered { ask("POST", n.id) { _, _ in } } else { ansAt = 0; ansId = "" }
        a.fulfill(); plugin?.hang()
    }

    /// 아직 웹과 이어지지 않음: 꺼진 것처럼 보이는데 소리가 나가면 안 되므로 '소리 끔'은 눌리지 않게 함
    public func provider(_ p: CXProvider, perform a: CXSetMutedCallAction) { a.fail() }
    public func provider(_ p: CXProvider, didActivate s: AVAudioSession) { plugin?.audio(true) }
    public func provider(_ p: CXProvider, didDeactivate s: AVAudioSession) { plugin?.audio(false) }

    // MARK: 서버에 묻기 (이름 · 거절 · 아직 울리는지)
    private func ask(_ method: String, _ id: String, up: Bool = false, _ done: @escaping (Int, Data?) -> Void) {
        guard let c = MnmRing.load(), let u = MnmRingRule.url(c.u, id, up: up) else { return }
        var q = URLRequest(url: u); q.httpMethod = method; q.setValue("Bearer " + c.k, forHTTPHeaderField: "authorization")
        net.dataTask(with: q) { d, r, _ in let code = (r as? HTTPURLResponse)?.statusCode ?? 0; DispatchQueue.main.async { done(code, d) } }.resume()
    }

    func config(_ url: String, _ tok: String) -> Bool {
        guard MnmRingRule.url(url, String(repeating: "a", count: 32)) != nil, tok.count == 43 else { return false }
        MnmRing.save(["u": url, "k": tok]); return true
    }

    /// 이 기기에서만 · 켠 뒤 한 번 잠금을 풀었으면 잠긴 동안에도 읽음
    private static let kc: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "mnm.ring", kSecAttrAccount as String: "cfg"]
    private static func save(_ v: [String: String]?) {
        SecItemDelete(kc as CFDictionary); guard let v = v, let d = try? JSONEncoder().encode(v) else { return }
        var q = kc; q[kSecValueData as String] = d; q[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly; SecItemAdd(q as CFDictionary, nil)
    }
    private static func load() -> (u: String, k: String)? {
        var q = kc; q[kSecReturnData as String] = true; var r: CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary, &r) == errSecSuccess, let d = r as? Data, let v = try? JSONDecoder().decode([String: String].self, from: d), let u = v["u"], let k = v["k"] else { return nil }
        return (u, k)
    }
}
