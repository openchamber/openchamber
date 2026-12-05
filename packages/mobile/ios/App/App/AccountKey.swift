import Capacitor
import Foundation
import Security

/// This phone's account storage key pairs: an ECDH pair that receives wraps and an
/// ECDSA pair that signs heads, both P-256. On a device they live in the Secure
/// Enclave and the private parts never leave it; the simulator has no enclave and
/// gets Keychain keys with the same accessibility. The key state (sealed key,
/// pinned head) is kept beside them as a Keychain item. Keychain items outlive an
/// uninstall, so the first launch of a fresh install deletes everything this plugin
/// stored. Registered in BridgeViewController.capacitorDidLoad.
@objc(AccountKeyPlugin)
public class AccountKeyPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "AccountKeyPlugin"
    public let jsName = "AccountKey"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "ensureKeys", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "loadKeys", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "deriveSharedSecret", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "sign", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "deleteKeys", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "readState", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "writeState", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "deleteState", returnType: CAPPluginReturnPromise),
    ]

    private static let label = "openchamber.accountkey"
    private static let stateService = "com.openchamber.app.accountkey.state"
    private static let installMarker = "openchamber.accountkey.installed"
    private var freshInstall = false

    override public func load() {
        let defaults = UserDefaults.standard
        if !defaults.bool(forKey: Self.installMarker) {
            SecItemDelete([kSecClass as String: kSecClassKey, kSecAttrLabel as String: Self.label] as CFDictionary)
            SecItemDelete([kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: Self.stateService] as CFDictionary)
            defaults.set(true, forKey: Self.installMarker)
            freshInstall = true
        }
    }

    private func tag(_ alias: String, _ role: String) -> Data {
        Data("com.openchamber.app.accountkey.\(alias).\(role)".utf8)
    }

    private func findKey(_ alias: String, _ role: String) -> SecKey? {
        let query: [String: Any] = [
            kSecClass as String: kSecClassKey,
            kSecAttrApplicationTag as String: tag(alias, role),
            kSecAttrKeyType as String: kSecAttrKeyTypeECSECPrimeRandom,
            kSecReturnRef as String: true,
        ]
        var item: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &item) == errSecSuccess, let found = item else { return nil }
        return (found as! SecKey)
    }

    private func createKey(_ alias: String, _ role: String) throws -> (SecKey, Bool) {
        var error: Unmanaged<CFError>?
        #if targetEnvironment(simulator)
        let enclave = false
        #else
        let enclave = true
        #endif
        let flags: SecAccessControlCreateFlags = enclave ? [.privateKeyUsage] : []
        guard let access = SecAccessControlCreateWithFlags(nil, kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly, flags, &error) else {
            throw error!.takeRetainedValue() as Error
        }
        var attributes: [String: Any] = [
            kSecAttrKeyType as String: kSecAttrKeyTypeECSECPrimeRandom,
            kSecAttrKeySizeInBits as String: 256,
            kSecAttrLabel as String: Self.label,
            kSecPrivateKeyAttrs as String: [
                kSecAttrIsPermanent as String: true,
                kSecAttrApplicationTag as String: tag(alias, role),
                kSecAttrAccessControl as String: access,
            ] as [String: Any],
        ]
        if enclave { attributes[kSecAttrTokenID as String] = kSecAttrTokenIDSecureEnclave }
        guard let key = SecKeyCreateRandomKey(attributes as CFDictionary, &error) else {
            throw error!.takeRetainedValue() as Error
        }
        return (key, enclave)
    }

    private func publicKey(_ key: SecKey) throws -> String {
        var error: Unmanaged<CFError>?
        guard let pub = SecKeyCopyPublicKey(key), let raw = SecKeyCopyExternalRepresentation(pub, &error) as Data? else {
            throw error?.takeRetainedValue() as Error? ?? NSError(domain: "AccountKey", code: 1)
        }
        return raw.base64EncodedString()
    }

    private func alias(_ call: CAPPluginCall) -> String? {
        guard let alias = call.getString("alias"), alias.range(of: "^[A-Za-z0-9_.:-]{1,200}$", options: .regularExpression) != nil else {
            call.reject("A key alias is required", "invalid_alias")
            return nil
        }
        return alias
    }

    @objc func ensureKeys(_ call: CAPPluginCall) {
        guard let alias = alias(call) else { return }
        do {
            var created = false
            var enclave = false
            var keys: [SecKey] = []
            for role in ["enc", "sign"] {
                if let existing = findKey(alias, role) {
                    keys.append(existing)
                } else {
                    let (key, inEnclave) = try createKey(alias, role)
                    keys.append(key)
                    created = true
                    enclave = inEnclave
                }
            }
            call.resolve([
                "encPublicKey": try publicKey(keys[0]),
                "signPublicKey": try publicKey(keys[1]),
                "created": created,
                "secureEnclave": enclave,
                "freshInstall": freshInstall,
            ])
        } catch {
            call.reject("The account keys could not be made", "key_create_failed", error)
        }
    }

    @objc func loadKeys(_ call: CAPPluginCall) {
        guard let alias = alias(call) else { return }
        guard let enc = findKey(alias, "enc"), let sign = findKey(alias, "sign") else {
            call.resolve(["found": false, "freshInstall": freshInstall])
            return
        }
        do {
            call.resolve(["found": true, "encPublicKey": try publicKey(enc), "signPublicKey": try publicKey(sign), "freshInstall": freshInstall])
        } catch {
            call.reject("The account keys could not be read", "key_read_failed", error)
        }
    }

    private func peerKey(_ base64: String) -> SecKey? {
        guard let raw = Data(base64Encoded: base64), raw.count == 65, raw.first == 0x04 else { return nil }
        let attributes: [String: Any] = [
            kSecAttrKeyType as String: kSecAttrKeyTypeECSECPrimeRandom,
            kSecAttrKeyClass as String: kSecAttrKeyClassPublic,
            kSecAttrKeySizeInBits as String: 256,
        ]
        return SecKeyCreateWithData(raw as CFData, attributes as CFDictionary, nil)
    }

    @objc func deriveSharedSecret(_ call: CAPPluginCall) {
        guard let alias = alias(call) else { return }
        guard let key = findKey(alias, "enc") else { return call.reject("No account key on this phone", "no_key") }
        guard let peer = peerKey(call.getString("peerPublicKey") ?? "") else { return call.reject("Not a P-256 public key", "invalid_peer") }
        var error: Unmanaged<CFError>?
        guard let secret = SecKeyCopyKeyExchangeResult(key, .ecdhKeyExchangeStandard, peer, [:] as CFDictionary, &error) as Data? else {
            return call.reject("Key agreement failed", "ecdh_failed", error?.takeRetainedValue() as Error?)
        }
        call.resolve(["secret": secret.base64EncodedString()])
    }

    @objc func sign(_ call: CAPPluginCall) {
        guard let alias = alias(call) else { return }
        guard let key = findKey(alias, "sign") else { return call.reject("No account key on this phone", "no_key") }
        guard let message = Data(base64Encoded: call.getString("message") ?? "") else { return call.reject("The message is not base64", "invalid_message") }
        var error: Unmanaged<CFError>?
        guard let der = SecKeyCreateSignature(key, .ecdsaSignatureMessageX962SHA256, message as CFData, &error) as Data?,
              let raw = Self.p1363(fromDer: der) else {
            return call.reject("Signing failed", "sign_failed", error?.takeRetainedValue() as Error?)
        }
        call.resolve(["signature": raw.base64EncodedString()])
    }

    @objc func deleteKeys(_ call: CAPPluginCall) {
        guard let alias = alias(call) else { return }
        for role in ["enc", "sign"] {
            SecItemDelete([kSecClass as String: kSecClassKey, kSecAttrApplicationTag as String: tag(alias, role)] as CFDictionary)
        }
        call.resolve()
    }

    private func stateQuery(_ alias: String) -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: Self.stateService, kSecAttrAccount as String: alias]
    }

    @objc func readState(_ call: CAPPluginCall) {
        guard let alias = alias(call) else { return }
        var query = stateQuery(alias)
        query[kSecReturnData as String] = true
        var item: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &item)
        if status == errSecItemNotFound { return call.resolve(["data": NSNull()]) }
        guard status == errSecSuccess, let data = item as? Data, let text = String(data: data, encoding: .utf8) else {
            return call.reject("The key state could not be read (\(status))", "state_read_failed")
        }
        call.resolve(["data": text])
    }

    @objc func writeState(_ call: CAPPluginCall) {
        guard let alias = alias(call) else { return }
        guard let text = call.getString("data") else { return call.reject("No state to write", "invalid_state") }
        let data = Data(text.utf8)
        let query = stateQuery(alias)
        let update: [String: Any] = [kSecValueData as String: data]
        var status = SecItemUpdate(query as CFDictionary, update as CFDictionary)
        if status == errSecItemNotFound {
            var add = query
            add[kSecValueData as String] = data
            add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
            status = SecItemAdd(add as CFDictionary, nil)
        }
        guard status == errSecSuccess else { return call.reject("The key state could not be saved (\(status))", "state_write_failed") }
        call.resolve()
    }

    @objc func deleteState(_ call: CAPPluginCall) {
        guard let alias = alias(call) else { return }
        SecItemDelete(stateQuery(alias) as CFDictionary)
        call.resolve()
    }

    /// An ECDSA signature as r || s, 32 bytes each, from the DER SEQUENCE the Security framework returns.
    static func p1363(fromDer der: Data) -> Data? {
        let bytes = [UInt8](der)
        var index = 0
        func readLength() -> Int? {
            guard index < bytes.count else { return nil }
            var length = Int(bytes[index]); index += 1
            if length & 0x80 != 0 {
                let count = length & 0x7f
                guard count <= 2, index + count <= bytes.count else { return nil }
                length = 0
                for _ in 0..<count { length = (length << 8) | Int(bytes[index]); index += 1 }
            }
            return length
        }
        func readInteger() -> Data? {
            guard index < bytes.count, bytes[index] == 0x02 else { return nil }
            index += 1
            guard let length = readLength(), index + length <= bytes.count else { return nil }
            var value = Array(bytes[index..<(index + length)])
            index += length
            while value.count > 32, value.first == 0 { value.removeFirst() }
            guard value.count <= 32 else { return nil }
            return Data(repeating: 0, count: 32 - value.count) + Data(value)
        }
        guard bytes.first == 0x30 else { return nil }
        index = 1
        guard readLength() != nil, let r = readInteger(), let s = readInteger() else { return nil }
        return r + s
    }
}
