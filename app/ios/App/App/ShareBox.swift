import Foundation

/// 기능개선 35: 다른 앱의 '공유'로 받은 것을 앱과 공유 확장이 함께 쓰는 자리(App Group)의 mnm_share 에 잠깐 둠. 안드로이드 ShareBox 와 같은 규칙
/// 화면(웹)은 MnmShare.list → read(나누어) → del 로 가져가고 지움. 하루가 지나면 저절로 지움. 백업에서 뺌
/// 다른 앱이 준 이름 · 종류 · 크기는 믿지 않음. 앱(App)과 확장(Share) 두 곳에 같이 들어감 · Foundation 만 씀
struct ShareBox {
    static let group = "group.com.airportdiaries.app"
    static let maxItems = 20, maxRead = 512 * 1024, maxText = 100_000
    var maxKeep = 50, maxFile: Int64 = 100 << 20, maxTotal: Int64 = 300 << 20, keepMs: Double = 24 * 3600 * 1000
    var now: () -> Double = { (Date().timeIntervalSince1970 * 1000).rounded() }
    var hold = false   // 공유 창에서 고르는 중: 담은 것에 표시해 두고 list() 에서 뺌. send() 가 풀고, 한 시간이 지나면 지움
    let dir: URL
    private var fm: FileManager { .default }

