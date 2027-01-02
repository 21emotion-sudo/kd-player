import Foundation

/// 전화 화면(CallKit)의 판단만 모음 – Foundation 만 써서 맥에서 바로 시험함 (app/ios/tests/MnmRingRuleTest.swift)
enum MnmRingRule {
    static let plain = "말앤말 음성 통화"

    /// 전화 알림 내용 → 번호표. 모양이 다르거나 60초 넘게 지난 것은 nil (울리지 않음)
    static func callId(_ p: [AnyHashable: Any], now: Double) -> String? {
        guard (p["t"] as? String) == "call", let id = p["id"] as? String, okId(id) else { return nil }
        let at = (p["at"] as? String).flatMap(Double.init) ?? (p["at"] as? NSNumber)?.doubleValue ?? 0
        return abs(now - at) <= 60000 ? id : nil
    }

    static func okId(_ s: String) -> Bool { s.utf8.count == 32 && s.utf8.allSatisfy { ($0 >= 48 && $0 <= 57) || ($0 >= 65 && $0 <= 90) || ($0 >= 97 && $0 <= 122) || $0 == 45 || $0 == 95 } }

    /// 웹이 알려 준 주소 틀(…/ring?id={id}) → 진짜 주소. https 만
    static func url(_ tpl: String, _ id: String, up: Bool = false) -> URL? {
        guard okId(id), tpl.hasPrefix("https://"), tpl.hasSuffix("/ring?id={id}") else { return nil }
        let base = String(tpl.dropLast("/ring?id={id}".count))
        return URL(string: base + (up ? "/ring/up?id=" : "/ring?id=") + id)
    }

    /// 서버가 준 이름 → 화면 글. 보안 대화방은 이름을 안 보이고, 이름을 못 받으면(이름 숨기기 설정 포함) 앱 이름만
    static func title(_ j: [String: Any]?) -> String {
        guard let j = j else { return plain }
        if (j["sec"] as? Bool) == true { return "보안 대화방 통화" }
        let s = ((j["name"] as? String) ?? "").components(separatedBy: CharacterSet.controlCharacters.union(.newlines)).joined(separator: " ").trimmingCharacters(in: .whitespaces)
        return s.isEmpty ? plain : String(s.prefix(40))
    }

    /// 아직 울리는 전화인지 2초마다 물은 답 모음. 404 가 두 번 이어지면 끝난 전화이거나 내 전화가 아님 (같은 휴대폰을 쓰던 앞 사람의 전화)
    /// 서버는 알림을 보내기 전에 번호표를 만들어 두므로 내 전화면 처음부터 204 (서버 1.12.5). 인터넷 끊김 · 서버 오류는 세지 않음
    struct Alive {
        private var gone = 0
        mutating func ended(_ code: Int) -> Bool {
            if code == 204 { gone = 0 } else if code == 404 { gone += 1 }
            return gone >= 2
        }
    }
}
