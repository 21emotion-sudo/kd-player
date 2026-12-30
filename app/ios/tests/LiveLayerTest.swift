// LiveLayer.swift 시험 (맥에서만): 공개된 진짜 서명 파일(app-live)로 확인
//   swiftc app/ios/App/App/LiveLayer.swift app/ios/tests/LiveLayerTest.swift -o t && ./t <app-live 폴더>
import Foundation

@main struct T {
    static func main() throws {
        let fm = FileManager.default, src = URL(fileURLWithPath: CommandLine.arguments[1])
        let text = try Data(contentsOf: src.appendingPathComponent("manifest.json"))
        let sig = try String(contentsOf: src.appendingPathComponent("manifest.sig"), encoding: .utf8)
        let m = try JSONSerialization.jsonObject(with: text) as! [String: Any]
        let id = m["id"] as! String, at = (m["at"] as! NSNumber).int64Value
        let r = fm.temporaryDirectory.appendingPathComponent("live-" + UUID().uuidString), d = r.appendingPathComponent(id)
        func has(_ n: String) -> Bool { return fm.fileExists(atPath: r.appendingPathComponent(n).path) }
        func setup(_ t: Data? = nil) throws {
            try? fm.removeItem(at: r)
            try fm.createDirectory(at: d, withIntermediateDirectories: true)
            LiveLayer.write(r.appendingPathComponent("native"), "21")
            try (t ?? text).write(to: d.appendingPathComponent(".m.json"))
            LiveLayer.write(d.appendingPathComponent(".m.sig"), sig)
            try fm.copyItem(at: src.appendingPathComponent("index.html"), to: d.appendingPathComponent("index.html"))
            LiveLayer.write(r.appendingPathComponent("next"), id)
        }
        func go(_ build: String = "21", _ base: Int64 = 0) -> LiveLayer.Layer? { return LiveLayer.prepare(root: r, build: build, baseAt: base) }
        var bad = 0
        func ok(_ name: String, _ v: Bool) { print((v ? "✓ " : "✗ ") + name); if !v { bad += 1 } }

        try setup(); let l = go()
        ok("진짜 서명 → 받은 판을 씀", l?.file(for: "/index.html") == d.appendingPathComponent("index.html").path)
        ok("받지 않은 파일 → 앱에 든 파일", l?.file(for: "/version.json") == nil)
        ok("이상한 경로 거절", l?.file(for: "/../next") == nil && l?.file(for: "/.m.json") == nil)
        LiveLayer.write(d.appendingPathComponent("index.html"), "x")
        ok("받은 뒤 바뀐 파일은 쓰지 않음", l != nil && l?.file(for: "/index.html") == nil)
        ok("서명 시각을 적음", LiveLayer.read(r.appendingPathComponent("seen")) == String(at))
        ok("확인 없이 두 번 열림 → 되돌림", go() != nil && go() == nil && LiveLayer.read(r.appendingPathComponent("bad")) == id)
        try setup(); var t = text; t.append(0x20)
        try setup(t); ok("고친 목록 → 거절 · bad", go() == nil && LiveLayer.read(r.appendingPathComponent("bad")) == id && !has("active"))
        try setup(); try fm.removeItem(at: d.appendingPathComponent(".m.sig")); ok("서명 없음 → 거절", go() == nil)
        try setup(); ok("앱보다 먼저 서명된 판 → 거절", go("21", at + 1) == nil)
        try setup(); LiveLayer.write(r.appendingPathComponent("native"), "1"); ok("minNative 보다 낮은 앱 → 거절", go("1") == nil && !has("active"))
        try setup(); ok("새 앱 빌드 → 받은 판을 버림", go("22") == nil && !fm.fileExists(atPath: d.path) && LiveLayer.read(r.appendingPathComponent("native")) == "22")
        try setup(); try fm.removeItem(at: r.appendingPathComponent("native")); ok("표시 없는 옛 앱(빌드 20) → 버림", go() == nil && !fm.fileExists(atPath: d.path))
        try? fm.removeItem(at: r); ok("처음 설치 → 표시를 남김", go() == nil && LiveLayer.read(r.appendingPathComponent("native")) == "21")
        try? fm.removeItem(at: r)
        if bad > 0 { print("✗ 실패 \(bad)개"); exit(1) }
    }
}
