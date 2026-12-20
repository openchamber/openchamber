import AppKit
import Foundation
import UserNotifications

struct Notice: Decodable {
    let title: String
    let body: String?
    let url: String?
    let tag: String?
    let id: String?
    let thread: String?
    let sound: String?
    let silent: Bool?
}

func report(_ message: String) {
    FileHandle.standardError.write(Data("\(message)\n".utf8))
}

final class NotifierDelegate: NSObject, NSApplicationDelegate, UNUserNotificationCenterDelegate {
    private let center = UNUserNotificationCenter.current()
    private let posting = CommandLine.arguments.contains("--post")
    private let removing = CommandLine.arguments.contains("--remove")
    private let authorizing = CommandLine.arguments.contains("--authorize")
    private var pending = 0
    private var inputEnded = false

    func applicationDidFinishLaunching(_ notification: Notification) {
        center.delegate = self
        if authorizing {
            authorize()
        } else if removing {
            DispatchQueue.global(qos: .userInitiated).async { self.removeThreads() }
        } else if posting {
            center.requestAuthorization(options: [.alert, .sound]) { granted, error in
                if let error { report("notification permission failed: \(error.localizedDescription)") }
                if !granted {
                    report("notifications are not allowed for OpenChamber")
                    DispatchQueue.main.async { exit(2) }
                    return
                }
                DispatchQueue.global(qos: .userInitiated).async { self.readNotices() }
            }
        } else {
            DispatchQueue.main.asyncAfter(deadline: .now() + 10) { NSApp.terminate(nil) }
        }
    }

    /// Asks for permission while someone is at the app, and prints the outcome
    /// on stdout: authorized, denied, or unavailable when macOS refuses to ask.
    /// An already decided permission is only read; macOS asks once per bundle.
    private func authorize() {
        let finish = { (status: String) in
            print(status)
            fflush(stdout)
            DispatchQueue.main.async { NSApp.terminate(nil) }
        }
        center.getNotificationSettings { settings in
            switch settings.authorizationStatus {
            case .notDetermined:
                self.center.requestAuthorization(options: [.alert, .sound]) { granted, error in
                    if let error { report("notification permission failed: \(error.localizedDescription)") }
                    finish(granted ? "authorized" : error == nil ? "denied" : "unavailable")
                }
            case .denied:
                finish("denied")
            default:
                finish("authorized")
            }
        }
    }

    private func readNotices() {
        while let line = readLine(strippingNewline: true) {
            guard let data = line.data(using: .utf8), let notice = try? JSONDecoder().decode(Notice.self, from: data) else {
                report("ignored a notice that is not valid JSON")
                continue
            }
            DispatchQueue.main.async { self.post(notice) }
        }
        DispatchQueue.main.async {
            self.inputEnded = true
            self.finishIfDone()
        }
    }

    private func removeThreads() {
        var threads = Set<String>()
        while let line = readLine(strippingNewline: true) {
            if !line.isEmpty { threads.insert(line) }
        }
        center.getDeliveredNotifications { delivered in
            let ids = delivered
                .filter { threads.contains($0.request.content.threadIdentifier) }
                .map { $0.request.identifier }
            self.center.removeDeliveredNotifications(withIdentifiers: ids)
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { NSApp.terminate(nil) }
        }
    }

    private func post(_ notice: Notice) {
        let content = UNMutableNotificationContent()
        content.title = notice.title
        content.body = notice.body ?? ""
        content.sound = notice.silent == true ? nil : notice.sound.map { UNNotificationSound(named: UNNotificationSoundName($0)) } ?? .default
        if let url = notice.url { content.userInfo = ["url": url] }
        if let thread = notice.thread ?? notice.tag { content.threadIdentifier = thread }
        let identifier = notice.id ?? notice.tag.map { "\($0)-\(UUID().uuidString)" } ?? UUID().uuidString
        pending += 1
        center.add(UNNotificationRequest(identifier: identifier, content: content, trigger: nil)) { error in
            if let error { report("could not show a notification: \(error.localizedDescription)") }
            DispatchQueue.main.async {
                self.pending -= 1
                self.finishIfDone()
            }
        }
    }

    private func finishIfDone() {
        guard inputEnded, pending == 0 else { return }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { NSApp.terminate(nil) }
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse, withCompletionHandler completionHandler: @escaping () -> Void) {
        guard response.actionIdentifier == UNNotificationDefaultActionIdentifier,
              let link = response.notification.request.content.userInfo["url"] as? String,
              let url = URL(string: link) else {
            completionHandler()
            finishClick()
            return
        }
        let owner = Bundle.main.bundleURL.deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
        guard owner.pathExtension == "app" else {
            NSWorkspace.shared.open(url)
            completionHandler()
            finishClick()
            return
        }
        NSWorkspace.shared.open([url], withApplicationAt: owner, configuration: NSWorkspace.OpenConfiguration()) { _, error in
            if let error { report("could not open \(owner.lastPathComponent): \(error.localizedDescription)") }
            DispatchQueue.main.async {
                completionHandler()
                self.finishClick()
            }
        }
    }

    private func finishClick() {
        if posting || removing { return }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { NSApp.terminate(nil) }
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification, withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        completionHandler([.banner, .list, .sound])
    }
}

let app = NSApplication.shared
let delegate = NotifierDelegate()
app.delegate = delegate
// Accessory, as LSUIElement declares: no Dock icon or menu bar, but still an
// app macOS may show the permission request for. A background-only
// (.prohibited) process can be refused the request without it ever appearing.
app.setActivationPolicy(.accessory)
app.run()
