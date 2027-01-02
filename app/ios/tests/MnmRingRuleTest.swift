import Foundation

@main struct T {
    static var bad = 0
    static func ok(_ n: String, _ v: Bool) { print(v ? "  ok " : "FAIL ", n); if !v { bad += 1 } }
    static func main() {
        let id = "abcDEF0123456789_-abcDEF01234567", t = 1_800_000_000_000.0
        func p(_ o: [String: Any]) -> [AnyHashable: Any] { let b: [String: Any] = ["t": "call", "id": id, "at": String(Int(t))]; return b.merging(o) { $1 } }
        ok("맞는 전화", MnmRingRule.callId(p([:]), now: t + 1000) == id)
        ok("시각이 숫자여도", MnmRingRule.callId(p(["at": t]), now: t) == id)
        ok("61초 지난 전화는 안 울림", MnmRingRule.callId(p([:]), now: t + 61000) == nil)
        ok("시각 없음", MnmRingRule.callId(p(["at": ""]), now: t) == nil)
        ok("끊김 알림은 안 울림", MnmRingRule.callId(p(["t": "bye"]), now: t) == nil)
        ok("번호표 모양이 다름", MnmRingRule.callId(p(["id": "../x"]), now: t) == nil && MnmRingRule.callId(p(["id": String(repeating: "가", count: 32)]), now: t) == nil)
        let u = "https://a.example/ring?id={id}"
        ok("이름 주소", MnmRingRule.url(u, id)?.absoluteString == "https://a.example/ring?id=" + id)
        ok("울리는지 묻는 주소", MnmRingRule.url(u, id, up: true)?.absoluteString == "https://a.example/ring/up?id=" + id)
        ok("http 는 안 씀", MnmRingRule.url("http://a.example/ring?id={id}", id) == nil)
        ok("다른 길은 안 씀", MnmRingRule.url("https://a.example/x?id={id}", id) == nil)
        ok("일반 전화는 이름", MnmRingRule.title(["name": "홍길동", "pic": ""]) == "홍길동")
        ok("보안 대화방은 이름이 와도 안 보임", MnmRingRule.title(["sec": true, "name": "홍길동"]) == "보안 대화방 통화")
        ok("비공개 전화", MnmRingRule.title(["name": "비공개 전화"]) == "비공개 전화")
        ok("이름 없음", MnmRingRule.title(nil) == MnmRingRule.plain && MnmRingRule.title(["name": " \n "]) == MnmRingRule.plain)
        ok("긴 이름 · 줄바꿈", MnmRingRule.title(["name": String(repeating: "a", count: 90)]).count == 40 && MnmRingRule.title(["name": "가\n나"]) == "가 나")
        var a = MnmRingRule.Alive(); ok("내 전화가 아니면(처음부터 404 두 번) 멈춤", !a.ended(404) && a.ended(404))
        a = .init(); ok("404 두 번이면 끝", !a.ended(204) && !a.ended(404) && a.ended(404))
        a = .init(); ok("404 한 번은 넘어감", !a.ended(204) && !a.ended(404) && !a.ended(204) && !a.ended(404))
        a = .init(); ok("인터넷 끊김 · 서버 오류는 안 셈", !a.ended(0) && !a.ended(500) && !a.ended(503) && !a.ended(404) && !a.ended(0))
        if bad > 0 { exit(1) }; print("모두 통과")
    }
}
