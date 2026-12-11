import { describe, expect, test } from "bun:test";

// The CompressionStream and DecompressionStream tunnel-client.ts gunzips
// relay bodies through (and lib/terminalApi.ts its terminal snapshots): in
// QuickJS the host install's (src/host/compression.ts), in Bun its own.
// Compressed bytes may differ between implementations, so compression is
// recorded by what decompresses back; the fixed vectors below are zlib's
// output (level 6), decoded only. An error is recorded by its class alone,
// since the messages are each runtime's own.

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const FORMATS = ["gzip", "deflate", "deflate-raw"];

const fromHex = (hex) => Uint8Array.from(hex.match(/../g), (pair) => parseInt(pair, 16));
const text = (bytes) => decoder.decode(bytes);

const streamOf = (chunks) =>
  new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
  });

const collect = async (readable) => {
  const reader = readable.getReader();
  const chunks = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return chunks;
    chunks.push(value);
  }
};

const concat = (chunks) => {
  const out = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0));
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.byteLength;
  }
  return out;
};

const split = (bytes, size) => {
  const pieces = [];
  for (let at = 0; at < bytes.length; at += size) pieces.push(bytes.slice(at, at + size));
  return pieces;
};

const run = async (Stream, format, chunks) => concat(await collect(streamOf(chunks).pipeThrough(new Stream(format))));
const compress = (format, chunks) => run(CompressionStream, format, chunks);
const decompress = (format, chunks) => run(DecompressionStream, format, chunks);

const settle = (promise) =>
  promise.then(
    (value) => ({ value: value instanceof Uint8Array ? text(value) : value }),
    (error) => ({ error: error instanceof TypeError ? "TypeError" : String(error && error.name) }),
  );

const thrown = (make) => {
  try {
    make();
    return "no error";
  } catch (error) {
    return error instanceof TypeError ? "TypeError" : String(error && error.name);
  }
};

const sameBytes = (a, b) => a.length === b.length && a.every((byte, index) => byte === b[index]);

/** Bytes that compress well, and bytes that hardly compress (a fixed LCG). */
const patterned = (length) => Uint8Array.from({ length }, (_, i) => (i * 7 + (i >> 9)) & 255);
const noisy = (length) => {
  let state = 0x2545f491;
  return Uint8Array.from({ length }, () => {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;
    return state >>> 24;
  });
};

const SAMPLE = "OpenChamber relay body: hello hello hello, été ☃\n".repeat(6);
const VECTORS = {
  gzip: "1f8b0800000000000013f32f48cd73ce48cc4d4a2d52284acd49ac5448ca4fa9b452c848cdc9c9472675140eaf2c39bc52e1d18c662eff514d104d00acb0e8563e010000",
  gzipNamed: "1f8b08080000000002ff6e6f7465732e74787400f32f48cd73ce48cc4d4a2d52284acd49ac5448ca4fa9b452c848cdc9c9472675140eaf2c39bc52e1d18c662eff514d104d00acb0e8563e010000",
  gzipAllFields: "1f8b081f0000000000030400616202006e6f7465732e747874006120636f6d6d656e74006e1cf32f48cd73ce48cc4d4a2d52284acd49ac5448ca4fa9b452c848cdc9c9472675140eaf2c39bc52e1d18c662eff514d104d00acb0e8563e010000",
  deflate: "789cf32f48cd73ce48cc4d4a2d52284acd49ac5448ca4fa9b452c848cdc9c9472675140eaf2c39bc52e1d18c662eff514d104d00762d7d59",
  deflateRaw: "f32f48cd73ce48cc4d4a2d52284acd49ac5448ca4fa9b452c848cdc9c9472675140eaf2c39bc52e1d18c662eff514d104d00",
};

describe("the globals", () => {
  test("both are constructors with a readable and a writable", () => {
    const streams = [new CompressionStream("gzip"), new DecompressionStream("deflate")];
    expect([typeof CompressionStream, typeof DecompressionStream]);
    expect(streams.map((stream) => [stream.readable instanceof ReadableStream, stream.writable instanceof WritableStream]));
  });
  test("an unknown or missing format is a TypeError at construction", () => {
    expect([
      thrown(() => new CompressionStream("lzma")),
      thrown(() => new DecompressionStream("")),
      thrown(() => new DecompressionStream("GZIP")),
      thrown(() => new CompressionStream()),
    ]);
  });
});

