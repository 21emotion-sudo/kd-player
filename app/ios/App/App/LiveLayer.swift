import Foundation
import CryptoKit

// MARK: - 앱 실시간 갱신 (native/live.js · Android LiveLayer.java 와 짝)
// Library/live/ 아래: next(JS 가 다 받은 새 판 id, "-" = 앱에 든 판으로) · active(지금 판) · trial(시험 중) · bad(되돌린 판)
//                     native(받아 둔 판이 맞는 앱 빌드 번호) · seen(마지막으로 받은 서명 시각)
// 페이지(index.html)를 열 때마다 next → active 반영, 시험 중인 판이 두 번 확인 없이 열리면 앱에 든 판으로 되돌림.
// 2026-12-31 안드로이드와 같게: 앱 빌드가 바뀌면 받아 둔 판을 모두 버림 · 켤 때 서명 · id · minNative · 서명 시각 확인 · 파일마다 sha256 확인.
// 시험: app/ios/tests/LiveLayerTest.swift (맥 확인 작업이 진짜 서명 파일로 돌림)
enum LiveLayer {
    /// 공개 열쇠 – native/live.js LIVE_PUB · LiveLayer.java PUB 와 같은 값 (바꾸면 세 곳 모두 + 새 앱)
    static let pub = "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAExBEDX1+rhDan8ZEhvsERgojtKZkg1EQzhuRyDF9BTC0WYeHcMGpaIfSAlaNlaASVScTMr/pBF2dIk6INe9x+Og=="

    /// 쓸 수 있는 받은 판 (서명 확인을 통과한 것만)
    struct Layer {
        let dir: URL
        let files: [String: String]

        /// 요청 경로(/index.html, /native/store.js …)에 맞는 받은 파일. 목록에 없거나 · 받지 않았거나 · 받은 뒤 바뀌었으면 nil → 앱에 든 파일
        func file(for path: String) -> String? {
            let p = path.hasPrefix("/") ? String(path.dropFirst()) : path
            guard !p.isEmpty, !p.hasPrefix("."), !p.contains(".."), let want = files[p] else { return nil }
            guard let data = try? Data(contentsOf: dir.appendingPathComponent(p), options: .mappedIfSafe) else { return nil }
            return LiveLayer.sha256(data) == want.lowercased() ? dir.appendingPathComponent(p).path : nil
        }
    }

    static func read(_ u: URL) -> String {
        return (try? String(contentsOf: u, encoding: .utf8))?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    }

    static func write(_ u: URL, _ s: String) {
        try? s.write(to: u, atomically: true, encoding: .utf8)
    }

    static func okId(_ s: String) -> Bool {
        return !s.isEmpty && s.count <= 80 && s != "." && s != ".." && s.range(of: "^[A-Za-z0-9._-]+$", options: .regularExpression) != nil
    }

    static func isDir(_ u: URL) -> Bool {
        var d: ObjCBool = false
        return FileManager.default.fileExists(atPath: u.path, isDirectory: &d) && d.boolValue
    }

    static func sha256(_ d: Data) -> String {
        return SHA256.hash(data: d).map { String(format: "%02x", $0) }.joined()
    }

    /// root = Library/live · build = 앱 빌드 번호 · baseAt = 앱에 든 판을 만든 시각(live-base.json 의 at)
    static func prepare(root r: URL, build: String, baseAt: Int64) -> Layer? {
        let fm = FileManager.default
        let native = r.appendingPathComponent("native")
        if !build.isEmpty && read(native) != build {   // 처음 설치 · 새 앱 빌드 → 앱에 든 판으로 시작 (옛 파일과 섞이지 않게)
            try? fm.removeItem(at: r)
            try? fm.createDirectory(at: r, withIntermediateDirectories: true)
            write(native, build)
            return nil
        }
        guard isDir(r) else { return nil }
        let next = r.appendingPathComponent("next"), active = r.appendingPathComponent("active")
        let trial = r.appendingPathComponent("trial"), bad = r.appendingPathComponent("bad")
        func reject(_ id: String) {
            let old = read(bad)
            write(bad, old.isEmpty ? id : old + "\n" + id)
            try? fm.removeItem(at: active)
            try? fm.removeItem(at: trial)
        }
        if fm.fileExists(atPath: next.path) {
            let id = read(next)
            try? fm.removeItem(at: next)
            if id == "-" {
                try? fm.removeItem(at: active)
                try? fm.removeItem(at: trial)
            } else if okId(id) && isDir(r.appendingPathComponent(id)) {
                write(active, id)
                write(trial, "0")
            }
        } else if fm.fileExists(atPath: trial.path) {
            let n = Int(read(trial)) ?? 9
            if n >= 1 { reject(read(active)) } else { write(trial, String(n + 1)) }
        }
        let id = read(active)
        guard okId(id) else { return nil }
        let d = r.appendingPathComponent(id)
        guard isDir(d) else { return nil }
        guard let files = verify(root: r, dir: d, id: id, build: build, baseAt: baseAt) else { reject(id); return nil }
        return Layer(dir: d, files: files)
    }

    /// .m.json(서명한 글자 그대로) + .m.sig(ECDSA P-256 · SHA-256 · r||s base64). 통과하면 파일별 sha256 표
    static func verify(root: URL, dir: URL, id: String, build: String, baseAt: Int64) -> [String: String]? {
        guard let text = try? Data(contentsOf: dir.appendingPathComponent(".m.json")),
              let raw = Data(base64Encoded: read(dir.appendingPathComponent(".m.sig"))), raw.count == 64,
              let der = Data(base64Encoded: pub),
              let key = try? P256.Signing.PublicKey(derRepresentation: der),
              let sig = try? P256.Signing.ECDSASignature(rawRepresentation: raw),
              key.isValidSignature(sig, for: text),
              let m = (try? JSONSerialization.jsonObject(with: text)) as? [String: Any],
              m["id"] as? String == id,
              let files = m["files"] as? [String: String] else { return nil }
        if let b = Int64(build), b < ((m["minNative"] as? NSNumber)?.int64Value ?? 0) { return nil }
        let at = (m["at"] as? NSNumber)?.int64Value ?? 0
        let seenFile = root.appendingPathComponent("seen")
        let seen = max(Int64(read(seenFile)) ?? 0, baseAt)
        guard at > 0, at >= seen else { return nil }   // 옛 판으로 되돌리기 막기
        if at > seen { write(seenFile, String(at)) }
        return files
    }
}
