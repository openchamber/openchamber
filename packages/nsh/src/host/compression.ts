import * as native from "openchamber-native";

type NativeCodec = {
  push(chunk: Uint8Array): Uint8Array;
  finish(): Uint8Array;
};

type NativeCompression = {
  open(format: string, compress: boolean): NativeCodec;
};

type Format = "deflate" | "deflate-raw" | "gzip";

const FORMATS: readonly Format[] = ["deflate", "deflate-raw", "gzip"];

const exported: NativeCompression | undefined = native.Compression;
const compression = exported?.open instanceof Function ? exported : undefined;

const toFormat = (value: string, name: string): Format => {
  let text: string;
  try {
    text = `${value}`;
  } catch {
    throw new TypeError(`Failed to construct '${name}': Cannot convert a Symbol value to a string`);
  }
  const format = FORMATS.find((item) => item === text);
  if (format === undefined) throw new TypeError(`Failed to construct '${name}': The provided value '${text}' is not a valid enum value of type CompressionFormat.`);
  return format;
};

const toBytes = (chunk: BufferSource): Uint8Array => {
  if (chunk instanceof ArrayBuffer) return new Uint8Array(chunk);
  if (ArrayBuffer.isView(chunk) && chunk.buffer instanceof ArrayBuffer) return new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength);
  throw new TypeError("The provided value is not of type '(ArrayBuffer or ArrayBufferView)'.");
};

const codecStream = (codecs: NativeCompression, format: Format, compress: boolean) => {
  const codec = codecs.open(format, compress);
  return new TransformStream<BufferSource, Uint8Array>({
    transform(chunk, controller) {
      const out = codec.push(toBytes(chunk));
      if (out.byteLength > 0) controller.enqueue(out);
    },
    flush(controller) {
      const out = codec.finish();
      if (out.byteLength > 0) controller.enqueue(out);
    },
  });
};

const openCodecs = (name: string): NativeCompression => {
  if (!compression) throw new TypeError(`Failed to construct '${name}': no native codec in this build.`);
  return compression;
};

const illegal = () => new TypeError("Illegal invocation");

class HostCompressionStream {
  readonly #stream: TransformStream<BufferSource, Uint8Array>;

  constructor(format: Format) {
    const codecs = openCodecs("CompressionStream");
    this.#stream = codecStream(codecs, toFormat(format, "CompressionStream"), true);
  }

  get readable(): ReadableStream<Uint8Array> {
    if (!(#stream in this)) throw illegal();
    return this.#stream.readable;
  }

  get writable(): WritableStream<BufferSource> {
    if (!(#stream in this)) throw illegal();
    return this.#stream.writable;
  }

  get [Symbol.toStringTag](): string {
    return "CompressionStream";
  }
}

class HostDecompressionStream {
  readonly #stream: TransformStream<BufferSource, Uint8Array>;

  constructor(format: Format) {
    const codecs = openCodecs("DecompressionStream");
    this.#stream = codecStream(codecs, toFormat(format, "DecompressionStream"), false);
  }

  get readable(): ReadableStream<Uint8Array> {
    if (!(#stream in this)) throw illegal();
    return this.#stream.readable;
  }

  get writable(): WritableStream<BufferSource> {
    if (!(#stream in this)) throw illegal();
    return this.#stream.writable;
  }

  get [Symbol.toStringTag](): string {
    return "DecompressionStream";
  }
}

const define = (name: string, value: typeof HostCompressionStream | typeof HostDecompressionStream) => {
  Object.defineProperty(value, "name", { value: name, configurable: true });
  Object.defineProperty(globalThis, name, { value, writable: true, configurable: true, enumerable: false });
};

if (compression && !("CompressionStream" in globalThis)) define("CompressionStream", HostCompressionStream);
if (compression && !("DecompressionStream" in globalThis)) define("DecompressionStream", HostDecompressionStream);

declare global {
  var CompressionStream: typeof HostCompressionStream;
  var DecompressionStream: typeof HostDecompressionStream;
}
