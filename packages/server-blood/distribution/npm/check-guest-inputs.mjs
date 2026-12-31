import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(join(resolve(consumer), 'consumer.mjs'));
const installed = file => require.resolve(`@openchamber/web/server/lib/${file}.js`);
const oracle = file => resolve(reference, 'lib', `${file}.js`);
async function exercise(root, dir) {
  const load = name => import(pathToFileURL(root(name)).href);
  const { readGuestUploadBody } = await load('guests/upload');
  const calls = [];
  async function send(limit, length, media = 'application/octet-stream') {
    return readGuestUploadBody({
      headers: { 'content-type': media, 'content-length': length },
      resume() { calls.push('resume'); },
      async *[Symbol.asyncIterator]() {
        calls.push('read');
        yield 'é';
        yield Uint8Array.of(0, 255);
      },
    }, limit);
  }
  const answers = [await send(4), await send(3), await send(3, '4'), await send(10, '4', 'text/plain')];
  assert.deepEqual(calls, ['read', 'read', 'resume', 'resume', 'resume']);
  const { builtInRegistrySchema, readBuiltInRegistry } = await load('guests/builtins');
  const plugin = { id: 'openchamber-builtin-demo', directory: 'demo' };
  const invalid = builtInRegistrySchema.safeParse({ version: 1, extensions: [plugin, { ...plugin, directory: 'other' }] });
  assert.equal(invalid.success, false);
  const registry = await readBuiltInRegistry(dir);
  const { createOwnReplies } = await load('workflows/webhooks/own-replies');
  let time = 0;
  const { wrap, isOwnReply } = createOwnReplies({ now: () => time });
  const response = { url: 'https://example.invalid/comment' };
  const sent = [];
  const post = wrap(async (target, text) => { sent.push([target, text]); return response; });
  assert.equal(await post({ provider: 'github' }, 'hello'), response);
  const event = { type: 'Comment', data: response };
  time = 3600000;
  assert.equal(isOwnReply('linear', event), true);
  time++;
  assert.equal(isOwnReply('linear', event), false);
  assert.equal(isOwnReply('github', { comment: { body: sent[0][1] } }), true);
  return { sent, answers, calls, registry, issues: invalid.error.issues };
}
const dir = await mkdtemp(join(tmpdir(), 'builtin-registry-'));
try {
  await writeFile(join(dir, 'registry.json'), '{"version":1,"extensions":[]}');
  assert.deepEqual(await exercise(installed, dir), await exercise(oracle, dir));
} finally {
  await rm(dir, { recursive: true, force: true });
}
console.log('Guest upload byte bounds and draining, registry uniqueness and webhook echo expiry match');
