import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { deflateRawSync } from 'node:zlib';

const load = root => import(pathToFileURL(resolve(root, 'lib/appearance/theme-archive.js')));
const reference = await load(process.argv[2]);
const api = await load(process.argv[3]);
const limits = { maxFileBytes: 1024, maxTotalBytes: 2048, maxEntries: 4 };
const file = { name: 'theme/тема.json', data: Buffer.from('{"name":"ніч"}') };
const stored = reference.writeStoredZip([file]);
assert.deepEqual(api.writeStoredZip([file]), stored);
const start = 30 + Buffer.byteLength(file.name);
const data = deflateRawSync(file.data);
const compressed = Buffer.concat([stored.subarray(0, start), data, stored.subarray(start + file.data.length)]);
const central = start + data.length;
compressed.writeUInt16LE(8, 8);
compressed.writeUInt16LE(8, central + 10);
compressed.writeUInt32LE(data.length, 18);
compressed.writeUInt32LE(data.length, central + 20);
compressed.writeUInt32LE(central, compressed.length - 6);
for (const mod of [reference, api]) {
  const zip = mod.openZipArchive(stored, limits);
  assert.deepEqual(zip.names, [file.name]);
  const view = await zip.read(file.name);
  assert.equal(view.buffer, stored.buffer);
  assert.deepEqual(view, file.data);
  assert.equal(await mod.openThemeArchive(compressed)(file.name), file.data.toString());
  await assert.rejects(zip.read('missing'), /missing or too large/);
  assert.throws(() => mod.openZipArchive(stored, { ...limits, maxTotalBytes: 2 }), /contents too large/);
  assert.throws(() => mod.openZipArchive(mod.writeStoredZip([file, file]), limits), /Unsafe archive path/);
  assert.throws(() => mod.openZipArchive(stored.subarray(1), limits), /Unsupported archive directory/);
}
console.log('Stored ZIP bytes, Buffer views, DEFLATE, duplicate paths and size limits match');
