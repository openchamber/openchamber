import AppKit
import Foundation
import UserNotifications

struct Notice: Decodable {
    let title: String
    let body: String?
    let url: String?
    let tag: String?
}

func report(_ message: String) {
    FileHandle.standardError.write(Data("\(message)\n".utf8))
}

final class NotifierDelegate: NSObject, NSApplicationDelegate, UNUserNotificationCenterDelegate {
    private let center = UNUserNotificationCenter.current()
    private let posting = CommandLine.arguments.contains("--post")
    private var pending = 0
    private var inputEnded = false

    func applicationDidFinishLaunching(_ notification: Notification) {
        center.delegate = self
        if posting {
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

    private func post(_ notice: Notice) {
        let content = UNMutableNotificationContent()
        content.title = notice.title
        content.body = notice.body ?? ""
        content.sound = .default
        if let url = notice.url { content.userInfo = ["url": url] }
        if let tag = notice.tag { content.threadIdentifier = tag }
        let identifier = notice.tag.map { "\($0)-\(UUID().uuidString)" } ?? UUID().uuidString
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
        if response.actionIdentifier == UNNotificationDefaultActionIdentifier,
           let link = response.notification.request.content.userInfo["url"] as? String,
           let url = URL(string: link) {
            NSWorkspace.shared.open(url)
        }
        completionHandler()
        if !posting {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { NSApp.terminate(nil) }
        }
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification, withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        completionHandler([.banner, .list, .sound])
    }
}

let app = NSApplication.shared
let delegate = NotifierDelegate()
app.delegate = delegate
app.setActivationPolicy(.prohibited)
app.run()
