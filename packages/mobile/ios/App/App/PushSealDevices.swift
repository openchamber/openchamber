import Capacitor
import Foundation

/// Stores the account push device ids the notification service extension tries as additional
/// data when it opens a `v2.` sealed push (NotificationService.openSealedTextV2). Written to the
/// App Group as a JSON array because the extension runs in its own process. Registered in
/// BridgeViewController.capacitorDidLoad.
@objc(PushSealDevicesPlugin)
public class PushSealDevicesPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "PushSealDevicesPlugin"
    public let jsName = "PushSealDevices"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "set", returnType: CAPPluginReturnPromise),
    ]

    @objc func set(_ call: CAPPluginCall) {
        guard let deviceIds = call.getArray("deviceIds", String.self) else {
            call.reject("Expected deviceIds")
            return
        }
        guard let defaults = UserDefaults(suiteName: "group.com.openchamber.app"),
              let data = try? JSONSerialization.data(withJSONObject: deviceIds),
              let json = String(data: data, encoding: .utf8) else {
            call.reject("App Group unavailable")
            return
        }
        defaults.set(json, forKey: "pushSealDeviceIdsV2")
        call.resolve()
    }
}
