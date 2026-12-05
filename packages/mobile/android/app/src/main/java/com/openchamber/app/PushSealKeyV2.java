package com.openchamber.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.Base64;
import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.PrivateKey;
import java.security.PublicKey;
import java.security.interfaces.ECPublicKey;
import java.security.spec.ECFieldFp;
import java.security.spec.ECGenParameterSpec;
import java.security.spec.ECParameterSpec;
import java.security.spec.ECPoint;
import java.security.spec.ECPublicKeySpec;
import java.security.spec.EllipticCurve;
import java.security.spec.PKCS8EncodedKeySpec;
import java.security.spec.X509EncodedKeySpec;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import javax.crypto.AEADBadTagException;
import javax.crypto.Cipher;
import javax.crypto.KeyAgreement;
import javax.crypto.Mac;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * The P-256 key this phone opens pushes sealed to an OpenChamber account
 * device with. Made once and kept in the same private preferences as the v1
 * key (PushSealKey): the private key as PKCS#8 and the public key as X.509,
 * since Java cannot derive the public point from the private key alone. The
 * web layer reads the public JWK and stores the account device ids through
 * PushKeyPlugin.
 *
 * Format of `enc`: "v2." + base64(ephemeralPublicKey[65, uncompressed] ||
 * nonce[12] || ciphertext || tag[16]). The AES-256-GCM key is HKDF-SHA256
 * (empty salt, info "openchamber-push-v2") over ECDH with this key; the
 * additional data is "scope.deviceId", tried for each stored device id; the
 * scope is the push's instanceId, or "account" for an account enrolment push.
 * See the server's push-seal.ts.
 */
final class PushSealKeyV2 {

    private static final String PREFERENCES = "openchamber_push";
    private static final String PRIVATE_KEY_NAME = "pushSealKeyV2";
    private static final String PUBLIC_KEY_NAME = "pushSealPublicKeyV2";
    private static final String DEVICE_IDS_NAME = "pushSealDeviceIdsV2";
    private static final String SEAL_VERSION = "v2.";
    private static final byte[] INFO = "openchamber-push-v2".getBytes(StandardCharsets.UTF_8);
    private static final int COORDINATE_BYTES = 32;
    private static final int POINT_BYTES = 1 + 2 * COORDINATE_BYTES;
    private static final int NONCE_BYTES = 12;
    private static final int TAG_BITS = 128;
    private static final int KEY_BYTES = 32;

    private PushSealKeyV2() {}

    static synchronized KeyPair keyPair(Context context) throws GeneralSecurityException {
        SharedPreferences preferences = preferences(context);
        KeyPair stored = readStored(preferences);
        if (stored != null) return stored;
        KeyPairGenerator generator = KeyPairGenerator.getInstance("EC");
        generator.initialize(new ECGenParameterSpec("secp256r1"));
        KeyPair pair = generator.generateKeyPair();
        preferences.edit()
            .putString(PRIVATE_KEY_NAME, Base64.encodeToString(pair.getPrivate().getEncoded(), Base64.NO_WRAP))
            .putString(PUBLIC_KEY_NAME, Base64.encodeToString(pair.getPublic().getEncoded(), Base64.NO_WRAP))
            .apply();
        return pair;
    }

    static JSONObject publicJwk(Context context) throws Exception {
        ECPoint point = ((ECPublicKey) keyPair(context).getPublic()).getW();
        JSONObject jwk = new JSONObject();
        jwk.put("kty", "EC");
        jwk.put("crv", "P-256");
        jwk.put("x", base64url(coordinate(point.getAffineX())));
        jwk.put("y", base64url(coordinate(point.getAffineY())));
        return jwk;
    }

    static void setDeviceIds(Context context, List<String> deviceIds) {
        preferences(context).edit().putString(DEVICE_IDS_NAME, new JSONArray(deviceIds).toString()).apply();
    }

