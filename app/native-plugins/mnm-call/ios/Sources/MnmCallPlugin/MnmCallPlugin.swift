import Foundation
import AVFoundation
import UIKit
import UserNotifications
import Capacitor
import FirebaseCore
import FirebaseMessaging

/// 말앤말 아이폰 통화 도우미 – 웹(lib/vault-call.js · 자료함)이 Capacitor.Plugins.MnmCall 로 부름. 안드로이드 CallPlugin 과 같은 부름 이름
/// push({ask}) → { token, ok, perm, call, platform:'ios' } : 꺼진 앱 벨 알림용 구글 알림(FCM) 주소 · 알림 허락
/// web({on}) · off() · begin({name}) · speaker({on}) → { on } · end() · 'ring' 이벤트 (켜져 있던 앱에서 벨 알림을 누름)
/// 벨: 서버가 FCM 으로 보내는 알림(apns sound 'mnm_ring.wav' · time-sensitive)을 아이폰이 띄움. 통화 내용·이름은 오지 않음
@objc(MnmCallPlugin)
public class MnmCallPlugin: CAPPlugin, CAPBridgedPlugin, UNUserNotificationCenterDelegate {
    public let identifier = "MnmCallPlugin"
    public let jsName = "MnmCall"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "push", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "web", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "off", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "begin", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "speaker", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "end", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "ans", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "ringPic", returnType: CAPPluginReturnPromise)
    ]

    private(set) var web = false          // 웹(자료함)이 통화를 받을 수 있는 화면인지
    private(set) var inCall = false  // 웹이 통화 중 (begin ~ end)
    static var pendingCall = false  // 벨 알림을 눌러 앱이 켜짐 → 다음 push() 답에 call:1
    private var spk = false
    private var fcmOn = false

    override public func load() {
        MnmRing.shared.plugin = self   // 전화 화면(CallKit) – MnmRing.swift
        // Firebase: 앱 안 firebase/GoogleService-Info.plist 가 있을 때만 (저장소가 공개라 빌드 때만 넣음)
        if FirebaseApp.app() == nil, let p = Bundle.main.path(forResource: "GoogleService-Info", ofType: "plist", inDirectory: "firebase"), let o = FirebaseOptions(contentsOfFile: p) {
            FirebaseApp.configure(options: o)
        }
        fcmOn = FirebaseApp.app() != nil
        UNUserNotificationCenter.current().delegate = self
        MnmCallPlugin.makeRing()
        // 이미 허락했으면 앱을 열 때마다 알림 주소를 새로 받음 (주소가 바뀔 수 있음)
        UNUserNotificationCenter.current().getNotificationSettings { s in
            if s.authorizationStatus == .authorized || s.authorizationStatus == .provisional { DispatchQueue.main.async { UIApplication.shared.registerForRemoteNotifications() } }
        }
    }

    // MARK: 알림 주소 · 허락
    @objc func push(_ call: CAPPluginCall) {
        let ask = call.getBool("ask") ?? false
        let c = UNUserNotificationCenter.current()
        c.getNotificationSettings { s in
            if ask && s.authorizationStatus == .notDetermined {
                c.requestAuthorization(options: [.alert, .sound, .badge]) { ok, _ in self.pushDone(call, perm: ok) }
            } else {
                self.pushDone(call, perm: s.authorizationStatus == .authorized || s.authorizationStatus == .provisional)
            }
        }
    }

    private func pushDone(_ call: CAPPluginCall, perm: Bool) {
        let cl = MnmCallPlugin.pendingCall ? 1 : 0; MnmCallPlugin.pendingCall = false
        if perm { DispatchQueue.main.async { UIApplication.shared.registerForRemoteNotifications(); MnmRing.shared.on() } }
        guard fcmOn else { call.resolve(["token": "", "ok": false, "why": "nofcm", "perm": perm, "call": cl, "platform": "ios"]); return }
        // 애플 알림 주소(APNs)가 Firebase 에 닿은 뒤에야 FCM 주소가 나옴 → 잠깐 기다렸다가 받음
        DispatchQueue.main.asyncAfter(deadline: .now() + (perm ? 1.5 : 0)) {
            Messaging.messaging().token { tk, _ in
                let t = tk ?? ""
                // vt = 애플 전화 알림 주소 (서버가 이 주소로 보내면 전화 화면이 뜸. 모르는 서버는 그냥 넘어감)
                DispatchQueue.main.async { call.resolve(["token": t, "ok": !t.isEmpty, "perm": perm, "call": cl, "platform": "ios", "vt": MnmRing.shared.token]) }
            }
        }
    }

    @objc func web(_ call: CAPPluginCall) { web = call.getBool("on") ?? false; call.resolve(["on": web]) }

    @objc func off(_ call: CAPPluginCall) {
        web = false; clearRing(); DispatchQueue.main.async { MnmRing.shared.off() }; NotificationCenter.default.post(name: MnmRing.signedOut, object: nil)
        guard fcmOn else { call.resolve(["ok": false, "why": "nofcm"]); return }
        Messaging.messaging().deleteToken { e in call.resolve(["ok": e == nil]) }
    }

    // MARK: 통화 중 (소리 길 · 화면)
    @objc func begin(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.clearRing(); self.spk = false; self.inCall = true; let ck = MnmRing.shared.begin()
            let s = AVAudioSession.sharedInstance()
            try? s.setCategory(.playAndRecord, mode: .voiceChat, options: [.allowBluetooth, .allowBluetoothA2DP])
            if !ck { try? s.setActive(true) }   // 전화 화면에서 받은 통화는 아이폰이 소리 길을 엶
            try? s.overrideOutputAudioPort(.none)
            UIApplication.shared.isIdleTimerDisabled = true
            UIDevice.current.isProximityMonitoringEnabled = true   // 수화기로 들을 때 귀에 대면 화면 끄기
            call.resolve(["ok": true])
        }
    }

    @objc func speaker(_ call: CAPPluginCall) {
        let on = call.getBool("on") ?? !spk
        DispatchQueue.main.async {
            do { try AVAudioSession.sharedInstance().overrideOutputAudioPort(on ? .speaker : .none); self.spk = on } catch { }
            UIDevice.current.isProximityMonitoringEnabled = !self.spk
            call.resolve(["on": self.spk])
        }
    }

    @objc func end(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            try? AVAudioSession.sharedInstance().overrideOutputAudioPort(.none)
            UIApplication.shared.isIdleTimerDisabled = false
            UIDevice.current.isProximityMonitoringEnabled = false
            self.spk = false; self.inCall = false; MnmRing.shared.end()
            call.resolve(["ok": true])
        }
    }

    // MARK: 전화 화면 (CallKit · MnmRing.swift)
    /// 받기를 누른 때(at) · 번호표(id). 한 번 읽으면 지워짐. ck 1 = 전화 화면에서 받음 → 화면이 안 보여도(잠금) 바로 받아야 함
    @objc func ans(_ call: CAPPluginCall) { DispatchQueue.main.async { let r = MnmRing.shared.takeAns(); call.resolve(["at": r.0, "id": r.1, "ck": r.0 > 0 ? 1 : 0]) } }
    /// 건 사람 이름을 묻고 거절을 알리는 주소와 열쇠
    @objc func ringPic(_ call: CAPPluginCall) {
        let u = call.getString("url") ?? "", k = call.getString("tok") ?? ""
        DispatchQueue.main.async { call.resolve(["ok": MnmRing.shared.config(u, k)]) }
    }
    func ringIn(_ id: String) { notifyListeners("call", data: ["id": id]) }
    func ringTapped() { MnmCallPlugin.pendingCall = true; notifyListeners("ring", data: ["at": Int(Date().timeIntervalSince1970 * 1000), "ck": 1]) }
    func hang() { MnmCallPlugin.pendingCall = false; notifyListeners("hang", data: [:]) }
    func audio(_ on: Bool) { notifyListeners("audio", data: ["on": on]) }
    func poke() { bridge?.webView?.evaluateJavaScript("1", completionHandler: nil) }

    // MARK: 벨 알림
    private static func isCall(_ n: UNNotification) -> Bool { (n.request.content.userInfo["t"] as? String) == "call" }

    private func clearRing() {
        let c = UNUserNotificationCenter.current()
        c.getDeliveredNotifications { L in c.removeDeliveredNotifications(withIdentifiers: L.filter { MnmCallPlugin.isCall($0) }.map { $0.request.identifier }) }
    }

    // 앱이 앞에 있을 때: 자료함 화면이면 웹이 직접 울리므로 감춤, 아니면 벨 알림을 그대로 보여 줌
    public func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent n: UNNotification, withCompletionHandler done: @escaping (UNNotificationPresentationOptions) -> Void) {
        if MnmCallPlugin.isCall(n) && web { done([]); return }
        done([.banner, .list, .sound])
    }

    // 벨 알림을 누름: 앱이 막 켜졌으면 push() 답의 call:1 로, 켜져 있었으면 'ring' 이벤트로 알림
    public func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive r: UNNotificationResponse, withCompletionHandler done: @escaping () -> Void) {
        if MnmCallPlugin.isCall(r.notification) {
            MnmCallPlugin.pendingCall = true
            notifyListeners("ring", data: ["at": Int(Date().timeIntervalSince1970 * 1000)])
        } else if r.notification.request.content.threadIdentifier == "mnm-share" { NotificationCenter.default.post(name: Notification.Name("mnm.share.tap"), object: nil) }   // 공유로 담은 것 → MnmSharePlugin
        done()
    }

    // 벨소리: 28초짜리 두 음 벨을 직접 만들어 Library/Sounds/mnm_ring.wav 에 둠 (알림 소리는 30초까지 · 서버가 sound 이름으로 부름)
    static func makeRing() {
        let fm = FileManager.default
        guard let lib = fm.urls(for: .libraryDirectory, in: .userDomainMask).first else { return }
        let dir = lib.appendingPathComponent("Sounds"), f = dir.appendingPathComponent("mnm_ring.wav")
        if fm.fileExists(atPath: f.path) { return }
        try? fm.createDirectory(at: dir, withIntermediateDirectories: true)
        let rate = 16000, secs = 28, n = rate * secs
        var pcm = [Int16](repeating: 0, count: n)
        for i in 0..<n {
            let t = Double(i) / Double(rate), cyc = t.truncatingRemainder(dividingBy: 3.0)   // 3초마다: 0.4 울림 · 0.2 쉼 · 0.4 울림 · 2.0 쉼
            let on = cyc < 0.4 || (cyc >= 0.6 && cyc < 1.0)
            if !on { continue }
            let e = min(1.0, min(cyc.truncatingRemainder(dividingBy: 0.6), 0.4 - cyc.truncatingRemainder(dividingBy: 0.6)) * 40)   // 끝을 부드럽게
            let v = 0.5 * sin(2 * .pi * 880 * t) + 0.35 * sin(2 * .pi * 1320 * t)
            pcm[i] = Int16(max(-1, min(1, v * e * 0.8)) * 32767)
        }
        var d = Data()
        func u32(_ x: UInt32) { var v = x.littleEndian; d.append(Data(bytes: &v, count: 4)) }
        func u16(_ x: UInt16) { var v = x.littleEndian; d.append(Data(bytes: &v, count: 2)) }
        d.append("RIFF".data(using: .ascii)!); u32(UInt32(36 + n * 2)); d.append("WAVE".data(using: .ascii)!)
        d.append("fmt ".data(using: .ascii)!); u32(16); u16(1); u16(1); u32(UInt32(rate)); u32(UInt32(rate * 2)); u16(2); u16(16)
        d.append("data".data(using: .ascii)!); u32(UInt32(n * 2))
        pcm.withUnsafeBufferPointer { d.append(Data(buffer: $0)) }
        try? d.write(to: f)
    }
}
