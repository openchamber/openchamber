package com.openchamber.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.nio.charset.StandardCharsets;
import java.security.KeyFactory;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.KeyStore;
import java.security.PrivateKey;
import java.security.PublicKey;
import java.security.SecureRandom;
import java.security.Signature;
import java.security.interfaces.ECPublicKey;
import java.security.spec.ECGenParameterSpec;
import java.security.spec.ECPublicKeySpec;
import java.security.spec.PKCS8EncodedKeySpec;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.KeyAgreement;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * This phone's account storage key pairs, P-256: an ECDH pair that receives
 * wraps and an ECDSA pair that signs heads. Both live in the Android Keystore,
 * in StrongBox when the phone has one. Key agreement inside the Keystore needs
 * API 31; on API 24 to 30 the ECDH pair is a software key whose private part is
 * kept encrypted by a Keystore AES-GCM key. The key state the web layer keeps
 * (sealed key, pinned head) is stored encrypted the same way. Uninstalling the
 * app deletes the Keystore entries and the preferences, so a reinstall starts clean.
 */
@CapacitorPlugin(name = "AccountKey")
public class AccountKeyPlugin extends Plugin {

    private static final String KEYSTORE = "AndroidKeyStore";
    private static final String PREFIX = "openchamber.accountkey.";
    private static final String WRAP_KEY = PREFIX + "wrap";
    private static final String PREFERENCES = "openchamber_account_keys";
    private static final int NONCE_BYTES = 12;

