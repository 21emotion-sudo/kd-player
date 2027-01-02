import Foundation

@main struct T {
    static var bad = 0
    static func ok(_ n: String, _ v: Bool) { print(v ? "  ok " : "FAIL ", n); if !v { bad += 1 } }
    static func main() throws {
        let fm = FileManager.default, root = fm.temporaryDirectory.appendingPathComponent("st-" + UUID().uuidString); defer { try? fm.removeItem(at: root) }
        let t = ShareTo(root.appendingPathComponent("to"))!, pic = "data:image/jpeg;base64,/9j/4AAQ"
        func m(_ k: String, _ n: String, _ kind: String, fav: Bool = false, at: Double = 0, p: String? = nil) -> [String: Any] { var d: [String: Any] = ["k": k, "n": n, "kind": kind, "fav": fav, "at": at]; if let p = p { d["p"] = p }; return d }
        ok("처음에는 비었음", t.list().isEmpty && t.recent().isEmpty)
        let A = [m("me", "나와의 대화", "me"), m("f1", "김철수", "friend", p: pic), m("f2", "이영희", "friend", fav: true), m("r1", "공항  모임\u{202e}", "room", at: 10), m("r2", "점심", "room", at: 20), m("f3", "강민", "friend")]
        ok("적기", try t.save(A).n == 6); let L = t.list()
        ok("그대로 읽힘 · 이름 정리 · 사진", L.map(\.k) == ["me", "f1", "f2", "r1", "r2", "f3"] && L[3].n == "공항 모임" && L[1].photo == Data([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]) && L[2].fav && L[0].photo == nil)
        ok("이상한 번호 · 빈 이름 · 겹침은 버림", ShareTo.clean([m("../x", "a", "room"), m("", "a", "room"), m("a b", "a", "room"), m("a", " \n", "room"), m("b", "첫째", "room"), m("b", "둘째", "room"), ["k": 3], [:]]).map(\.n) == ["첫째"])
        ok("이상한 사진 · 큰 사진은 빼고 이름만", ShareTo.clean([m("a", "a", "room", p: "https://x.y/z.png"), m("b", "b", "room", p: "data:image/jpeg;base64," + String(repeating: "A", count: 90_000)), m("c", "c", "room", p: "data:image/svg+xml;base64,AAAA")]).allSatisfy { $0.p == nil })
        ok("모르는 종류는 대화방 · 개수 한도", ShareTo.clean([m("a", "a", "x")])[0].kind == "room" && ShareTo.clean((0..<500).map { m("k\($0)", "n", "room") }).count == ShareTo.maxItems)
        var z = m("s1", "비밀 모임", "room", at: 30); z["lock"] = true; ok("보안 · 비공개 대화방: 목록에 나오고 자물쇠 표시", ShareTo.clean([z, m("r9", "모임", "room")]).map(\.lock) == [true, false] && ShareTo.sections(ShareTo.clean([z]), recent: [], tab: 0, query: "ㅂㅁ").first?.1.first?.k == "s1")
        func S(_ tab: Int, _ q: String = "") -> [String] { ShareTo.sections(L, recent: t.recent(), tab: tab, query: q).map { $0.0 + ":" + $0.1.map(\.n).joined(separator: ",") } }
        ok("전체: 즐겨찾기 · 대화방(최근 먼저) · 친구(가나다)", S(0) == ["즐겨찾기:이영희", "대화방:점심,공항 모임", "친구:강민,김철수"])
        ok("친구만", S(1) == ["즐겨찾기:이영희", "친구:강민,김철수"]); ok("최근 없음", S(2).isEmpty)
        t.used(["r1"]); t.used(["f1", "r2"]); ok("최근 공유: 나중 것 먼저", S(2) == ["최근 공유:김철수,점심,공항 모임"]); t.used(["r1"]); ok("최근 공유: 겹치지 않음", t.recent() == ["r1", "f1", "r2"])
        ok("찾기: 초성", S(0, "ㄱㅊ") == ["친구:김철수"] && S(0, "ㅁㅇ") == ["대화방:공항 모임"] && S(0, "ㅊㅅ") == ["친구:김철수"])
        ok("찾기: 이름 · 치는 중인 글자 · 섞어 씀", ShareTo.hit("김철수", "철수") && ShareTo.hit("김철수", "기") && ShareTo.hit("김철수", "김처") && ShareTo.hit("김철수", "김ㅊ") && !ShareTo.hit("김철수", "기철") && !ShareTo.hit("김철수", "깁"))
        ok("찾기: 영어 · 띄어쓰기 · 긴 말 · 빈 말", ShareTo.hit("Mr. Kim", "mr.k") && ShareTo.hit("공항 모임", "항모") && !ShareTo.hit("강민", "강민호") && ShareTo.hit("강민", "  "))
        ok("찾기: 나뉜 한글(맥 글자)", ShareTo.hit("김철수".decomposedStringWithCanonicalMapping, "철수") && ShareTo.hit("김철수", "철수".decomposedStringWithCanonicalMapping))
        _ = try t.save(A, o: "abc123"); t.used(["f1"]); ok("계정 표를 함께 적음", t.book().o == "abc123" && t.list().count == 6 && t.recent() == ["f1"])
        ok("보내도 되는지: 같은 사람 · 남아 있는 곳", t.still("abc123", ["f1", "r1"]) && !t.still("zzz", ["f1"]) && !t.still("abc123", ["f1", "없음"]) && !t.still("abc123", []))
        _ = try t.save(A, o: "def456"); ok("다른 사람이 로그인: 최근 공유도 비움", t.recent().isEmpty && !t.still("abc123", ["f1"])); _ = try t.save(A, o: "../x"); ok("이상한 계정 표는 빈 것으로", t.book().o == ""); t.used(["r1", "f1"])
        let r = try t.save([m("f1", "김철수", "friend")]); ok("통째로 바꿈: 없어진 번호 · 최근도 정리", Set(r.gone) == ["me", "f2", "r1", "r2", "f3"] && t.list().count == 1 && t.recent() == ["f1"])
        let b = ShareBox(root.appendingPathComponent("box"))!; b.clear(); ok("받은 것을 지워도 목록은 남음", t.list().count == 1)
        ok("빈 목록 = 지움", try t.save([]).n == 0 && t.list().isEmpty); _ = try t.save(A); t.clear(); ok("로그아웃 뒤에는 보낼 수 없음", !t.still("", ["f1"])); let left = try fm.contentsOfDirectory(atPath: t.dir.path); ok("로그아웃: 파일까지 지움", t.list().isEmpty && left.isEmpty)
        if bad > 0 { exit(1) }; print("모두 통과")
    }
}