    /** The sealed JSON text, or null when no stored device id opens it with this phone's key. */
    static String open(Context context, String sealed, String scope) {
        if (sealed == null || !sealed.startsWith(SEAL_VERSION) || scope == null || scope.isEmpty()) return null;
        try {
            byte[] combined = Base64.decode(sealed.substring(SEAL_VERSION.length()), Base64.DEFAULT);
            if (combined.length <= POINT_BYTES + NONCE_BYTES + TAG_BITS / 8 || combined[0] != 0x04) return null;
            KeyPair pair = keyPair(context);
            PublicKey ephemeral = ephemeralKey(combined, ((ECPublicKey) pair.getPublic()).getParams());
            if (ephemeral == null) return null;
            KeyAgreement agreement = KeyAgreement.getInstance("ECDH");
            agreement.init(pair.getPrivate());
            agreement.doPhase(ephemeral, true);
            SecretKeySpec key = new SecretKeySpec(hkdf(agreement.generateSecret()), "AES");
            byte[] nonce = Arrays.copyOfRange(combined, POINT_BYTES, POINT_BYTES + NONCE_BYTES);
            int bodyStart = POINT_BYTES + NONCE_BYTES;
            for (String deviceId : deviceIds(context)) {
                Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
                cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(TAG_BITS, nonce));
                cipher.updateAAD((scope + "." + deviceId).getBytes(StandardCharsets.UTF_8));
                try {
                    byte[] plaintext = cipher.doFinal(combined, bodyStart, combined.length - bodyStart);
                    return new String(plaintext, StandardCharsets.UTF_8);
                } catch (AEADBadTagException wrongDevice) {
                    continue;
                }
            }
            return null;
        } catch (Exception error) {
            return null;
        }
    }

    private static PublicKey ephemeralKey(byte[] combined, ECParameterSpec params) throws GeneralSecurityException {
        BigInteger x = new BigInteger(1, Arrays.copyOfRange(combined, 1, 1 + COORDINATE_BYTES));
        BigInteger y = new BigInteger(1, Arrays.copyOfRange(combined, 1 + COORDINATE_BYTES, POINT_BYTES));
        if (!isOnCurve(params.getCurve(), x, y)) return null;
        return KeyFactory.getInstance("EC").generatePublic(new ECPublicKeySpec(new ECPoint(x, y), params));
    }

    private static boolean isOnCurve(EllipticCurve curve, BigInteger x, BigInteger y) {
        BigInteger p = ((ECFieldFp) curve.getField()).getP();
        if (x.compareTo(p) >= 0 || y.compareTo(p) >= 0) return false;
        BigInteger left = y.multiply(y).mod(p);
        BigInteger right = x.pow(3).add(curve.getA().multiply(x)).add(curve.getB()).mod(p);
        return left.equals(right);
    }

    private static byte[] hkdf(byte[] secret) throws GeneralSecurityException {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(new byte[32], "HmacSHA256"));
        byte[] prk = mac.doFinal(secret);
        mac.init(new SecretKeySpec(prk, "HmacSHA256"));
        mac.update(INFO);
        mac.update((byte) 1);
        return Arrays.copyOf(mac.doFinal(), KEY_BYTES);
    }

    private static List<String> deviceIds(Context context) {
        List<String> ids = new ArrayList<>();
        String stored = preferences(context).getString(DEVICE_IDS_NAME, null);
        if (stored == null) return ids;
        try {
            JSONArray array = new JSONArray(stored);
            for (int index = 0; index < array.length(); index++) {
                String id = array.optString(index, "");
                if (!id.isEmpty()) ids.add(id);
            }
        } catch (Exception error) {
            ids.clear();
        }
        return ids;
    }

    private static KeyPair readStored(SharedPreferences preferences) {
        String privateText = preferences.getString(PRIVATE_KEY_NAME, null);
        String publicText = preferences.getString(PUBLIC_KEY_NAME, null);
        if (privateText == null || publicText == null) return null;
        try {
            KeyFactory factory = KeyFactory.getInstance("EC");
            PrivateKey privateKey = factory.generatePrivate(new PKCS8EncodedKeySpec(Base64.decode(privateText, Base64.DEFAULT)));
            PublicKey publicKey = factory.generatePublic(new X509EncodedKeySpec(Base64.decode(publicText, Base64.DEFAULT)));
            return publicKey instanceof ECPublicKey ? new KeyPair(publicKey, privateKey) : null;
        } catch (Exception error) {
            return null;
        }
    }

    private static byte[] coordinate(BigInteger value) {
        byte[] bytes = value.toByteArray();
        if (bytes.length == COORDINATE_BYTES) return bytes;
        byte[] fixed = new byte[COORDINATE_BYTES];
        int copy = Math.min(bytes.length, COORDINATE_BYTES);
        System.arraycopy(bytes, bytes.length - copy, fixed, COORDINATE_BYTES - copy, copy);
        return fixed;
    }

    private static String base64url(byte[] bytes) {
        return Base64.encodeToString(bytes, Base64.URL_SAFE | Base64.NO_PADDING | Base64.NO_WRAP);
    }

    private static SharedPreferences preferences(Context context) {
        return context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE);
    }
}
