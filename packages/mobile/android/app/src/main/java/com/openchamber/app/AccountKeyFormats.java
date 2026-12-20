package com.openchamber.app;

import java.math.BigInteger;
import java.security.spec.ECPoint;
import java.util.Arrays;

/** Byte conversions between Java's EC types and the formats account storage uses: raw P-256 points and r || s signatures. */
final class AccountKeyFormats {

    static final int COORDINATE_BYTES = 32;

    private AccountKeyFormats() {}

    /** 0x04 || X || Y, 65 bytes. */
    static byte[] rawPoint(ECPoint point) {
        byte[] raw = new byte[1 + 2 * COORDINATE_BYTES];
        raw[0] = 0x04;
        writeUnsigned(point.getAffineX(), raw, 1);
        writeUnsigned(point.getAffineY(), raw, 1 + COORDINATE_BYTES);
        return raw;
    }

    static ECPoint pointFromRaw(byte[] raw) {
        if (raw == null || raw.length != 1 + 2 * COORDINATE_BYTES || raw[0] != 0x04) {
            throw new IllegalArgumentException("Not an uncompressed P-256 point");
        }
        BigInteger x = new BigInteger(1, Arrays.copyOfRange(raw, 1, 1 + COORDINATE_BYTES));
        BigInteger y = new BigInteger(1, Arrays.copyOfRange(raw, 1 + COORDINATE_BYTES, raw.length));
        return new ECPoint(x, y);
    }

    /** r || s, 32 bytes each, from the DER SEQUENCE { INTEGER r, INTEGER s } Java signatures produce. */
    static byte[] p1363FromDer(byte[] der) {
        int[] index = {0};
        if (der == null || der.length < 8 || der[0] != 0x30) throw new IllegalArgumentException("Not a DER signature");
        index[0] = 1;
        readLength(der, index);
        byte[] out = new byte[2 * COORDINATE_BYTES];
        readInteger(der, index, out, 0);
        readInteger(der, index, out, COORDINATE_BYTES);
        return out;
    }

    private static int readLength(byte[] der, int[] index) {
        int length = der[index[0]++] & 0xff;
        if ((length & 0x80) != 0) {
            int count = length & 0x7f;
            if (count > 2) throw new IllegalArgumentException("DER length too long");
            length = 0;
            for (int i = 0; i < count; i++) length = (length << 8) | (der[index[0]++] & 0xff);
        }
        return length;
    }

    private static void readInteger(byte[] der, int[] index, byte[] out, int offset) {
        if (der[index[0]++] != 0x02) throw new IllegalArgumentException("Expected a DER integer");
        int length = readLength(der, index);
        int start = index[0];
        index[0] += length;
        while (length > COORDINATE_BYTES && der[start] == 0) {
            start++;
            length--;
        }
        if (length > COORDINATE_BYTES) throw new IllegalArgumentException("DER integer too long");
        System.arraycopy(der, start, out, offset + COORDINATE_BYTES - length, length);
    }

    private static void writeUnsigned(BigInteger value, byte[] out, int offset) {
        byte[] bytes = value.toByteArray();
        int start = bytes.length > COORDINATE_BYTES ? bytes.length - COORDINATE_BYTES : 0;
        int length = bytes.length - start;
        System.arraycopy(bytes, start, out, offset + COORDINATE_BYTES - length, length);
    }
}
