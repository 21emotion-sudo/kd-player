import Capacitor
import UIKit

/// 기능개선 35: 공유로 받은 것(ShareBox)을 화면이 묻고 · 나누어 읽고 · 지움. 안드로이드 SharePlugin 과 같은 부름
/// list() → {items:[{id, batch, kind, name, type, size, at, text?, subject?}]} · read({id, at, len}) → {data(base64), at, n, size, eof}
/// del({ids}) → {n} · clear() · 알림 'shared' {n} (앱이 켜져 있는 동안 새로 받은 것이 있으면, 앱으로 돌아올 때)
@objc(MnmSharePlugin)   // @capacitor/share 의 SharePlugin(보내기)과 이름이 겹치지 않게
public class MnmSharePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "MnmSharePlugin"
    public let jsName = "MnmShare"
    public let pluginMethods: [CAPPluginMethod] = ["list", "read", "del", "clear"].map { CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise) }
    private let q = DispatchQueue(label: "mnm.share")
    private var seen = Set<String>()

    private func ids() -> Set<String> { Set((ShareBox.open()?.list() ?? []).compactMap { $0["id"] as? String }) }

    override public func load() {
        q.async { self.seen = self.ids() }   // 켤 때 이미 있던 것은 화면이 list() 로 물음
        NotificationCenter.default.addObserver(self, selector: #selector(front), name: UIApplication.didBecomeActiveNotification, object: nil)
    }
    @objc private func front() {
        q.async {
            let now = self.ids(), n = now.subtracting(self.seen).count; self.seen = now
            if n > 0 { DispatchQueue.main.async { self.notifyListeners("shared", data: ["n": n], retainUntilConsumed: true) } }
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
    @objc func del(_ call: CAPPluginCall) { let l = (call.getArray("ids") ?? []).compactMap { $0 as? String }; q.async { call.resolve(["n": ShareBox.open()?.del(l) ?? 0]) } }
    @objc func clear(_ call: CAPPluginCall) { q.async { ShareBox.open()?.clear(); call.resolve() } }
}
