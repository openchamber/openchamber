package com.openchamber.app;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import java.math.BigInteger;
import java.io.ByteArrayOutputStream;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.Signature;
import java.security.interfaces.ECPublicKey;
import java.security.spec.ECGenParameterSpec;
import java.util.Arrays;
import org.junit.Test;

public class AccountKeyFormatsTest {

    private static KeyPair pair() throws Exception {
        KeyPairGenerator generator = KeyPairGenerator.getInstance("EC");
        generator.initialize(new ECGenParameterSpec("secp256r1"));
        return generator.generateKeyPair();
    }

    private static byte[] derInteger(byte[] unsigned) {
        byte[] value = new BigInteger(1, unsigned).toByteArray();
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.write(0x02);
        out.write(value.length);
        out.write(value, 0, value.length);
        return out.toByteArray();
    }

    private static byte[] derFromP1363(byte[] raw) {
        byte[] r = derInteger(Arrays.copyOfRange(raw, 0, 32));
        byte[] s = derInteger(Arrays.copyOfRange(raw, 32, 64));
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.write(0x30);
        out.write(r.length + s.length);
        out.write(r, 0, r.length);
        out.write(s, 0, s.length);
        return out.toByteArray();
    }

    @Test
    public void rawPointRoundTripsAndIs65Bytes() throws Exception {
        for (int i = 0; i < 50; i++) {
            ECPublicKey key = (ECPublicKey) pair().getPublic();
            byte[] raw = AccountKeyFormats.rawPoint(key.getW());
            assertEquals(65, raw.length);
            assertEquals(0x04, raw[0]);
            assertEquals(key.getW(), AccountKeyFormats.pointFromRaw(raw));
        }
    }

    @Test
    public void signaturesConvertToFixedWidthAndStillVerify() throws Exception {
        for (int i = 0; i < 200; i++) {
            KeyPair keys = pair();
            byte[] message = ("message " + i).getBytes();
            Signature signer = Signature.getInstance("SHA256withECDSA");
            signer.initSign(keys.getPrivate());
            signer.update(message);
            byte[] raw = AccountKeyFormats.p1363FromDer(signer.sign());
            assertEquals(64, raw.length);
            Signature verifier = Signature.getInstance("SHA256withECDSA");
            verifier.initVerify(keys.getPublic());
            verifier.update(message);
            assertTrue(verifier.verify(derFromP1363(raw)));
        }
    }

    @Test(expected = IllegalArgumentException.class)
    public void refusesACompressedPoint() {
        byte[] raw = new byte[33];
        raw[0] = 0x02;
        AccountKeyFormats.pointFromRaw(raw);
    }

    @Test
    public void keepsLeadingZeroCoordinates() {
        byte[] raw = new byte[65];
        raw[0] = 0x04;
        raw[64] = 1;
        raw[32] = 1;
        assertArrayEquals(raw, AccountKeyFormats.rawPoint(AccountKeyFormats.pointFromRaw(raw)));
    }
}
