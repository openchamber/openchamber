import Capacitor
import Foundation
import Photos

/// Saves a picture the page holds to Photos with add-only access. The bytes are checked
/// (PictureBytes.swift) before iOS is asked for access. `save` resolves `{ status: "saved" }`
/// once Photos confirms the new asset and rejects with the result as the error code otherwise.
/// Registered in BridgeViewController.capacitorDidLoad, whose bridge handler only takes
/// messages from the app's own document.
@objc(PictureSavePlugin)
public class PictureSavePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "PictureSavePlugin"
    public let jsName = "PictureSave"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "save", returnType: CAPPluginReturnPromise),
    ]

    private enum Result: String {
        case saved, denied, unsupported, busy, failed
        case storageFull = "storage-full"

        var message: String {
            switch self {
            case .saved: return "Saved"
            case .denied: return "Photos access was refused"
            case .unsupported: return "This picture cannot be saved"
            case .busy: return "A picture is already being saved"
            case .failed: return "The picture could not be saved"
            case .storageFull: return "There is not enough storage to save the picture"
            }
        }
    }

    private let queue = DispatchQueue(label: "com.openchamber.app.picture-save", qos: .userInitiated)
    private let lock = NSLock()
    private var saving = false

    @objc func save(_ call: CAPPluginCall) {
        guard claim() else {
            call.reject(Result.busy.message, Result.busy.rawValue)
            return
        }
        let encoded = call.getString("data") ?? ""
        let name = call.getString("name") ?? ""
        queue.async {
            guard encoded.utf8.count <= PictureBytes.maxEncodedLength else {
                return self.finish(call, .unsupported)
            }
            guard let data = Data(base64Encoded: encoded) else {
                return self.finish(call, .failed)
            }
            guard let format = PictureBytes.check(data) else {
                return self.finish(call, .unsupported)
            }
            self.write(data, name: PictureBytes.fileName(name, format: format), format: format, call: call)
        }
    }

    private func write(_ data: Data, name: String, format: PictureFormat, call: CAPPluginCall) {
        PHPhotoLibrary.requestAuthorization(for: .addOnly) { status in
            guard status == .authorized || status == .limited else {
                return self.finish(call, .denied)
            }
            PHPhotoLibrary.shared().performChanges({
                let options = PHAssetResourceCreationOptions()
                options.originalFilename = name
                options.uniformTypeIdentifier = format.typeIdentifier
                PHAssetCreationRequest.forAsset().addResource(with: .photo, data: data, options: options)
            }) { success, error in
                self.finish(call, success ? .saved : Self.result(of: error))
            }
        }
    }

    private static func result(of error: Error?) -> Result {
        var next = error as NSError?
        while let error = next {
            if error.domain == PHPhotosErrorDomain {
                switch PHPhotosError.Code(rawValue: error.code) {
                case .notEnoughSpace: return .storageFull
                case .accessRestricted, .accessUserDenied: return .denied
                case .invalidResource: return .unsupported
                default: break
                }
            }
            if (error.domain == NSCocoaErrorDomain && error.code == NSFileWriteOutOfSpaceError)
                || (error.domain == NSPOSIXErrorDomain && error.code == Int(ENOSPC)) {
                return .storageFull
            }
            next = error.userInfo[NSUnderlyingErrorKey] as? NSError
        }
        return .failed
    }

    private func claim() -> Bool {
        lock.lock()
        defer { lock.unlock() }
        if saving { return false }
        saving = true
        return true
    }

    private func finish(_ call: CAPPluginCall, _ result: Result) {
        lock.lock()
        saving = false
        lock.unlock()
        if result == .saved {
            call.resolve(["status": result.rawValue])
        } else {
            call.reject(result.message, result.rawValue)
        }
    }
}
