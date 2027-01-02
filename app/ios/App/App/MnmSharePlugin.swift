import Capacitor
import Intents
import UIKit

/// 기능개선 35: 공유로 받은 것(ShareBox)을 화면이 묻고 · 나누어 읽고 · 지움. 안드로이드 SharePlugin 과 같은 부름
/// list() → {items:[{id, batch, kind, name, type, size, at, text?, subject?}]} · read({id, at, len}) → {data(base64), at, n, size, eof}
/// targets({o: 계정 표, items:[{k, n, kind: me|friend|room, fav?, at?, mem?, lock?: 보안 · 비공개, p?: 작은 사진 data:}]}) → {n}: 공유 창에서 바로 고를 목록을 통째로 바꿈 (1.0.25 · 빈 목록 = 지움)
/// 공유 창에서 고른 것은 list() 의 항목에 to: [k, …] 와 o(고를 때의 계정 표)가 붙음. 고르는 중인 것은 list() 에 없음
/// del({ids}) → {n} · clear() · 알림 'shared' {n} (앱이 켜져 있는 동안 새로 받은 것이 있으면 앱으로 돌아올 때 · 알림 '눌러서 보내기'를 누르면 언제나)
@objc(MnmSharePlugin)   // @capacitor/share 의 SharePlugin(보내기)과 이름이 겹치지 않게
public class MnmSharePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "MnmSharePlugin"
    public let jsName = "MnmShare"
    public let pluginMethods: [CAPPluginMethod] = ["list", "read", "del", "clear", "targets"].map { CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise) }
    private let q = DispatchQueue(label: "mnm.share")
    private var seen = Set<String>()

    private func ids() -> Set<String> { Set((ShareBox.open()?.list() ?? []).compactMap { $0["id"] as? String }) }

    override public func load() {
        q.async { self.seen = self.ids() }   // 켤 때 이미 있던 것은 화면이 list() 로 물음
        NotificationCenter.default.addObserver(self, selector: #selector(front), name: UIApplication.didBecomeActiveNotification, object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(tapped), name: Notification.Name("mnm.share.tap"), object: nil)   // MnmCallPlugin 이 알림 누름을 받음
    }
    @objc private func front() {
        q.async {
            let now = self.ids(), n = now.subtracting(self.seen).count; self.seen = now
            if n > 0 { DispatchQueue.main.async { self.notifyListeners("shared", data: ["n": n], retainUntilConsumed: true) } }
        }
    }

    @objc private func tapped() {
        q.async {
            let now = self.ids(); self.seen = now
            DispatchQueue.main.async { self.notifyListeners("shared", data: ["n": now.count], retainUntilConsumed: true) }
        }
    }

    @objc func list(_ call: CAPPluginCall) { q.async { call.resolve(["items": (ShareBox.open()?.list() ?? []) as [Any]]) } }
    @objc func read(_ call: CAPPluginCall) {
        let id = call.getString("id") ?? "", at = (call.options["at"] as? NSNumber)?.int64Value ?? 0, len = call.getInt("len") ?? 256 * 1024
        q.async {
            do {
                guard let b = ShareBox.open() else { throw ShareBox.Bad.gone }
                let (d, size) = try b.read(id, at: at, len: len)
                call.resolve(["data": d.base64EncodedString(), "at": at, "n": d.count, "size": size, "eof": at + Int64(d.count) >= size])
            } catch ShareBox.Bad.gone { call.reject("gone") } catch { call.reject("bad") }
        }
    }
    @objc func del(_ call: CAPPluginCall) {
        let l = (call.getArray("ids") ?? []).compactMap { $0 as? String }
        q.async {
            let b = ShareBox.open(), K = Set((b?.list() ?? []).filter { l.contains($0["id"] as? String ?? "") }.flatMap { $0["to"] as? [String] ?? [] })
            if !K.isEmpty { ShareTo.open()?.list().filter { K.contains($0.k) && !$0.lock }.forEach(MnmSharePlugin.donate) }
            call.resolve(["n": b?.del(l) ?? 0])
        }
    }
    @objc func targets(_ call: CAPPluginCall) {
        let a = (call.getArray("items") ?? []).compactMap { $0 as? [String: Any] }, o = call.getString("o") ?? ""
        q.async {
            guard let t = ShareTo.open() else { call.reject("gone"); return }
            do { let r = try t.save(a, o: o); for k in r.gone + t.list().filter(\.lock).map(\.k) { INInteraction.delete(with: k, completion: nil) }; call.resolve(["n": r.n]) } catch { call.reject("bad") }
        }
    }
    /// 공유 창 맨 윗줄(사람 줄)에 나올 수 있게 아이폰에 알림. 나올지는 아이폰이 정함. 이 휴대폰 안에서만 쓰임
    private static func donate(_ t: ShareTo.Target) {
        let i = INSendMessageIntent(recipients: nil, outgoingMessageType: .outgoingMessageText, content: nil, speakableGroupName: INSpeakableString(spokenPhrase: t.n), conversationIdentifier: t.k, serviceName: nil, sender: nil, attachments: nil)
        if let d = t.photo.flatMap({ UIImage(data: $0)?.pngData() }) { i.setImage(INImage(imageData: d), forParameterNamed: \.speakableGroupName) }
        let x = INInteraction(intent: i, response: nil); x.direction = .outgoing; x.groupIdentifier = t.k; x.donate(completion: nil)
    }
    /// 로그아웃 · 계정 지우기: 받은 것 · 이름 목록 · 아이폰에 알린 것을 모두 지움
    static func wipe() { ShareBox.open()?.clear(); ShareTo.open()?.clear(); INInteraction.deleteAll(completion: nil) }
    @objc func clear(_ call: CAPPluginCall) { q.async { ShareBox.open()?.clear(); call.resolve() } }
}
