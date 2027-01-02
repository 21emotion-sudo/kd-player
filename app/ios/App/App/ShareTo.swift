import Foundation

/// 공유 창에서 바로 고를 친구 · 대화방 목록 (오너 01-02 "공유누르면 친구나 대화방이 바로"). 화면(웹)이 MnmShare.targets 로 통째로 바꿔 적고, 공유 확장은 읽기만 함
/// 이름 · 작은 사진 · 대화방 번호뿐 – 글 · 열쇠 · 로그인은 없음. 보안 · 비공개 대화방도 이름만 넣고(오너 01-02) 자물쇠를 보임. 로그아웃하면 지움 · 백업에서 뺌
/// o: 누구의 목록인지(화면이 준 계정 표). 보낼 곳과 함께 적어 두어, 다른 사람이 로그인하면 화면이 저절로 보내지 않음
/// 받은 것을 두는 mnm_share 와 자리를 나눔 (그쪽 clear 는 보낼 때마다 불림). Foundation 만 씀
struct ShareTo {
    struct Target: Codable, Equatable { var k: String, n: String, kind: String, fav: Bool, at: Double, mem: Int, p: String?, lock = false   // lock: 보안 · 비공개 대화방 – 아이폰 추천(맨 윗줄)에는 알리지 않음
        var photo: Data? { guard let s = p, let i = s.firstIndex(of: ",") else { return nil }; return Data(base64Encoded: String(s[s.index(after: i)...])) }
    }   // kind: me | friend | room
    struct Book: Codable, Equatable { var o = "", items = [Target]() }   // 한 파일에 같이 적음 (목록과 계정 표가 어긋나지 않게)
    static let maxItems = 300, maxPick = 10, maxPhoto = 80_000, maxPhotos = 6_000_000
    let dir: URL
    private var fm: FileManager { .default }
    static func open() -> ShareTo? { FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: ShareBox.group).flatMap { ShareTo($0.appendingPathComponent("mnm_share_to", isDirectory: true)) } }
    init?(_ d: URL) { guard ShareBox(d) != nil else { return nil }; dir = d }   // 폴더 만들기 · 잠금 · 백업 빼기는 ShareBox 와 같음

    static func okKey(_ s: String) -> Bool { s.range(of: "^[A-Za-z0-9_:.-]{1,80}$", options: .regularExpression) != nil }
    static func okOwner(_ s: String) -> Bool { s.range(of: "^[A-Za-z0-9_-]{1,80}$", options: .regularExpression) != nil }
    static func cleanName(_ s: String) -> String {
        String(s.replacingOccurrences(of: "[\\u0000-\\u001f\\u007f\\u200b-\\u200f\\u2028-\\u202e\\u2060-\\u2069\\ufeff]", with: " ", options: .regularExpression)
            .replacingOccurrences(of: "\\s+", with: " ", options: .regularExpression).trimmingCharacters(in: .whitespaces).prefix(60))
    }
    /// 화면이 준 목록을 살펴 남길 것만 (번호 · 이름이 이상하거나 겹치면 버림)
    static func clean(_ a: [[String: Any]]) -> [Target] {
        var seen = Set<String>(), out = [Target](), sum = 0
        for m in a where out.count < maxItems {
            guard let k = m["k"] as? String, okKey(k), !seen.contains(k), let n = (m["n"] as? String).map(cleanName), !n.isEmpty else { continue }
            var p = m["p"] as? String
            if let s = p, s.utf8.count > maxPhoto || sum + s.utf8.count > maxPhotos || s.range(of: "^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$", options: .regularExpression) == nil { p = nil }
            sum += p?.utf8.count ?? 0; seen.insert(k)
            let kind = m["kind"] as? String ?? ""
            out.append(Target(k: k, n: n, kind: ["me", "friend"].contains(kind) ? kind : "room", fav: (m["fav"] as? NSNumber)?.boolValue ?? false, at: (m["at"] as? NSNumber)?.doubleValue ?? 0, mem: (m["mem"] as? NSNumber)?.intValue ?? 0, p: p, lock: (m["lock"] as? NSNumber)?.boolValue ?? false))
        }
        return out
    }
    /// 통째로 바꿈 → 이제 없는 번호들
    func save(_ a: [[String: Any]], o: String = "") throws -> (n: Int, gone: [String]) {
        let T = ShareTo.clean(a), K = Set(T.map(\.k)), was = book(), old = was.items.map(\.k), who = ShareTo.okOwner(o) ? o : ""
        try put(who == was.o ? recent().filter(K.contains) : [], "recent"); try put(Book(o: who, items: T), "to"); return (T.count, old.filter { !K.contains($0) })
    }
    func book() -> Book { get("to") ?? Book() }
    func list() -> [Target] { book().items }
    /// 공유 창을 띄울 때 읽은 것과 견주어 아직 그 사람의 목록이고 고른 곳이 남아 있는지
    func still(_ o: String, _ to: [String]) -> Bool { let b = book(), K = Set(b.items.map(\.k)); return b.o == o && !to.isEmpty && to.allSatisfy(K.contains) }
    func recent() -> [String] { get("recent") ?? [] }
    func used(_ k: [String]) { try? put(Array((k + recent().filter { !k.contains($0) }).prefix(20)), "recent") }
    func clear() { for f in ["to", "recent"] { try? fm.removeItem(at: url(f)) } }

    /// 화면에 보일 묶음. tab: 0 전체 · 1 친구 · 2 최근 공유. '나에게'는 따로 둠. 찾는 말이 있으면 한 묶음
    static func sections(_ all: [Target], recent: [String], tab: Int, query: String) -> [(String, [Target])] {
        let A = all.filter { $0.kind != "me" && (tab != 1 || $0.kind == "friend") && hit($0.n, query) }, byName = { (a: Target, b: Target) in a.n.localizedStandardCompare(b.n) == .orderedAscending }
        if tab == 2 { let L = recent.compactMap { k in A.first { $0.k == k } }; return L.isEmpty ? [] : [("최근 공유", L)] }
        let F = A.filter(\.fav).sorted(by: byName), R = A.filter { !$0.fav && $0.kind == "room" }.sorted { $0.at > $1.at }, P = A.filter { !$0.fav && $0.kind == "friend" }.sorted(by: byName)
        return [("즐겨찾기", F), ("대화방", R), ("친구", P)].filter { !$0.1.isEmpty }
    }

    // MARK: 찾기 (초성 가능: ㄱㅊㅅ → 김철수 · 치는 중인 글자도: 기 → 김)
    private static let CHO = Array("ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ".unicodeScalars)
    static func hit(_ name: String, _ query: String) -> Bool {
        let f = { (s: String) in Array(s.precomposedStringWithCanonicalMapping.lowercased().unicodeScalars.filter { !CharacterSet.whitespacesAndNewlines.contains($0) }) }, n = f(name), q = f(query)
        if q.isEmpty { return true }; if q.count > n.count { return false }
        return (0...(n.count - q.count)).contains { i in q.indices.allSatisfy { same(n[i + $0], q[$0], last: $0 == q.count - 1) } }
    }
    private static func same(_ n: Unicode.Scalar, _ q: Unicode.Scalar, last: Bool) -> Bool {
        if n == q { return true }; guard (0xAC00...0xD7A3).contains(n.value) else { return false }
        let a = Int(n.value) - 0xAC00
        if let c = CHO.firstIndex(of: q) { return a / 588 == c }
        guard last, (0xAC00...0xD7A3).contains(q.value) else { return false }
        let b = Int(q.value) - 0xAC00; return b % 28 == 0 && a / 28 == b / 28
    }

    private func url(_ f: String) -> URL { dir.appendingPathComponent(f + ".json") }
    private func get<T: Decodable>(_ f: String) -> T? { (try? Data(contentsOf: url(f))).flatMap { try? JSONDecoder().decode(T.self, from: $0) } }
    private func put<T: Encodable>(_ v: T, _ f: String) throws { try JSONEncoder().encode(v).write(to: url(f), options: ShareBox.wopt) }
}