describe("round trips", () => {
  for (const format of FORMATS) {
    test(`${format}: text in one chunk`, async () => {
      expect(await settle(compress(format, [encoder.encode(SAMPLE)]).then((packed) => decompress(format, [packed]))));
    });
    test(`${format}: several chunks of every BufferSource kind`, async () => {
      // A copy of its own, so its buffer starts at the text.
      const source = encoder.encode(SAMPLE).slice();
      const backing = new Uint8Array(26);
      backing.set(source.subarray(60, 80), 3);
      const chunks = [
        source.subarray(0, 10),
        source.buffer.slice(10, 20),
        new DataView(source.buffer, 20, 20),
        new Uint16Array(source.slice(40, 60).buffer),
        new Uint8Array(0),
        new Uint8Array(backing.buffer, 3, 20),
        source.subarray(80),
      ];
      const packed = await compress(format, chunks);
      expect(text(await decompress(format, [packed])) === SAMPLE);
      expect(text(await decompress(format, split(packed, 1))) === SAMPLE);
      expect(text(await decompress(format, split(packed, 7))) === SAMPLE);
    });
    test(`${format}: large input, compressible and not`, async () => {
      for (const data of [patterned(300_000), noisy(70_000)]) {
        const packed = await compress(format, split(data, 16_384));
        const back = await decompress(format, split(packed, 4096));
        expect({ length: back.length, same: sameBytes(back, data) });
      }
    });
    test(`${format}: empty input round-trips to nothing`, async () => {
      const packed = await compress(format, []);
      expect(packed.byteLength > 0);
      expect(await settle(decompress(format, [packed])));
      expect(await settle(compress(format, [new Uint8Array(0)]).then((again) => decompress(format, [again]))));
    });
    test(`${format}: every output chunk is a Uint8Array`, async () => {
      const chunks = await collect(streamOf([patterned(50_000)]).pipeThrough(new CompressionStream(format)));
      expect(chunks.length > 0 && chunks.every((chunk) => chunk instanceof Uint8Array));
      const back = await collect(streamOf([concat(chunks)]).pipeThrough(new DecompressionStream(format)));
      expect(back.length > 0 && back.every((chunk) => chunk instanceof Uint8Array));
    });
  }
});

describe("fixed vectors", () => {
  const cases = [
    ["gzip", VECTORS.gzip],
    ["gzip", VECTORS.gzipNamed],
    ["gzip", VECTORS.gzipAllFields],
    ["deflate", VECTORS.deflate],
    ["deflate-raw", VECTORS.deflateRaw],
  ];
  for (const [index, [format, hex]] of cases.entries()) {
    test(`vector ${index} (${format}) decodes whole and byte by byte`, async () => {
      const packed = fromHex(hex);
      expect(await settle(decompress(format, [packed])));
      expect(await settle(decompress(format, split(packed, 1))));
    });
  }
});

describe("refused input", () => {
  for (const format of FORMATS) {
    test(`${format}: empty input`, async () => {
      expect(await settle(decompress(format, [])));
      expect(await settle(decompress(format, [new Uint8Array(0)])));
    });
    test(`${format}: truncated input`, async () => {
      const packed = await compress(format, [encoder.encode(SAMPLE)]);
      expect(await settle(decompress(format, [packed.subarray(0, packed.length - 1)])));
      expect(await settle(decompress(format, [packed.subarray(0, packed.length >> 1)])));
    });
    test(`${format}: trailing data in the same chunk and in the next`, async () => {
      const packed = await compress(format, [encoder.encode("hello")]);
      const junk = new Uint8Array([0xde, 0xad]);
      expect(await settle(decompress(format, [concat([packed, junk])])));
      expect(await settle(decompress(format, [packed, junk])));
    });
  }
  test("corrupt data", async () => {
    expect([
      await settle(decompress("gzip", [encoder.encode("not gzip at all")])),
      await settle(decompress("deflate", [new Uint8Array([0x78, 0x9c, 0xff, 0xff, 0xff, 0xff])])),
      await settle(decompress("deflate", [encoder.encode("plain text")])),
      await settle(decompress("deflate-raw", [new Uint8Array([0xff, 0xff, 0xff, 0xff])])),
    ]);
  });
  test("a gzip member whose CRC does not match", async () => {
    const packed = fromHex(VECTORS.gzip);
    packed[packed.length - 8] ^= 1;
    expect(await settle(decompress("gzip", [packed])));
  });
});

describe("as packages/ui pipes them", () => {
  test("terminalApi: a Blob's stream through gunzip into a Response", async () => {
    const frame = concat([new Uint8Array([2]), fromHex(VECTORS.gzip)]);
    const gunzip = (buffer) => new Response(new Blob([new Uint8Array(buffer, 1)]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
    expect(text(new Uint8Array(await gunzip(frame.buffer))));
  });
  test("tunnel-client: a body re-viewed onto plain ArrayBuffers, then gunzipped", async () => {
    const packed = await compress("gzip", [encoder.encode(SAMPLE)]);
    const body = streamOf(split(packed, 5)).pipeThrough(
      new TransformStream({
        transform(chunk, controller) {
          controller.enqueue(chunk.buffer instanceof ArrayBuffer ? new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength) : new Uint8Array(chunk));
        },
      }),
    );
    expect(await new Response(body.pipeThrough(new DecompressionStream("gzip"))).text());
  });
});
