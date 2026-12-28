import { isMainThread, parentPort, Worker } from "node:worker_threads";

const HEADER = 5;
const MAX_ROWS_BYTES = 128 * 1024 * 1024;
const MAX_ANSWER_BYTES = 256 * 1024 * 1024;

async function* frames(input) {
  let held = [];
  let size = 0;
  const take = (length) => {
    const all = held.length === 1 ? held[0] : Buffer.concat(held);
    held = [all.subarray(length)];
    size -= length;
    return all.subarray(0, length);
  };
  let header = null;
  for await (const chunk of input) {
    held.push(chunk);
    size += chunk.length;
    while (size >= (header ? header.length : HEADER)) {
      if (header) {
        yield { kind: header.kind, payload: take(header.length) };
        header = null;
      } else {
        const bytes = take(HEADER);
        header = { kind: bytes[0], length: bytes.readUInt32LE(1) };
      }
    }
  }
}

function join(pieces) {
  const bytes = new Uint8Array(pieces.reduce((total, piece) => total + piece.length, 0));
  let at = 0;
  for (const piece of pieces.splice(0)) {
    bytes.set(piece, at);
    at += piece.length;
  }
  return bytes;
}

if (isMainThread) {
  const worker = new Worker(new URL(import.meta.url));
  worker.on("error", () => process.exit(1));
  worker.on("message", ({ kind, text }) => {
    const payload = Buffer.from(text);
    const header = Buffer.alloc(HEADER);
    header[0] = kind;
    header.writeUInt32LE(payload.length, 1);
    process.stdout.write(Buffer.concat([header, payload]));
  });
  let pieces = [];
  for await (const { kind, payload } of frames(process.stdin)) {
    if (kind === 0) {
      pieces?.push(payload);
      continue;
    }
    const { op, args } = JSON.parse(payload.toString());
    if (pieces) args.bytes = join(pieces);
    pieces = null;
    worker.postMessage({ op, args }, args.bytes ? [args.bytes.buffer] : []);
  }
  process.exit(0);
} else {
  const { handleDocumentCall } = await import("../../ui/src/components/views/files/previews/documentHost.ts");
  parentPort.on("message", ({ op, args }) => {
    const rows = [];
    let room = MAX_ROWS_BYTES;
    handleDocumentCall(op, args, (chunk) => {
      for (const row of chunk.rows) {
        for (const cell of row) room -= 32 + 3 * cell.length;
        if (room < 0) return;
        rows.push(row);
      }
    })
      .then((value) => {
        const text = JSON.stringify({ ...value, rows });
        if (Buffer.byteLength(text) > MAX_ANSWER_BYTES) throw new Error("The result is too large to show");
        return { kind: 0, text };
      })
      .catch((error) => ({ kind: 1, text: error instanceof Error ? error.message : String(error) }))
      .then((answer) => parentPort.postMessage(answer));
  });
}
