import UIKit
import UniformTypeIdentifiers
import UserNotifications

/// 다른 앱의 공유 창 → 말앤말. 받은 것을 ShareBox 에 담아 두기만 함 – 여기서는 아무 데도 보내지 않음 (인터넷을 쓰지 않음)
/// 보낼 곳은 말앤말을 열어 고름. 애플이 공유 확장에서 앱을 바로 여는 것을 허용하지 않아, 알림을 눌러 열게 함
@objc(ShareViewController)
final class ShareViewController: UIViewController {
    private let label = UILabel(), sub = UILabel(), spin = UIActivityIndicatorView(style: .medium), ok = UIButton(type: .system)
    private let batch = ShareBox.newId(), box = ShareBox.open()
    private var got = [String](), fin = false, job: Task<Void, Never>?

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor.black.withAlphaComponent(0.25)
        let card = UIStackView(arrangedSubviews: [spin, label, sub, ok]); card.axis = .vertical; card.spacing = 12; card.alignment = .fill
        card.isLayoutMarginsRelativeArrangement = true; card.layoutMargins = UIEdgeInsets(top: 22, left: 20, bottom: 14, right: 20)
        card.backgroundColor = .systemBackground; card.layer.cornerRadius = 18; card.translatesAutoresizingMaskIntoConstraints = false
        for (l, f) in [(label, UIFont.TextStyle.headline), (sub, .subheadline)] { l.font = .preferredFont(forTextStyle: f); l.adjustsFontForContentSizeCategory = true; l.numberOfLines = 0; l.textAlignment = .center }
        sub.textColor = .secondaryLabel; label.text = "말앤말에 담는 중이에요"; sub.isHidden = true
        ok.setTitle("취소", for: .normal); ok.titleLabel?.font = .preferredFont(forTextStyle: .headline); ok.heightAnchor.constraint(greaterThanOrEqualToConstant: 44).isActive = true
        ok.addTarget(self, action: #selector(tap), for: .touchUpInside)
        view.addSubview(card); spin.startAnimating()
        let w = card.widthAnchor.constraint(equalToConstant: 320); w.priority = .defaultHigh
        NSLayoutConstraint.activate([w, card.centerXAnchor.constraint(equalTo: view.centerXAnchor), card.centerYAnchor.constraint(equalTo: view.centerYAnchor), card.leadingAnchor.constraint(greaterThanOrEqualTo: view.leadingAnchor, constant: 20)])
        job = Task { @MainActor in await self.take() }
    }

    @objc private func tap() {
        if fin { extensionContext?.completeRequest(returningItems: nil); return }
        job?.cancel(); _ = box?.del(got); extensionContext?.cancelRequest(withError: CocoaError(.userCancelled))   // 담는 중 취소: 담은 것도 지움
    }

    @MainActor private func take() async {
        guard let box = box else { show("담지 못했어요", "말앤말을 새 판으로 바꾼 뒤 다시 해 주세요"); return }
        var texts = [String](), subject: String?, skip = 0
        for it in (extensionContext?.inputItems ?? []).compactMap({ $0 as? NSExtensionItem }) {
            if subject == nil { subject = it.attributedTitle?.string }
            let P = it.attachments ?? []
            for p in P {
                if Task.isCancelled { return }
                if ShareLoad.isText(p) { if let s = await ShareLoad.text(p), !texts.contains(s) { texts.append(s) } else { skip += 1 }; continue }
                if got.count >= ShareBox.maxItems { skip += 1; continue }
                let id = await ShareLoad.file(p, box, batch)
                if Task.isCancelled { if let id = id { _ = box.del([id]) }; return }
                if let id = id { got.append(id) } else { skip += 1 }
            }
            if P.isEmpty, let s = it.attributedContentText?.string, !s.isEmpty { texts.append(s) }
        }
        if let id = box.add(text: texts.joined(separator: "\n"), subject: texts.isEmpty ? nil : subject, batch: batch) { got.append(id) }
        if got.isEmpty { show("가져올 수 있는 것이 없습니다", skip > 0 ? "파일 하나는 100MB까지 담을 수 있어요" : nil); return }
        notify()
        show("말앤말에 담았어요", "아직 아무에게도 보내지 않았어요.\n말앤말을 열어 보낼 곳을 골라 주세요." + (skip > 0 ? "\n\(skip)개는 담지 못했어요. 파일 하나는 100MB, 한 번에 20개까지예요." : ""))
    }

