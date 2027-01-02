import Foundation

@main struct T {
    static var bad = 0
    static func ok(_ n: String, _ v: Bool) { print(v ? "  ok " : "FAIL ", n); if !v { bad += 1 } }
    static func main() throws {
        let fm = FileManager.default, root = fm.temporaryDirectory.appendingPathComponent("sb-" + UUID().uuidString); defer { try? fm.removeItem(at: root) }
        var t = 1_800_000_000_000.0, b = ShareBox(root.appendingPathComponent("box"))!; b.now = { t }
        func left() -> Int { (try! fm.contentsOfDirectory(atPath: b.dir.path)).count }
        ok("이름: 길 빼기", ShareBox.cleanName("../../a/b.jpg") == "b.jpg" && ShareBox.cleanName("c:\\x\\y.pdf") == "y.pdf")
        ok("이름: 숨은 글자 · 점 · 빈 이름", ShareBox.cleanName("..\u{202e}가\u{0}나?.txt") == "가나.txt" && ShareBox.cleanName(nil) == "file" && ShareBox.cleanName("///") == "file")
        ok("이름: 길면 자르되 끝 이름은 남김", ShareBox.cleanName(String(repeating: "가", count: 300) + ".pdf").count == 100 && ShareBox.cleanName(String(repeating: "가", count: 300) + ".pdf").hasSuffix(".pdf"))
        ok("종류", ShareBox.cleanType("Image/JPEG; q=1") == "image/jpeg" && ShareBox.cleanType("<b>") == "application/octet-stream" && ShareBox.kind("application/pdf") == "pdf" && ShareBox.kind("video/mp4") == "video")

        let f = root.appendingPathComponent("원본.bin"), D = Data((0..<1_300_000).map { UInt8(truncatingIfNeeded: $0 &* 31) }); try D.write(to: f)
        let id = b.add(file: f, name: "사진.jpg", type: "image/jpeg", batch: "b1")!; t += 10
        let tx = b.add(text: "https://example.com", subject: "제목", batch: "b1")!
        let L = b.list(); ok("목록: 넣은 차례 · 칸", L.count == 2 && L[0]["id"] as? String == id && L[0]["kind"] as? String == "image" && L[0]["name"] as? String == "사진.jpg" && (L[0]["size"] as? NSNumber)?.intValue == D.count && L[1]["text"] as? String == "https://example.com" && L[1]["subject"] as? String == "제목" && L[1]["batch"] as? String == "b1")
        var got = Data(), at: Int64 = 0; while true { let (d, n) = try b.read(id, at: at, len: 393_216); got.append(d); at += Int64(d.count); if at >= n { break } }
        ok("나누어 읽은 것이 원본과 같음", got == D)
        ok("한 번에 512KB 까지", try b.read(id, at: 0, len: 9_999_999).0.count == ShareBox.maxRead)
        func err(_ i: String, _ a: Int64) -> ShareBox.Bad? { do { _ = try b.read(i, at: a, len: 10); return nil } catch { return error as? ShareBox.Bad } }
        ok("잘못된 번호 · 자리", err("../원본", 0) == .bad && err(id, -1) == .bad && err(id, 1_300_001) == .bad && err(String(repeating: "a", count: 24), 0) == .gone)
        ok("원본은 그대로", try Data(contentsOf: f) == D)
        t += 10; let other = b.add(text: "다른 묶음", subject: nil, batch: "b2")!
        ok("담은 수가 다르면 적지 않음", !b.send("b1", to: ["r1"], n: 3) && b.list().allSatisfy { $0["to"] == nil })
        let sent = b.send("b1", to: ["r1", "me"], o: "abc", n: 2), size2 = try b.read(id, at: 0, len: 10).1
        let two = b.list().filter { ($0["to"] as? [String]) == ["r1", "me"] }; ok("계정 표도 같이 적힘", two.allSatisfy { ($0["o"] as? String) == "abc" && $0["hold"] == nil })
        ok("보낼 곳은 그 묶음에만 · 파일은 그대로", sent && two.count == 2 && b.list().filter { $0["batch"] as? String == "b2" && $0["to"] == nil }.count == 1 && size2 == Int64(D.count))
        ok("없는 묶음", !b.send("zz", to: ["r1"], n: 1)); _ = b.del([other])
        ok("지우기", b.del([id, id, "../원본"]) == 2 - 1 && b.list().count == 1 && b.del([tx]) == 1 && left() == 0)
        b.hold = true; let h1 = b.add(data: Data([1]), name: "a", type: nil, batch: "h")!, h2 = b.add(text: "글", subject: nil, batch: "h")!
        ok("고르는 중인 것은 목록에 없음", b.list().isEmpty && left() > 0); ok("고르면 나옴", b.send("h", to: ["r1"], o: "abc", n: 2) && b.list().count == 2)
        _ = b.del([h1, h2]); _ = b.add(text: "버려진 것", subject: nil, batch: "h3")
        t += 3_600_001; ok("고르다 만 것은 한 시간 뒤 지움", b.list().isEmpty && left() == 0); b.hold = false
        ok("빈 글은 안 받음", b.add(text: " \n", subject: nil, batch: "x") == nil && left() == 0)
        b.maxFile = 1000; ok("큰 파일은 안 받고 찌꺼기 없음", b.add(file: f, name: nil, type: nil, batch: "x") == nil && b.add(data: D, name: nil, type: nil, batch: "x") == nil && left() == 0)
        b.maxFile = 100 << 20; b.maxKeep = 3; var I = [String](); for i in 0..<5 { t += 10; I.append(b.add(data: Data([UInt8(i)]), name: "\(i)", type: nil, batch: "k")!) }
        ok("개수 한도: 오래된 것부터", b.list().compactMap { $0["id"] as? String } == Array(I[2...]))
        b.maxKeep = 50; b.maxTotal = 2; t += 10; let z = b.add(data: Data([1, 2]), name: nil, type: nil, batch: "k")!
        ok("크기 한도: 방금 것은 남김", b.list().compactMap { $0["id"] as? String } == [z])
        b.maxTotal = 300 << 20; t += 25 * 3600 * 1000; ok("하루 지나면 지움", b.list().isEmpty && left() == 0)
        let o = ShareBox.newId(); try Data([1]).write(to: b.dir.appendingPathComponent(o + ".bin")); try Data([1]).write(to: b.dir.appendingPathComponent("\(o).\(Int64(t)).part")); try Data("{".utf8).write(to: b.dir.appendingPathComponent(ShareBox.newId() + ".json"))
        ok("짝 없는 파일 정리 · 복사 중인 것은 남김", b.list().isEmpty && left() == 1); t += 3_700_000; ok("오래된 복사 찌꺼기", b.list().isEmpty && left() == 0)
        _ = b.add(text: "a", subject: nil, batch: "x"); b.clear(); ok("모두 지움 (로그아웃)", left() == 0)
        if bad > 0 { exit(1) }; print("모두 통과")
    }
}