    private SharedPreferences preferences() {
        return getContext().getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE);
    }

    private static KeyStore keyStore() throws Exception {
        KeyStore store = KeyStore.getInstance(KEYSTORE);
        store.load(null);
        return store;
    }

    private static String aliasOf(PluginCall call) {
        String alias = call.getString("alias");
        if (alias == null || !alias.matches("^[A-Za-z0-9_.:-]{1,200}$")) return null;
        return alias;
    }

    private static boolean agreementInKeystore() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.S;
    }

    private static KeyPair generateInKeystore(String name, int purposes, boolean strongBox) throws Exception {
        KeyPairGenerator generator = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, KEYSTORE);
        KeyGenParameterSpec.Builder spec = new KeyGenParameterSpec.Builder(name, purposes)
            .setAlgorithmParameterSpec(new ECGenParameterSpec("secp256r1"));
        if ((purposes & KeyProperties.PURPOSE_SIGN) != 0) spec.setDigests(KeyProperties.DIGEST_SHA256);
        if (strongBox && Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) spec.setIsStrongBoxBacked(true);
        generator.initialize(spec.build());
        return generator.generateKeyPair();
    }

    /** StrongBox first; a phone without it, or whose StrongBox cannot do the operation, gets a TEE key. */
    private static KeyPair generate(String name, int purposes) throws Exception {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            try {
                KeyPair pair = generateInKeystore(name, purposes, true);
                if ((purposes & KeyProperties.PURPOSE_AGREE_KEY) != 0) selfTestAgreement(pair.getPrivate());
                return pair;
            } catch (Exception failed) {
                keyStore().deleteEntry(name);
            }
        }
        return generateInKeystore(name, purposes, false);
    }

    private static void selfTestAgreement(PrivateKey key) throws Exception {
        KeyPairGenerator peer = KeyPairGenerator.getInstance("EC");
        peer.initialize(new ECGenParameterSpec("secp256r1"));
        KeyAgreement agreement = KeyAgreement.getInstance("ECDH", KEYSTORE);
        agreement.init(key);
        agreement.doPhase(peer.generateKeyPair().getPublic(), true);
        agreement.generateSecret();
    }

    private static SecretKey wrapKey() throws Exception {
        KeyStore store = keyStore();
        if (store.containsAlias(WRAP_KEY)) return ((KeyStore.SecretKeyEntry) store.getEntry(WRAP_KEY, null)).getSecretKey();
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE);
        generator.init(new KeyGenParameterSpec.Builder(WRAP_KEY, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build());
        return generator.generateKey();
    }

    private static byte[] seal(byte[] plaintext) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, wrapKey());
        byte[] nonce = cipher.getIV();
        byte[] sealed = cipher.doFinal(plaintext);
        byte[] out = new byte[nonce.length + sealed.length];
        System.arraycopy(nonce, 0, out, 0, nonce.length);
        System.arraycopy(sealed, 0, out, nonce.length, sealed.length);
        return out;
    }

    private static byte[] open(byte[] sealed) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, wrapKey(), new GCMParameterSpec(128, Arrays.copyOfRange(sealed, 0, NONCE_BYTES)));
        return cipher.doFinal(sealed, NONCE_BYTES, sealed.length - NONCE_BYTES);
    }

    private static String encode(byte[] bytes) {
        return Base64.encodeToString(bytes, Base64.NO_WRAP);
    }

    private static byte[] decode(String value) {
        return value == null ? new byte[0] : Base64.decode(value, Base64.DEFAULT);
    }

    private PublicKey softwarePublic(String alias) {
        String stored = preferences().getString(PREFIX + alias + ".enc.public", null);
        if (stored == null) return null;
        try {
            return KeyFactory.getInstance("EC").generatePublic(new java.security.spec.X509EncodedKeySpec(decode(stored)));
        } catch (Exception error) {
            return null;
        }
    }

    private PrivateKey softwarePrivate(String alias) throws Exception {
        String sealed = preferences().getString(PREFIX + alias + ".enc.private", null);
        if (sealed == null) return null;
        return KeyFactory.getInstance("EC").generatePrivate(new PKCS8EncodedKeySpec(open(decode(sealed))));
    }

    private boolean softwareAgreement(String alias) {
        return preferences().contains(PREFIX + alias + ".enc.private");
    }

    private PublicKey encPublic(String alias) throws Exception {
        if (softwareAgreement(alias)) return softwarePublic(alias);
        KeyStore store = keyStore();
        return store.containsAlias(PREFIX + alias + ".enc") ? store.getCertificate(PREFIX + alias + ".enc").getPublicKey() : null;
    }

    private static PublicKey signPublic(String alias) throws Exception {
        KeyStore store = keyStore();
        return store.containsAlias(PREFIX + alias + ".sign") ? store.getCertificate(PREFIX + alias + ".sign").getPublicKey() : null;
    }

    private void createEnc(String alias) throws Exception {
        if (agreementInKeystore()) {
            generate(PREFIX + alias + ".enc", KeyProperties.PURPOSE_AGREE_KEY);
            return;
        }
        KeyPairGenerator generator = KeyPairGenerator.getInstance("EC");
        generator.initialize(new ECGenParameterSpec("secp256r1"), new SecureRandom());
        KeyPair pair = generator.generateKeyPair();
        preferences().edit()
            .putString(PREFIX + alias + ".enc.public", encode(pair.getPublic().getEncoded()))
            .putString(PREFIX + alias + ".enc.private", encode(seal(pair.getPrivate().getEncoded())))
            .commit();
    }

    private JSObject publicKeys(PublicKey enc, PublicKey sign) {
        JSObject result = new JSObject();
        result.put("encPublicKey", encode(AccountKeyFormats.rawPoint(((ECPublicKey) enc).getW())));
        result.put("signPublicKey", encode(AccountKeyFormats.rawPoint(((ECPublicKey) sign).getW())));
        return result;
    }

    @PluginMethod
    public void ensureKeys(PluginCall call) {
        String alias = aliasOf(call);
        if (alias == null) {
            call.reject("A key alias is required", "invalid_alias");
            return;
        }
        try {
            boolean created = false;
            if (encPublic(alias) == null) {
                createEnc(alias);
                created = true;
            }
            if (signPublic(alias) == null) {
                generate(PREFIX + alias + ".sign", KeyProperties.PURPOSE_SIGN);
                created = true;
            }
            JSObject result = publicKeys(encPublic(alias), signPublic(alias));
            result.put("created", created);
            result.put("freshInstall", false);
            result.put("secureEnclave", false);
            call.resolve(result);
        } catch (Exception error) {
            call.reject("The account keys could not be made", "key_create_failed", error);
        }
    }

    @PluginMethod
    public void loadKeys(PluginCall call) {
        String alias = aliasOf(call);
        if (alias == null) {
            call.reject("A key alias is required", "invalid_alias");
            return;
        }
        try {
            PublicKey enc = encPublic(alias);
            PublicKey sign = signPublic(alias);
            JSObject result = enc != null && sign != null ? publicKeys(enc, sign) : new JSObject();
            result.put("found", enc != null && sign != null);
            result.put("freshInstall", false);
            call.resolve(result);
        } catch (Exception error) {
            call.reject("The account keys could not be read", "key_read_failed", error);
        }
    }

    @PluginMethod
    public void deriveSharedSecret(PluginCall call) {
        String alias = aliasOf(call);
        if (alias == null) {
            call.reject("A key alias is required", "invalid_alias");
            return;
        }
        try {
            ECPublicKey own = (ECPublicKey) encPublic(alias);
            if (own == null) {
                call.reject("No account key on this phone", "no_key");
                return;
            }
            PublicKey peer = KeyFactory.getInstance("EC").generatePublic(
                new ECPublicKeySpec(AccountKeyFormats.pointFromRaw(decode(call.getString("peerPublicKey"))), own.getParams()));
            KeyAgreement agreement;
            if (!softwareAgreement(alias)) {
                agreement = KeyAgreement.getInstance("ECDH", KEYSTORE);
                agreement.init(keyStore().getKey(PREFIX + alias + ".enc", null));
            } else {
                agreement = KeyAgreement.getInstance("ECDH");
                agreement.init(softwarePrivate(alias));
            }
            agreement.doPhase(peer, true);
            JSObject result = new JSObject();
            result.put("secret", encode(agreement.generateSecret()));
            call.resolve(result);
        } catch (Exception error) {
            call.reject("Key agreement failed", "ecdh_failed", error);
        }
    }

    @PluginMethod
    public void sign(PluginCall call) {
        String alias = aliasOf(call);
        if (alias == null) {
            call.reject("A key alias is required", "invalid_alias");
            return;
        }
        try {
            KeyStore store = keyStore();
            if (!store.containsAlias(PREFIX + alias + ".sign")) {
                call.reject("No account key on this phone", "no_key");
                return;
            }
            Signature signature = Signature.getInstance("SHA256withECDSA");
            signature.initSign((PrivateKey) store.getKey(PREFIX + alias + ".sign", null));
            signature.update(decode(call.getString("message")));
            JSObject result = new JSObject();
            result.put("signature", encode(AccountKeyFormats.p1363FromDer(signature.sign())));
            call.resolve(result);
        } catch (Exception error) {
            call.reject("Signing failed", "sign_failed", error);
        }
    }

    @PluginMethod
    public void deleteKeys(PluginCall call) {
        String alias = aliasOf(call);
        if (alias == null) {
            call.reject("A key alias is required", "invalid_alias");
            return;
        }
        try {
            KeyStore store = keyStore();
            store.deleteEntry(PREFIX + alias + ".enc");
            store.deleteEntry(PREFIX + alias + ".sign");
            preferences().edit().remove(PREFIX + alias + ".enc.public").remove(PREFIX + alias + ".enc.private").commit();
            call.resolve();
        } catch (Exception error) {
            call.reject("The account keys could not be deleted", "key_delete_failed", error);
        }
    }

    @PluginMethod
    public void readState(PluginCall call) {
        String alias = aliasOf(call);
        if (alias == null) {
            call.reject("A key alias is required", "invalid_alias");
            return;
        }
        String sealed = preferences().getString(PREFIX + alias + ".state", null);
        JSObject result = new JSObject();
        if (sealed == null) {
            result.put("data", JSObject.NULL);
            call.resolve(result);
            return;
        }
        try {
            result.put("data", new String(open(decode(sealed)), StandardCharsets.UTF_8));
            call.resolve(result);
        } catch (Exception error) {
            call.reject("The key state could not be read", "state_read_failed", error);
        }
    }

    @PluginMethod
    public void writeState(PluginCall call) {
        String alias = aliasOf(call);
        String data = call.getString("data");
        if (alias == null || data == null) {
            call.reject("A key alias and state are required", "invalid_state");
            return;
        }
        try {
            boolean saved = preferences().edit().putString(PREFIX + alias + ".state", encode(seal(data.getBytes(StandardCharsets.UTF_8)))).commit();
            if (!saved) throw new IllegalStateException("Preferences refused the write");
            call.resolve();
        } catch (Exception error) {
            call.reject("The key state could not be saved", "state_write_failed", error);
        }
    }

    @PluginMethod
    public void deleteState(PluginCall call) {
        String alias = aliasOf(call);
        if (alias == null) {
            call.reject("A key alias is required", "invalid_alias");
            return;
        }
        preferences().edit().remove(PREFIX + alias + ".state").commit();
        call.resolve();
    }
}
