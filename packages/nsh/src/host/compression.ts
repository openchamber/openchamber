// CompressionStream and DecompressionStream, which NSH's runtime lacks, over
// openchamber-native's `Compression` (flate2): one incremental native codec
// per stream, fed chunk by chunk, so a gzipped relay body is inflated as it
// arrives. packages/ui gunzips relay bodies (lib/relay/tunnel-client.ts) and
// terminal snapshots (lib/terminalApi.ts) through them, both piped
// (`pipeThrough`), and asks only where `typeof DecompressionStream` is a
// function.
//
// As the Compression Streams spec has it: the formats "gzip", "deflate"
// (zlib) and "deflate-raw", anything else a TypeError at construction; each
// is a TransformStream's `readable` and `writable` taking BufferSource chunks
// (a view over shared memory or any other value errors the stream with a
// TypeError) and giving Uint8Array chunks. Decompression errors the stream
// with a TypeError on corrupt data, on input that ends before the compressed
// data does, and on any byte after its end, a second gzip member included,
// as Chromium's does.
//
// Only defined where the runtime has none and the native codec is there; an
// older native build leaves them absent, and the callers keep their
// uncompressed paths.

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
const compression = typeof exported?.open === "function" ? exported : undefined;

/** WebIDL's enum conversion: ToString (a Symbol throws), then one of the values. */
const toFormat = (value: unknown, name: string): Format => {
  if (typeof value === "symbol") throw new TypeError(`Failed to construct '${name}': Cannot convert a Symbol value to a string`);
  const text = String(value);
  const format = FORMATS.find((item) => item === text);
  if (format === undefined) throw new TypeError(`Failed to construct '${name}': The provided value '${text}' is not a valid enum value of type CompressionFormat.`);
  return format;
};

/** A BufferSource chunk's bytes, without a copy; a TypeError for anything else. */
const toBytes = (chunk: unknown): Uint8Array => {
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

const define = (name: string, value: object) => {
  Object.defineProperty(value, "name", { value: name, configurable: true });
  Object.defineProperty(globalThis, name, { value, writable: true, configurable: true, enumerable: false });
};

if (compression && !("CompressionStream" in globalThis)) define("CompressionStream", HostCompressionStream);
if (compression && !("DecompressionStream" in globalThis)) define("DecompressionStream", HostDecompressionStream);

declare global {
  var CompressionStream: typeof HostCompressionStream;
  var DecompressionStream: typeof HostDecompressionStream;
}