    private func show(_ t: String, _ s: String?) { fin = true; spin.stopAnimating(); spin.isHidden = true; label.text = t; sub.text = s; sub.isHidden = s == nil; ok.setTitle("확인", for: .normal); UIAccessibility.post(notification: .screenChanged, argument: label) }

    /// 알림을 허용한 사람에게만. 무엇을 담았는지는 적지 않음
    private func notify() {
        let c = UNUserNotificationCenter.current()
        c.getNotificationSettings { s in
            guard s.authorizationStatus == .authorized || s.authorizationStatus == .provisional else { return }
            let n = UNMutableNotificationContent(); n.title = "말앤말에 담았어요"; n.body = "눌러서 보낼 곳 고르기"; n.threadIdentifier = "mnm-share"
            c.add(UNNotificationRequest(identifier: "mnm-share", content: n, trigger: nil))
        }
    }
}

/// 공유 창이 준 것 하나를 읽음
enum ShareLoad {
    static func isText(_ p: NSItemProvider) -> Bool {
        if p.hasItemConformingToTypeIdentifier(UTType.fileURL.identifier) { return false }
        if [UTType.image, .movie, .audio, .pdf].contains(where: { p.hasItemConformingToTypeIdentifier($0.identifier) }) { return false }
        return p.hasItemConformingToTypeIdentifier(UTType.url.identifier) || p.hasItemConformingToTypeIdentifier(UTType.plainText.identifier)
    }
    static func text(_ p: NSItemProvider) async -> String? {
        let t = p.hasItemConformingToTypeIdentifier(UTType.url.identifier) ? UTType.url : .plainText
        return await withCheckedContinuation { c in
            p.loadItem(forTypeIdentifier: t.identifier, options: nil) { v, _ in
                let s: String? = (v as? URL).flatMap { $0.isFileURL ? nil : $0.absoluteString } ?? (v as? String) ?? (v as? NSAttributedString)?.string ?? (v as? Data).flatMap { String(data: $0, encoding: .utf8) }
                c.resume(returning: s?.isEmpty == false ? s : nil)
            }
        }
    }
    /// 사진은 JPEG 를 함께 주면 그것을 씀 (HEIC 를 못 여는 휴대폰이 있음)
    static func file(_ p: NSItemProvider, _ box: ShareBox, _ batch: String) async -> String? {
        let T = p.registeredTypeIdentifiers.compactMap { UTType($0) }.filter { $0.conforms(to: .data) && !$0.conforms(to: .url) }
        if let t = T.first(where: { $0.conforms(to: .jpeg) }) ?? T.first {
            let id: String? = await withCheckedContinuation { c in
                _ = p.loadFileRepresentation(forTypeIdentifier: t.identifier) { u, _ in
                    guard let u = u else { c.resume(returning: nil); return }
                    c.resume(returning: box.add(file: u, name: name(p, u, t), type: (UTType(filenameExtension: u.pathExtension) ?? t).preferredMIMEType ?? t.preferredMIMEType, batch: batch))
                }
            }
            if let id = id { return id }
        }
        let any = p.hasItemConformingToTypeIdentifier(UTType.fileURL.identifier) ? UTType.fileURL.identifier : (p.registeredTypeIdentifiers.first ?? UTType.data.identifier)
        return await withCheckedContinuation { c in
            p.loadItem(forTypeIdentifier: any, options: nil) { v, _ in
                if let u = v as? URL, u.isFileURL {
                    let s = u.startAccessingSecurityScopedResource(); defer { if s { u.stopAccessingSecurityScopedResource() } }
                    c.resume(returning: box.add(file: u, name: u.lastPathComponent, type: UTType(filenameExtension: u.pathExtension)?.preferredMIMEType, batch: batch))
                } else if let i = v as? UIImage, let d = i.pngData() { c.resume(returning: box.add(data: d, name: (p.suggestedName ?? "image") + ".png", type: "image/png", batch: batch)) }
                else { c.resume(returning: nil) }
            }
        }
    }
    private static func name(_ p: NSItemProvider, _ u: URL, _ t: UTType) -> String {
        guard let s = p.suggestedName, !s.isEmpty else { return u.lastPathComponent }
        let x = u.pathExtension.isEmpty ? t.preferredFilenameExtension ?? "" : u.pathExtension
        return x.isEmpty || s.lowercased().hasSuffix("." + x.lowercased()) ? s : s + "." + x
    }
}
