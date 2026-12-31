import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';

const { splitBody, createKnownChunks } = await import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/relay/body-chunks.js'))
  : '@openchamber/web/server/lib/relay/body-chunks.js');
const digest = data => createHash('sha256').update(data).digest();
const body = Buffer.concat(Array.from({ length: 8192 }, (_, index) => digest(String(index))));
const evidence = createHash('sha256');
for (const length of [0, 1, 991, 992, 1024, 1025, 2047, 2048, 16384, 65432, 262140]) {
  const bytes = body.subarray(3, length + 3);
  const { hashes, ends } = splitBody(bytes);
  assert.equal(ends.at(-1) ?? 0, length);
  assert.equal(hashes.length, ends.length);
  evidence.update(JSON.stringify({ hashes, ends }));
  const known = createKnownChunks();
  assert.equal(known.encode(bytes), null);
  assert.throws(() => known.add(Buffer.alloc(5)), /invalid known chunk list/);
  const packed = Buffer.alloc(hashes.length * 6 + 1);
  hashes.forEach((value, i) => packed.writeUIntBE(value, i * 6 + 1, 6));
  known.add(packed.subarray(1));
  known.add(packed.subarray(1));
  const encoded = known.encode(bytes);
  if (length < 2048) assert.equal(encoded, null);
  else {
    assert.deepEqual(encoded.subarray(0, 32), digest(bytes));
    evidence.update(encoded);
    const changed = Buffer.from(bytes);
    changed.fill(42, 0, 25);
    evidence.update(known.encode(changed) ?? 'none');
  }
}
console.log(evidence.digest('hex'));