    /// 함께 쓰는 자리가 없으면(서명에 권한이 없음) nil → 받은 것이 없는 것으로 다룸
    static func open() -> ShareBox? { FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group).flatMap { ShareBox($0.appendingPathComponent("mnm_share", isDirectory: true)) } }

    init?(_ d: URL) {
        var u = d
        do { try FileManager.default.createDirectory(at: u, withIntermediateDirectories: true, attributes: ShareBox.prot) } catch { return nil }
        var v = URLResourceValues(); v.isExcludedFromBackup = true; try? u.setResourceValues(v); dir = u
    }
    #if os(iOS)
    private static let prot: [FileAttributeKey: Any] = [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication]
    static let wopt: Data.WritingOptions = [.atomic, .completeFileProtectionUntilFirstUserAuthentication]
    #else
    private static let prot: [FileAttributeKey: Any] = [:]
    static let wopt: Data.WritingOptions = [.atomic]
    #endif

    // MARK: 이름 · 종류
    static func newId() -> String { (0..<12).map { _ in String(format: "%02x", UInt8.random(in: 0...255)) }.joined() }
    static func okId(_ s: String) -> Bool { s.utf8.count == 24 && s.utf8.allSatisfy { ($0 >= 48 && $0 <= 57) || ($0 >= 97 && $0 <= 102) } }
    static func cleanName(_ n: String?) -> String {
        var s = n ?? ""
        if let k = s.lastIndex(where: { $0 == "/" || $0 == "\\" }) { s = String(s[s.index(after: k)...]) }
        s = s.replacingOccurrences(of: "[\\u0000-\\u001f\\u007f\\u200b-\\u200f\\u202a-\\u202e\\u2066-\\u2069\\ufeff:*?\"<>|]", with: "", options: .regularExpression).trimmingCharacters(in: .whitespacesAndNewlines)
        while s.hasPrefix(".") { s.removeFirst() }
        if s.count > 100 { let x = (s as NSString).pathExtension; s = x.isEmpty || x.count > 10 ? String(s.prefix(100)) : String(s.prefix(99 - x.count)) + "." + x }
        return s.isEmpty ? "file" : s
    }
    static func cleanType(_ t: String?) -> String {
        let s = (t ?? "").split(separator: ";", omittingEmptySubsequences: false).first.map { $0.trimmingCharacters(in: .whitespaces).lowercased() } ?? ""
        return s.range(of: "^[a-z0-9.+-]{1,40}/[a-z0-9.+*-]{1,80}$", options: .regularExpression) != nil ? s : "application/octet-stream"
    }
    static func kind(_ t: String) -> String {
        for k in ["image", "video", "audio"] where t.hasPrefix(k + "/") { return k }
        return t == "application/pdf" ? "pdf" : "file"
    }

    // MARK: 넣기 (공유 확장)
    /// 파일 하나를 복사해 둠. 너무 크거나 공간이 모자라면 nil (반쯤 쓴 것은 지움)
    func add(file src: URL, name: String?, type: String?, batch: String) -> String? {
        guard let n = ShareBox.size(src), n <= maxFile else { return nil }
        return put(name, type, batch) { part in try fm.copyItem(at: src, to: part) }
    }
    func add(data: Data, name: String?, type: String?, batch: String) -> String? {
        guard Int64(data.count) <= maxFile else { return nil }
        return put(name, type, batch) { part in try data.write(to: part) }
    }
    private func put(_ name: String?, _ type: String?, _ batch: String, _ copy: (URL) throws -> Void) -> String? {
        let id = ShareBox.newId(), at = now(), part = dir.appendingPathComponent("\(id).\(Int64(at)).part"), ty = ShareBox.cleanType(type)
        do {
            try copy(part); try? fm.setAttributes(ShareBox.prot, ofItemAtPath: part.path)
            guard let n = ShareBox.size(part), n <= maxFile else { try? fm.removeItem(at: part); return nil }   // 복사한 뒤 다시 셈
            try write(id, ["id": id, "batch": batch, "kind": ShareBox.kind(ty), "name": ShareBox.cleanName(name), "type": ty, "size": n, "at": at, "hold": hold])
            try fm.moveItem(at: part, to: bin(id))   // 마지막: 이것이 있어야 목록에 나옴
        } catch { try? fm.removeItem(at: part); drop(id); return nil }
        trim(keep: id); return id
    }
    /// 글 · 주소
    func add(text: String?, subject: String?, batch: String) -> String? {
        let t = String((text ?? "").prefix(ShareBox.maxText)), s = String((subject ?? "").prefix(200)), ws = CharacterSet.whitespacesAndNewlines
        if t.trimmingCharacters(in: ws).isEmpty && s.trimmingCharacters(in: ws).isEmpty { return nil }
        let id = ShareBox.newId()
        do { try write(id, ["id": id, "batch": batch, "kind": "text", "name": "", "type": "text/plain", "size": t.utf16.count, "at": now(), "text": t, "subject": s, "hold": hold]) } catch { return nil }
        trim(keep: id); return id
    }

    /// 한 묶음에 보낼 곳과 계정 표를 적고 '고르는 중'을 풂 → 담은 n 개에 모두 적었으면 true. 하나라도 덜 적힌 동안에는 그 묶음이 목록에 안 나옴 (일부만 보내지지 않게)
    func send(_ batch: String, to: [String], o: String = "", n: Int) -> Bool {
        let L = metas().filter { $0["batch"] as? String == batch }; if L.count != n { return false }
        for var m in L { m["to"] = to; m["hold"] = false; if !o.isEmpty { m["o"] = o }; do { try write(m["id"] as? String ?? "", m) } catch { return false } }
        return !L.isEmpty
    }

    // MARK: 읽기 · 지우기 (앱)
    func list() -> [[String: Any]] {
        trim(keep: nil); let M = metas(), busy = Set(M.filter(held).compactMap { $0["batch"] as? String })
        return M.filter { ready($0) && !busy.contains($0["batch"] as? String ?? "") }.map { var m = $0; m["hold"] = nil; return m }
    }
    private func held(_ m: [String: Any]) -> Bool { (m["hold"] as? NSNumber)?.boolValue ?? false }
    enum Bad: Error { case gone, bad }
    func read(_ id: String, at: Int64, len: Int) throws -> (Data, Int64) {
        guard ShareBox.okId(id) else { throw Bad.bad }
        guard let size = ShareBox.size(bin(id)), let h = try? FileHandle(forReadingFrom: bin(id)) else { throw Bad.gone }
        defer { try? h.close() }
        guard at >= 0, at <= size else { throw Bad.bad }
        try h.seek(toOffset: UInt64(at)); return (try h.read(upToCount: min(len <= 0 ? 256 * 1024 : len, ShareBox.maxRead)) ?? Data(), size)
    }
    func del(_ ids: [String]) -> Int { var n = 0; for i in ids where ShareBox.okId(i) && fm.fileExists(atPath: json(i).path) { drop(i); n += 1 }; return n }
    func clear() { files().forEach { try? fm.removeItem(at: $0) } }

    /// 오래된 것 · 짝 없는 파일을 지우고, 개수 · 크기 한도를 넘으면 오래된 것부터 지움 (keep = 방금 넣은 것)
    func trim(keep: String?) {
        let t = now(); var all = [[String: Any]]()
        for f in files() {
            let n = f.lastPathComponent, p = n.split(separator: ".").map(String.init)
            if n.hasSuffix(".json") {
                guard let m = meta(f), let at = m["at"] as? Double, t - at <= (held(m) ? min(keepMs, 3_600_000) : keepMs), t >= at - 60000, ready(m) || t - at < 60000 else { drop(p.first ?? ""); continue }
                all.append(m)
            } else if n.hasSuffix(".part") { if p.count < 3 || t - (Double(p[1]) ?? 0) > 3_600_000 { try? fm.removeItem(at: f) } }
            else if n.hasSuffix(".bin"), !fm.fileExists(atPath: json(p.first ?? "").path) { try? fm.removeItem(at: f) }   // 설명을 먼저 쓰므로 설명 없는 파일은 쓸모없음
        }
        all.sort(by: older); var left = all.count, sum = all.reduce(Int64(0)) { $0 + bytes($1) }
        for m in all where left > maxKeep || sum > maxTotal { let id = m["id"] as? String ?? ""; if id == keep { continue }; left -= 1; sum -= bytes(m); drop(id) }
    }

    private func json(_ id: String) -> URL { dir.appendingPathComponent(id + ".json") }
    private func bin(_ id: String) -> URL { dir.appendingPathComponent(id + ".bin") }
    private func files() -> [URL] { (try? fm.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil)) ?? [] }
    private func meta(_ f: URL) -> [String: Any]? { (try? Data(contentsOf: f)).flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] } }
    private func metas() -> [[String: Any]] { files().filter { $0.pathExtension == "json" }.compactMap(meta).sorted(by: older) }
    private func older(_ a: [String: Any], _ b: [String: Any]) -> Bool { (a["at"] as? Double ?? 0) < (b["at"] as? Double ?? 0) }
    private func bytes(_ m: [String: Any]) -> Int64 { (m["kind"] as? String) == "text" ? 0 : (m["size"] as? NSNumber)?.int64Value ?? 0 }
    private func ready(_ m: [String: Any]) -> Bool { (m["kind"] as? String) == "text" || fm.fileExists(atPath: bin(m["id"] as? String ?? "").path) }
    private func write(_ id: String, _ m: [String: Any]) throws { try JSONSerialization.data(withJSONObject: m).write(to: json(id), options: ShareBox.wopt) }
    @discardableResult private func drop(_ id: String) -> Bool { guard ShareBox.okId(id) else { return false }; try? fm.removeItem(at: json(id)); try? fm.removeItem(at: bin(id)); return true }
    private static func size(_ u: URL) -> Int64? { guard let h = try? FileHandle(forReadingFrom: u) else { return nil }; defer { try? h.close() }; return (try? h.seekToEnd()).map(Int64.init) }
}
