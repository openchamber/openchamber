import CryptoKit
import Foundation
import UserNotifications
import WidgetKit

/// Runs on every incoming push that carries `mutable-content: 1` — even when the app is closed
/// — and refreshes the widgets' shared snapshot so the home/lock-screen attention count and
/// unread dot stay current without the app having to foreground. It makes NO network calls:
/// it reads the count the server already put in `aps.badge` and the `sessionId` from the push,
/// updates the App Group snapshot the app wrote, and reloads the widget timelines. The app
/// still overwrites the snapshot with the authoritative full list on its next foreground.
class NotificationService: UNNotificationServiceExtension {
    private static let appGroup = "group.com.openchamber.app"
    private static let snapshotKey = "widgetSnapshot"

    private var contentHandler: ((UNNotificationContent) -> Void)?
    private var bestAttempt: UNMutableNotificationContent?

    override func didReceive(
        _ request: UNNotificationRequest,
        withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void
    ) {
        self.contentHandler = contentHandler
        self.bestAttempt = request.content.mutableCopy() as? UNMutableNotificationContent

        refreshWidgetSnapshot(from: request)
        if let content = bestAttempt {
            // Only a link sealed for this phone may name what a tap opens, as on Android.
            var userInfo = content.userInfo
            if userInfo.removeValue(forKey: "url") != nil { content.userInfo = userInfo }
            openSealedText(into: content, from: request)
        }

        // The push lists notifications handled since the last one; a clearing push may not
        // have reached this phone. Removed before this one shows, which is never in the list.
        PushClearing.removeDelivered(PushClearing.entries(in: request.content.userInfo)) { [weak self] in
            guard let self, let handler = self.contentHandler else { return }
            self.contentHandler = nil
            handler(self.bestAttempt ?? request.content)
        }
    }

    override func serviceExtensionTimeWillExpire() {
        if let handler = contentHandler {
            contentHandler = nil
            handler(bestAttempt ?? UNNotificationContent())
        }
    }

    /// A push from a server that knows this phone's key carries its real title, body and tap link
    /// sealed in `enc` (AES-256-GCM, `v1.` + base64 of nonce||ciphertext||tag) and only a
    /// generic title in the clear, so the relay, Apple and Google never read them. Opens it
    /// with the key the app keeps in the App Group; on any failure the generic text stays.
    /// A push sealed to an OpenChamber account device carries `v2.` instead (openSealedV2).
    /// The account itself sends two kinds sealed under "account" in place of an instance id:
    /// `enrolment` (showEnrolment) and `page` (showPage).
    private func openSealedText(into content: UNMutableNotificationContent, from request: UNNotificationRequest) {
        let pushInfo = request.content.userInfo
        let kind = pushInfo["kind"] as? String
        let fromAccount = kind == "enrolment" || kind == "page"
        let v2Scope = fromAccount ? "account" : pushInfo["instanceId"] as? String
        guard let sealed = pushInfo["enc"] as? String,
              !fromAccount || sealed.hasPrefix("v2."),
              let plaintext = sealed.hasPrefix("v2.") ? Self.openSealedV2(sealed, scope: v2Scope) : Self.openSealedV1(sealed),
              let opened = try? JSONSerialization.jsonObject(with: plaintext) as? [String: Any] else {
            return
        }
        if kind == "enrolment" {
            showEnrolment(opened, into: content)
            return
        }
        if kind == "page" {
            showPage(opened, into: content)
            return
        }
        if let title = opened["title"] as? String, !title.isEmpty {
            content.title = title
        }
        if let body = opened["body"] as? String {
            content.body = body
        }
        // The app's own link a tap follows, such as the pull request a notification names. It
        // travels sealed because it names a repository, so only this phone's key can set it.
        if let url = opened["url"] as? String, url.hasPrefix("openchamber://") {
            var userInfo = content.userInfo
            userInfo["url"] = url
            content.userInfo = userInfo
        }
        if let sessionId = opened["sessionId"] as? String, !sessionId.isEmpty, content.userInfo["sessionId"] == nil {
            var userInfo = content.userInfo
            userInfo["sessionId"] = sessionId
            content.userInfo = userInfo
        }
    }

