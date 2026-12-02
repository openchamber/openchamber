const P256_P = 0xffffffff00000001000000000000000000000000ffffffffffffffffffffffffn;
const P256_B = 0x5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604bn;
const P256_SQRT_EXP = (P256_P + 1n) >> 2n;

const mod = (value: bigint): bigint => ((value % P256_P) + P256_P) % P256_P;

const modPow = (base: bigint, exp: bigint): bigint => {
  let result = 1n;
  let b = mod(base);
  let e = exp;
  while (e > 0n) {
    if ((e & 1n) === 1n) result = (result * b) % P256_P;
    b = (b * b) % P256_P;
    e >>= 1n;
  }
  return result;
};

const bytesToBigInt = (bytes: Uint8Array): bigint => {
  let value = 0n;
  for (const byte of bytes) value = (value << 8n) | BigInt(byte);
  return value;
};

const bigIntTo32Bytes = (value: bigint): Uint8Array => {
  const bytes = new Uint8Array(32);
  let remaining = value;
  for (let i = 31; i >= 0; i -= 1) {
    bytes[i] = Number(remaining & 0xffn);
    remaining >>= 8n;
  }
  return bytes;
};

const bytesToBase64Url = (bytes: Uint8Array): string => {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
};

const base64UrlToBytes = (value: string): Uint8Array | null => {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) return null;
  try {
    const padded = value.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(value.length / 4) * 4, '=');
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
};

const isOnP256Curve = (x: bigint, y: bigint): boolean => {
  if (x < 0n || x >= P256_P || y < 0n || y >= P256_P) return false;
  const lhs = mod(y * y);
  const rhs = mod(mod(x * x * x) - 3n * x + P256_B);
  return lhs === rhs;
};

export const compressP256PublicJwk = (jwk: JsonWebKey): string => {
  const xStr = typeof jwk.x === 'string' ? jwk.x : '';
  const yStr = typeof jwk.y === 'string' ? jwk.y : '';
  const xBytes = base64UrlToBytes(xStr);
  const yBytes = base64UrlToBytes(yStr);
  if (xBytes?.length === 32 && yBytes?.length === 32) {
    const x = bytesToBigInt(xBytes);
    const y = bytesToBigInt(yBytes);
    if (isOnP256Curve(x, y)) {
      const compressed = new Uint8Array(33);
      compressed[0] = (y & 1n) === 1n ? 0x03 : 0x02;
      compressed.set(xBytes, 1);
      return bytesToBase64Url(compressed);
    }
  }
  return `u.${xStr}.${yStr}`;
};

export const decompressP256PublicJwk = (encoded: string): JsonWebKey | null => {
  if (encoded.startsWith('u.')) {
    const parts = encoded.split('.');
    if (parts.length !== 3 || !parts[1] || !parts[2]) return null;
    return { kty: 'EC', crv: 'P-256', x: parts[1], y: parts[2] };
  }
  const bytes = base64UrlToBytes(encoded);
  if (!bytes || bytes.length !== 33) return null;
  const prefix = bytes[0];
  if (prefix !== 0x02 && prefix !== 0x03) return null;
  const xBytes = bytes.slice(1);
  const x = bytesToBigInt(xBytes);
  if (x >= P256_P) return null;
  const ySquared = mod(mod(x * x * x) - 3n * x + P256_B);
  let y = modPow(ySquared, P256_SQRT_EXP);
  if (mod(y * y) !== ySquared) return null;
  const wantOdd = prefix === 0x03;
  if (((y & 1n) === 1n) !== wantOdd) y = P256_P - y;
  return {
    kty: 'EC',
    crv: 'P-256',
    x: bytesToBase64Url(xBytes),
    y: bytesToBase64Url(bigIntTo32Bytes(y)),
  };
};
