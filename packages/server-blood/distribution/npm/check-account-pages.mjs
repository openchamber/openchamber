import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const load = name => import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/share-pages', `${name}.js`))
  : `@openchamber/web/server/lib/share-pages/${name}.js`);
const { z } = createRequire(path.resolve(process.argv[3], 'package.json'))('zod');
const pages = await load('crypto');
const files = await load('json-file');
const input = { title: 'Відповідь', content: ['abc'] };
const key = new Uint8Array(32).fill(37);
const { auth, encKey, authHash } = await pages.deriveShareKeys(key, '001234');
const raw = await pages.deriveShareSecrets(key, '001234');
assert.deepEqual(auth, raw.auth);
assert.equal(encKey.extractable, false);
assert.match(pages.generatePin(), /^\d{6}$/);
assert.equal(pages.generateLinkKey().length, key.length);
const blob = await pages.sealJson(encKey, input, pages.DOCUMENT_AAD);
assert.deepEqual(await pages.openJson(await pages.importEncKey(raw.enc), blob, pages.DOCUMENT_AAD), input);
await assert.rejects(pages.openJson(encKey, blob, pages.ANSWER_AAD));
await assert.rejects(pages.openJson(encKey, new Uint8Array(1), pages.ANSWER_AAD), /Unknown share blob format/);
const dataDir = await fs.mkdtemp(path.join(tmpdir(), 'account-pages-'));
try {
  const file = files.createJsonFile({ fsPromises: fs, dataDir, path }, 'test.json',
    z.object({ entries: z.array(z.string()) }), () => ({ entries: [] }));
  const result = {};
  const transactions = await Promise.allSettled([
    file.update(doc => { doc.entries.push('first'); return result; }),
    file.update(doc => { doc.entries.push('bad'); throw new Error('rollback'); }),
    file.update(doc => { doc.entries.push('last'); }),
  ]);
  assert.equal(transactions[0].value, result);
  assert.equal(transactions[1].reason.message, 'rollback');
  const snapshot = await file.read();
  snapshot.entries.push('outside');
  assert.deepEqual((await file.read()).entries, ['first', 'last']);
  const saved = await fs.readFile(path.join(dataDir, 'share-pages/test.json'), 'utf8');
  assert.deepEqual(JSON.parse(saved), await file.read());
  const archived = files.pageSnapshot({ ...snapshot, archivedAt: null });
  snapshot.entries.length = 0;
  assert.equal(JSON.parse(archived(7)).entries.length, 3);
  console.log(JSON.stringify({ saved, authHash, bytes: blob.length }));
} finally {
  await fs.rm(dataDir, { recursive: true, force: true });
}