    /// Another device asks to join the account. The text is built here from the device name
    /// rather than taken from the sealed strings, and a tap opens the account settings.
    private func showEnrolment(_ opened: [String: Any], into content: UNMutableNotificationContent) {
        guard opened["kind"] as? String == "enrolment",
              let deviceName = (opened["deviceName"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines),
              !deviceName.isEmpty else {
            return
        }
        content.title = "Add this new device?"
        content.body = "Add \(deviceName) to your account?"
        var userInfo = content.userInfo
        userInfo["url"] = "openchamber://settings/account"
        content.userInfo = userInfo
    }

    private func showPage(_ opened: [String: Any], into content: UNMutableNotificationContent) {
        guard opened["kind"] as? String == "page",
              let fromName = (opened["fromName"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines),
              !fromName.isEmpty else {
            return
        }
        content.title = "New page"
        content.body = "\(fromName) sent you a page"
        var userInfo = content.userInfo
        userInfo["url"] = "openchamber://pages"
        content.userInfo = userInfo
    }

    private static func openSealedV1(_ sealed: String) -> Data? {
        guard sealed.hasPrefix("v1."),
              let combined = Data(base64Encoded: String(sealed.dropFirst(3))),
              let keyText = UserDefaults(suiteName: appGroup)?.string(forKey: "pushSealKey"),
              let keyData = Data(base64Encoded: keyText), keyData.count == 32,
              let box = try? AES.GCM.SealedBox(combined: combined) else {
            return nil
        }
        return try? AES.GCM.open(box, using: SymmetricKey(data: keyData))
    }

    /// `v2.` + base64 of ephemeralPublicKey (65, uncompressed P-256) || nonce (12) || ciphertext
    /// || tag (16). The key is HKDF-SHA256 (empty salt, info "openchamber-push-v2") over ECDH with
    /// the app's `pushSealKeyV2`; the additional data is "scope.deviceId", tried for each
    /// account device id the app stored in `pushSealDeviceIdsV2`. The scope is the push's
    /// instanceId, or "account" for an account push. A point off the curve fails.
    private static func openSealedV2(_ sealed: String, scope: String?) -> Data? {
        guard let combined = Data(base64Encoded: String(sealed.dropFirst(3))),
              combined.count > 65 + 12 + 16,
              let scope, !scope.isEmpty,
              let defaults = UserDefaults(suiteName: appGroup),
              let keyText = defaults.string(forKey: "pushSealKeyV2"),
              let keyData = Data(base64Encoded: keyText),
              let privateKey = try? P256.KeyAgreement.PrivateKey(rawRepresentation: keyData),
              let idsText = defaults.string(forKey: "pushSealDeviceIdsV2"),
              let deviceIds = (try? JSONSerialization.jsonObject(with: Data(idsText.utf8))) as? [String],
              let ephemeral = try? P256.KeyAgreement.PublicKey(x963Representation: combined.prefix(65)),
              let shared = try? privateKey.sharedSecretFromKeyAgreement(with: ephemeral),
              let nonce = try? AES.GCM.Nonce(data: combined.subdata(in: 65..<77)),
              let box = try? AES.GCM.SealedBox(
                  nonce: nonce,
                  ciphertext: combined.subdata(in: 77..<(combined.count - 16)),
                  tag: combined.subdata(in: (combined.count - 16)..<combined.count)
              ) else {
            return nil
        }
        let key = shared.hkdfDerivedSymmetricKey(
            using: SHA256.self,
            salt: Data(),
            sharedInfo: Data("openchamber-push-v2".utf8),
            outputByteCount: 32
        )
        for deviceId in deviceIds {
            if let plaintext = try? AES.GCM.open(box, using: key, authenticating: Data("\(scope).\(deviceId)".utf8)) {
                return plaintext
            }
        }
        return nil
    }

    private func refreshWidgetSnapshot(from request: UNNotificationRequest) {
        guard let defaults = UserDefaults(suiteName: Self.appGroup) else { return }

        var snapshot: [String: Any] = [
            "runtimeKey": request.content.userInfo["runtimeKey"] as? String ?? "",
            "attentionCount": 0,
            "recentSessions": [],
        ]
        if let json = defaults.string(forKey: Self.snapshotKey),
           let data = json.data(using: .utf8),
           let stored = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
            snapshot = stored
        }

        if let pushRuntimeKey = request.content.userInfo["runtimeKey"] as? String,
           !pushRuntimeKey.isEmpty,
           snapshot["runtimeKey"] as? String != pushRuntimeKey {
            snapshot = [
                "runtimeKey": pushRuntimeKey,
                "attentionCount": 0,
                "recentSessions": [],
            ]
        }

        // Attention count: authoritative server value carried in aps.badge.
        if let badge = request.content.badge as? Int {
            snapshot["attentionCount"] = badge
        }

        // Mark the pushed session unread in the existing recent list (best-effort; the full
        // list/titles only refresh when the app next foregrounds).
        if let sessionId = request.content.userInfo["sessionId"] as? String,
           var sessions = snapshot["recentSessions"] as? [[String: Any]] {
            for index in sessions.indices where sessions[index]["id"] as? String == sessionId {
                sessions[index]["unread"] = true
            }
            snapshot["recentSessions"] = sessions
        }

        if let data = try? JSONSerialization.data(withJSONObject: snapshot),
           let json = String(data: data, encoding: .utf8) {
            defaults.set(json, forKey: Self.snapshotKey)
        }

        WidgetCenter.shared.reloadAllTimelines()
    }
}
