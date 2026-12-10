const BASE64URL = "base64url";

const toStandard = (text: string) => {
  const standard = text.replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, "");
  return standard.padEnd(Math.ceil(standard.length / 4) * 4, "=");
};
const toUrl = (text: string) => text.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

type From = (data: string | ArrayBuffer | Uint8Array | readonly number[], encodingOrOffset?: string | number, length?: number) => Buffer;
type ToText = (this: Buffer, encoding?: string, start?: number, end?: number) => string;

// SAFETY: LLRT's Buffer.from takes (string, encoding) and (ArrayBuffer, offset, length) as Node's does, and toString (encoding, start, end); NSH's declarations name only the encodings it has.
const nativeFrom = Buffer.from as From;
const bufferPrototype: Buffer = Object.getPrototypeOf(Buffer.from([]));
// SAFETY: as above, for Buffer.prototype.toString.
const nativeToString = bufferPrototype.toString as ToText;

const defined = <T>(values: Array<T | undefined>) => values.filter((value): value is T => value !== undefined);

function supportsBase64Url(): boolean {
  try {
    return nativeToString.call(nativeFrom.call(Buffer, "_-8", BASE64URL), BASE64URL) === "_-8";
  } catch {
    return false;
  }
}

if (!supportsBase64Url()) {
  const from: From = (data, encodingOrOffset, length) =>
    encodingOrOffset === BASE64URL
      ? nativeFrom.call(Buffer, toStandard(String(data)), "base64")
      : nativeFrom.call(Buffer, data, ...defined([encodingOrOffset, length]));
  const toString: ToText = function (this: Buffer, encoding, start, end) {
    const range = defined([start, end]);
    if (encoding === BASE64URL) return toUrl(nativeToString.call(this, "base64", ...range));
    return encoding === undefined && range.length === 0 ? nativeToString.call(this) : nativeToString.call(this, encoding, ...range);
  };
  Object.defineProperty(Buffer, "from", { value: from, writable: true, configurable: true });
  Object.defineProperty(bufferPrototype, "toString", { value: toString, writable: true, configurable: true });
}
