import AppKit
import CoreGraphics
import Darwin
import IOKit

let args = CommandLine.arguments.dropFirst().compactMap { Int32($0) }
let tracked = args.dropFirst()
let appPID = args.first ?? -1
let hid = IOServiceGetMatchingService(kIOMainPortDefault, IOServiceMatching("IOHIDSystem"))
defer { if hid != 0 { IOObjectRelease(hid) } }
var timebase = mach_timebase_info_data_t()
mach_timebase_info(&timebase)
let secondsPerTick = Double(timebase.numer) / Double(timebase.denom) / 1e9
repeat {
    let current = NSWorkspace.shared.frontmostApplication?.processIdentifier ?? -1
    let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
    let own = windows.filter { ($0[kCGWindowOwnerPID as String] as? NSNumber)?.int32Value == appPID && ($0[kCGWindowLayer as String] as? NSNumber)?.intValue == 0 }
    var cpu = [String: Double]()
    for pid in tracked {
        var entry = rusage_info_v4()
        let rc = withUnsafeMutablePointer(to: &entry) { slot in
            slot.withMemoryRebound(to: rusage_info_t?.self, capacity: 1) { proc_pid_rusage(pid, RUSAGE_INFO_V4, $0) }
        }
        if rc == 0 { cpu[String(pid)] = Double(entry.ri_user_time + entry.ri_system_time) * secondsPerTick }
    }
    let idle = IORegistryEntryCreateCFProperty(hid, "HIDIdleTime" as CFString, kCFAllocatorDefault, 0)?.takeRetainedValue() as? NSNumber
    let idleSeconds: Any = idle.map { ($0.doubleValue / 1e9) as Any } ?? NSNull()
    let result: [String: Any] = ["hidIdleSeconds": idleSeconds, "at": Date().timeIntervalSince1970 * 1000, "frontPid": current, "bounds": own.compactMap { $0[kCGWindowBounds as String] }, "cpu": cpu]
    let data = try JSONSerialization.data(withJSONObject: result, options: [.sortedKeys])
    print(String(decoding: data, as: UTF8.self)); fflush(stdout)
    if tracked.isEmpty { break }
    usleep(100_000)
} while true
