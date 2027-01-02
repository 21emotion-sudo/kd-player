import Intents
import UIKit
import UniformTypeIdentifiers
import UserNotifications

/// 다른 앱의 공유 창 → 말앤말. 받은 것을 ShareBox 에 담고, 보낼 친구 · 대화방을 여기서 고름 (1.0.25). 여기서는 아무 데도 보내지 않음 (인터넷 · 로그인 · 열쇠를 쓰지 않음)
/// 애플이 공유 확장에서 앱을 바로 여는 것을 허용하지 않아, 알림을 누르거나 말앤말을 열면 고른 곳으로 보냄
/// 목록(ShareTo)이 비었으면 – 로그인 전 · 예전 화면 – 1.0.24 처럼 담기만 하고 말앤말에서 고름
@objc(ShareViewController)
final class ShareViewController: UIViewController, UITableViewDataSource, UITableViewDelegate, UISearchBarDelegate {
    private let card = UIStackView(), label = UILabel(), sub = UILabel(), spin = UIActivityIndicatorView(style: .medium), ok = UIButton(type: .system)
    private let panel = UIView(), find = UISearchBar(), tabs = UISegmentedControl(items: ["전체", "친구", "최근 공유"]), table = UITableView(frame: .zero, style: .plain), none = UILabel(), me = UIButton(type: .system), go = UIButton(type: .system), no = UIButton(type: .system)
    private let batch = ShareBox.newId(), book = ShareTo.open()
    private var box = ShareBox.open(), who = ""   // who: 공유 창을 띄울 때의 계정 표
    private var got = [String](), skip = 0, fin = false, closed = false, job: Task<Void, Never>?
    private var all = [ShareTo.Target](), recent = [String](), rows = [(String, [ShareTo.Target])](), pick = [String](), low: NSLayoutConstraint?, high: NSLayoutConstraint?
    private let pics = NSCache<NSString, UIImage>()

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor.black.withAlphaComponent(0.25)
        makeCard()
        if box != nil, let b = book?.book() { all = b.items; who = b.o }; box?.hold = !all.isEmpty; recent = book?.recent() ?? []
        if all.isEmpty { card.isHidden = false } else {
            if let k = (extensionContext?.intent as? INSendMessageIntent)?.conversationIdentifier, all.contains(where: { $0.k == k }) { pick = [k] }   // 공유 창 윗줄에서 사람을 바로 눌렀음
            makePanel(); reload()
        }
        job = Task { @MainActor in await self.take() }
    }
    /// 고르지 않고 쓸어내려 닫음: 담은 것도 지움
    override func viewDidDisappear(_ animated: Bool) { super.viewDidDisappear(animated); if !fin && !closed { drop() } }
    private func drop() { closed = true; job?.cancel(); _ = box?.del(got) }

    // MARK: 알림 카드
    private func makeCard() {
        [spin, label, sub, ok].forEach(card.addArrangedSubview); card.axis = .vertical; card.spacing = 12; card.alignment = .fill; card.isHidden = true
        card.isLayoutMarginsRelativeArrangement = true; card.layoutMargins = UIEdgeInsets(top: 22, left: 20, bottom: 14, right: 20)
        card.backgroundColor = .systemBackground; card.layer.cornerRadius = 18; card.translatesAutoresizingMaskIntoConstraints = false
        for (l, f) in [(label, UIFont.TextStyle.headline), (sub, .subheadline)] { l.font = .preferredFont(forTextStyle: f); l.adjustsFontForContentSizeCategory = true; l.numberOfLines = 0; l.textAlignment = .center }
        sub.textColor = .secondaryLabel; label.text = "말앤말에 담는 중이에요"; sub.isHidden = true
        ok.setTitle("취소", for: .normal); ok.titleLabel?.font = .preferredFont(forTextStyle: .headline); ok.heightAnchor.constraint(greaterThanOrEqualToConstant: 44).isActive = true
        ok.addTarget(self, action: #selector(tap), for: .touchUpInside)
        view.addSubview(card); spin.startAnimating()
        let w = card.widthAnchor.constraint(equalToConstant: 320); w.priority = .defaultHigh
        NSLayoutConstraint.activate([w, card.centerXAnchor.constraint(equalTo: view.centerXAnchor), card.centerYAnchor.constraint(equalTo: view.centerYAnchor), card.leadingAnchor.constraint(greaterThanOrEqualTo: view.leadingAnchor, constant: 20)])
    }
    @objc private func tap() { if fin { extensionContext?.completeRequest(returningItems: nil) } else { quit() } }
    @objc private func quit() { drop(); extensionContext?.cancelRequest(withError: CocoaError(.userCancelled)) }   // 담는 중 취소: 담은 것도 지움
    private func show(_ t: String, _ s: String?) {
        fin = true; view.endEditing(true); panel.isHidden = true; card.isHidden = false; spin.stopAnimating(); spin.isHidden = true
        label.text = t; sub.text = s; sub.isHidden = s == nil; ok.setTitle("확인", for: .normal); UIAccessibility.post(notification: .screenChanged, argument: label)
    }

    // MARK: 고르는 화면
    private func makePanel() {
        panel.backgroundColor = .systemBackground; panel.layer.cornerRadius = 22; panel.layer.maskedCorners = [.layerMinXMinYCorner, .layerMaxXMinYCorner]; panel.clipsToBounds = true
        find.placeholder = "친구, 대화방 찾기 (초성 가능)"; find.searchBarStyle = .minimal; find.delegate = self; find.autocorrectionType = .no; find.returnKeyType = .done; find.enablesReturnKeyAutomatically = false
        tabs.selectedSegmentIndex = 0; tabs.addTarget(self, action: #selector(reload), for: .valueChanged)
        table.dataSource = self; table.delegate = self; table.rowHeight = UITableView.automaticDimension; table.estimatedRowHeight = 60; table.keyboardDismissMode = .onDrag; table.separatorStyle = .none
        none.textAlignment = .center; none.textColor = .secondaryLabel; none.numberOfLines = 0; none.font = .preferredFont(forTextStyle: .subheadline); none.adjustsFontForContentSizeCategory = true
        me.isHidden = !all.contains { $0.kind == "me" }; me.addTarget(self, action: #selector(toMe), for: .touchUpInside); go.addTarget(self, action: #selector(send), for: .touchUpInside)
        no.setTitle("취소", for: .normal); no.addTarget(self, action: #selector(quit), for: .touchUpInside)
        for b in [me, go, no] { b.titleLabel?.adjustsFontForContentSizeCategory = true; b.titleLabel?.font = .preferredFont(forTextStyle: .headline); b.heightAnchor.constraint(greaterThanOrEqualToConstant: 48).isActive = true }
        let bar = UIStackView(arrangedSubviews: [no, me, go]); bar.spacing = 10; bar.isLayoutMarginsRelativeArrangement = true; bar.layoutMargins = UIEdgeInsets(top: 8, left: 16, bottom: 8, right: 16)
        [no, me].forEach { $0.setContentHuggingPriority(.required, for: .horizontal); $0.setContentCompressionResistancePriority(.required, for: .horizontal) }
        let seg = UIStackView(arrangedSubviews: [tabs]); seg.isLayoutMarginsRelativeArrangement = true; seg.layoutMargins = UIEdgeInsets(top: 0, left: 16, bottom: 6, right: 16)
        let col = UIStackView(arrangedSubviews: [find, seg, table, bar]); col.axis = .vertical; col.translatesAutoresizingMaskIntoConstraints = false
        panel.translatesAutoresizingMaskIntoConstraints = false; panel.addSubview(col); view.addSubview(panel)
        low = panel.topAnchor.constraint(equalTo: view.bottomAnchor, constant: 0); high = panel.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor, constant: 10); low?.isActive = true
        NSLayoutConstraint.activate([panel.leadingAnchor.constraint(equalTo: view.leadingAnchor), panel.trailingAnchor.constraint(equalTo: view.trailingAnchor), panel.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            col.topAnchor.constraint(equalTo: panel.topAnchor, constant: 10), col.leadingAnchor.constraint(equalTo: panel.leadingAnchor), col.trailingAnchor.constraint(equalTo: panel.trailingAnchor), col.bottomAnchor.constraint(equalTo: view.keyboardLayoutGuide.topAnchor)])
    }
    override func viewDidLayoutSubviews() { super.viewDidLayoutSubviews(); let h = -(view.bounds.height * 0.68).rounded(); if low?.constant != h { low?.constant = h } }   // 카카오톡처럼 아래에서 2/3
    private func grow(_ on: Bool) { low?.isActive = false; high?.isActive = false; (on ? high : low)?.isActive = true; UIView.animate(withDuration: 0.25) { self.view.layoutIfNeeded() } }
    func searchBarTextDidBeginEditing(_ b: UISearchBar) { grow(true) }
    func searchBarTextDidEndEditing(_ b: UISearchBar) { grow(false) }
    func searchBarSearchButtonClicked(_ b: UISearchBar) { b.resignFirstResponder() }
    func searchBar(_ b: UISearchBar, textDidChange t: String) { reload() }

    @objc private func reload() {
        rows = ShareTo.sections(all, recent: recent, tab: tabs.selectedSegmentIndex, query: find.text ?? "")
        none.text = !(find.text ?? "").isEmpty ? "찾는 이름이 없어요" : tabs.selectedSegmentIndex == 2 ? "아직 공유한 곳이 없어요" : "친구나 대화방이 없어요"; table.backgroundView = rows.isEmpty ? none : nil
        table.reloadData(); paint()
    }
    private func paint() {
        let k = all.first { $0.kind == "me" }?.k, on = k.map { pick.contains($0) } ?? false
        me.setTitle(on ? "✓ 나에게" : "나에게", for: .normal); me.accessibilityTraits = on ? [.button, .selected] : .button
        var c = UIButton.Configuration.filled(); c.title = pick.isEmpty ? "보낼 곳을 골라 주세요" : pick.count == 1 ? "보내기" : "\(pick.count)곳에 보내기"; c.cornerStyle = .large; c.baseBackgroundColor = UIColor(red: 0.13, green: 0.35, blue: 0.62, alpha: 1); go.configuration = c; go.isEnabled = !pick.isEmpty
    }
    private func flip(_ k: String) {
        if let i = pick.firstIndex(of: k) { pick.remove(at: i) } else if pick.count < ShareTo.maxPick { pick.append(k) } else { UINotificationFeedbackGenerator().notificationOccurred(.warning); UIAccessibility.post(notification: .announcement, argument: "한 번에 \(ShareTo.maxPick)곳까지 고를 수 있어요") }
        paint()
    }
    @objc private func toMe() { if let k = all.first(where: { $0.kind == "me" })?.k { flip(k) } }

    func numberOfSections(in t: UITableView) -> Int { rows.count }
    func tableView(_ t: UITableView, numberOfRowsInSection s: Int) -> Int { rows[s].1.count }
    func tableView(_ t: UITableView, titleForHeaderInSection s: Int) -> String? { rows[s].0 }
    func tableView(_ t: UITableView, cellForRowAt i: IndexPath) -> UITableViewCell {
        let c = t.dequeueReusableCell(withIdentifier: "c") ?? UITableViewCell(style: .default, reuseIdentifier: "c"), x = rows[i.section].1[i.row], on = pick.contains(x.k)
        var v = UIListContentConfiguration.cell(); v.text = (x.lock ? "🔒 " : "") + x.n + (x.kind == "room" && x.mem > 2 ? "  \(x.mem)" : ""); v.textProperties.numberOfLines = 2
        v.image = face(x); v.imageProperties.maximumSize = CGSize(width: 44, height: 44); v.imageProperties.cornerRadius = 16; c.contentConfiguration = v; c.selectionStyle = .none
        let m = UIImageView(image: UIImage(systemName: on ? "checkmark.circle.fill" : "circle")); m.tintColor = on ? .systemBlue : .tertiaryLabel; c.accessoryView = m; m.sizeToFit()
        c.accessibilityLabel = x.n + (x.lock ? ", 잠긴 대화방" : ""); c.accessibilityTraits = on ? [.button, .selected] : .button; return c
    }
    func tableView(_ t: UITableView, didSelectRowAt i: IndexPath) { flip(rows[i.section].1[i.row].k); t.reloadData() }
    /// 사진이 없으면 이름 첫 글자
    private func face(_ x: ShareTo.Target) -> UIImage {
        if let p = pics.object(forKey: x.k as NSString) { return p }
        let s = CGSize(width: 44, height: 44), src = x.photo.flatMap(UIImage.init(data:))
        let p = UIGraphicsImageRenderer(size: s).image { g in
            if let u = src, u.size.width > 0, u.size.height > 0 { let r = max(44 / u.size.width, 44 / u.size.height), w = u.size.width * r, h = u.size.height * r; u.draw(in: CGRect(x: (44 - w) / 2, y: (44 - h) / 2, width: w, height: h)); return }
            UIColor(hue: CGFloat(x.k.utf8.reduce(0) { ($0 &* 31 &+ Int($1)) & 0xffff } % 360) / 360, saturation: 0.35, brightness: 0.72, alpha: 1).setFill(); g.fill(CGRect(origin: .zero, size: s))
            let a: [NSAttributedString.Key: Any] = [.font: UIFont.systemFont(ofSize: 20, weight: .semibold), .foregroundColor: UIColor.white], t = String(x.n.prefix(1)) as NSString, z = t.size(withAttributes: a); t.draw(at: CGPoint(x: (44 - z.width) / 2, y: (44 - z.height) / 2), withAttributes: a)
        }
        pics.setObject(p, forKey: x.k as NSString); return p
    }

    /// 담기가 끝나기를 기다렸다가 보낼 곳을 적음
    @objc private func send() {
        guard !pick.isEmpty, let box = box else { return }; let to = pick
        view.endEditing(true); panel.isHidden = true; card.isHidden = false
        Task { @MainActor in
            await self.job?.value; if self.closed || self.fin { return }
            guard self.book?.still(self.who, to) == true, box.send(self.batch, to: to, o: self.who, n: self.got.count) else { _ = box.del(self.got); self.show("담지 못했어요", "다시 공유해 주세요"); return }
            self.book?.used(to); self.notify("눌러서 보내기")
            let n = self.all.first { $0.k == to[0] }.map { $0.kind == "me" ? "나에게" : $0.n } ?? ""
            self.show("거의 다 됐어요", "말앤말을 열면 \(to.count == 1 ? "‘\(n)’ 대화방" : "고른 \(to.count)곳")으로 보내요.\n하루 안에 열어 주세요." + self.left())
        }
    }

    // MARK: 담기
    private func left() -> String { skip > 0 ? "\n\(skip)개는 담지 못했어요. 파일 하나는 100MB, 한 번에 20개까지예요." : "" }
    @MainActor private func take() async {
        guard let box = box else { show("담지 못했어요", "말앤말을 새 판으로 바꾼 뒤 다시 해 주세요"); return }
        var texts = [String](), subject: String?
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
        if Task.isCancelled { return }
        if let id = box.add(text: texts.joined(separator: "\n"), subject: texts.isEmpty ? nil : subject, batch: batch) { got.append(id) }
        if got.isEmpty { show("가져올 수 있는 것이 없습니다", skip > 0 ? "파일 하나는 100MB까지 담을 수 있어요" : nil); return }
        if !all.isEmpty { return }   // 고르는 화면이 떠 있음 → send()
        notify("눌러서 보낼 곳 고르기")
        show("말앤말에 담았어요", "아직 아무에게도 보내지 않았어요.\n말앤말을 열어 보낼 곳을 골라 주세요." + left())
    }

    /// 알림을 허용한 사람에게만. 무엇을 누구에게 보내는지는 적지 않음
    private func notify(_ body: String) {
        let c = UNUserNotificationCenter.current()
        c.getNotificationSettings { s in
            guard s.authorizationStatus == .authorized || s.authorizationStatus == .provisional else { return }
            let n = UNMutableNotificationContent(); n.title = "말앤말에 담았어요"; n.body = body; n.threadIdentifier = "mnm-share"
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
