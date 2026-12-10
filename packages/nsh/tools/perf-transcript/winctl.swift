// winctl: what the transcript perf series needs from the window server.
//   winctl window <pid> <timeoutMs>        waits for the pid's first on-screen window; prints
//                                           `<epochMs> <windowId> <x> <y> <w> <h>`
//   winctl raise <pid>                      brings the app to the front
//   winctl select <pid> <x1> <y1> <x2> <y2> a mouse drag from one screen point to another, posted to the pid
//   winctl key <pid> <keycode> [cmd]        a key press posted to the pid (8 with cmd: Copy)
//   winctl idle                             seconds since the last user input
import AppKit
import CoreGraphics
import Foundation

let args = Array(CommandLine.arguments.dropFirst())
func epochMs() -> Int { Int(Date().timeIntervalSince1970 * 1000) }

func onScreenWindow(_ pid: pid_t) -> (Int, CGRect)? {
    guard let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] else { return nil }
    for info in list {
        guard (info[kCGWindowOwnerPID as String] as? Int32) == pid, (info[kCGWindowLayer as String] as? Int) == 0 else { continue }
        let id = info[kCGWindowNumber as String] as? Int ?? 0
        var rect = CGRect.zero
        if let bounds = info[kCGWindowBounds as String] as? [String: Any] {
            rect = CGRect(dictionaryRepresentation: bounds as CFDictionary) ?? .zero
        }
        if rect.width > 100 { return (id, rect) }
    }
    return nil
}

guard let command = args.first else { exit(2) }
switch command {
case "window":
    guard args.count >= 3, let pid = Int32(args[1]), let timeout = Double(args[2]) else { exit(2) }
    let start = Date()
    while Date().timeIntervalSince(start) * 1000 < timeout {
        if let (id, r) = onScreenWindow(pid) {
            print("\(epochMs()) \(id) \(Int(r.minX)) \(Int(r.minY)) \(Int(r.width)) \(Int(r.height))")
            exit(0)
        }
        usleep(2000)
    }
    exit(4)
case "raise":
    guard args.count >= 2, let pid = Int32(args[1]), let app = NSRunningApplication(processIdentifier: pid) else { exit(2) }
    app.activate(options: [.activateAllWindows])
    usleep(300_000)
    print(NSWorkspace.shared.frontmostApplication?.processIdentifier == pid ? "front" : "not-front")
case "select":
    guard args.count >= 6, let pid = Int32(args[1]), let x1 = Double(args[2]), let y1 = Double(args[3]), let x2 = Double(args[4]), let y2 = Double(args[5]) else { exit(2) }
    let src = CGEventSource(stateID: .privateState)
    let from = CGPoint(x: x1, y: y1), to = CGPoint(x: x2, y: y2)
    func post(_ type: CGEventType, _ at: CGPoint) {
        if let e = CGEvent(mouseEventSource: src, mouseType: type, mouseCursorPosition: at, mouseButton: .left) {
            e.setIntegerValueField(.mouseEventClickState, value: 1)
            e.postToPid(pid)
        }
    }
    post(.mouseMoved, from)
    usleep(50_000)
    post(.leftMouseDown, from)
    usleep(80_000)
    let steps = 20
    for step in 1...steps {
        let t = Double(step) / Double(steps)
        post(.leftMouseDragged, CGPoint(x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t))
        usleep(16_000)
    }
    post(.leftMouseUp, to)
case "key":
    guard args.count >= 3, let pid = Int32(args[1]), let code = UInt16(args[2]) else { exit(2) }
    let src = CGEventSource(stateID: .privateState)
    let flags: CGEventFlags = args.count > 3 && args[3] == "cmd" ? .maskCommand : []
    for down in [true, false] {
        if let e = CGEvent(keyboardEventSource: src, virtualKey: code, keyDown: down) {
            e.flags = flags
            e.postToPid(pid)
        }
        usleep(30_000)
    }
case "scroll":
    // The 03.12 stimulus: pixel wheel events of `px` every `interval` ms posted to the pid at
    // (fx, fy) of its window, the direction flipping every `span` posted pixels.
    guard args.count >= 6, let pid = Int32(args[1]), let seconds = Double(args[2]), let px = Int32(args[3]),
          let interval = Double(args[4]), let span = Int(args[5]) else { exit(2) }
    let fx = args.count > 6 ? Double(args[6])! : 0.62
    let fy = args.count > 7 ? Double(args[7])! : 0.5
    guard let (_, frame) = onScreenWindow(pid) else { exit(4) }
    let point = CGPoint(x: frame.minX + frame.width * fx, y: frame.minY + frame.height * fy)
    let src = CGEventSource(stateID: .privateState)
    if let move = CGEvent(mouseEventSource: src, mouseType: .mouseMoved, mouseCursorPosition: point, mouseButton: .left) { move.postToPid(pid) }
    var direction: Int32 = -1
    var travelled = 0, events = 0, reversals = 0
    let start = Date()
    while Date().timeIntervalSince(start) < seconds {
        if travelled >= span { direction = -direction; travelled = 0; reversals += 1 }
        if let e = CGEvent(scrollWheelEvent2Source: src, units: .pixel, wheelCount: 1, wheel1: -direction * px, wheel2: 0, wheel3: 0) {
            e.location = point
            e.postToPid(pid)
        }
        travelled += Int(px); events += 1
        Thread.sleep(forTimeInterval: interval / 1000)
    }
    print("{\"events\":\(events),\"reversals\":\(reversals),\"point\":[\(Int(point.x)),\(Int(point.y))]}")
case "idle":
    let seconds = CGEventSource.secondsSinceLastEventType(.hidSystemState, eventType: CGEventType(rawValue: ~0)!)
    print(Int(seconds))
default:
    exit(2)
}
