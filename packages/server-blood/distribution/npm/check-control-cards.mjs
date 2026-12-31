import assert from 'node:assert/strict';
import { mkdtemp, rm, stat, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(resolve(process.argv[2], 'lib/openchamber-control', `${name}.js`)));
const { createSecretFiles, createSecretRequests, carriesSecretValue } = await load('secret-request');
const { createSecretLeases, secretRunCommand, secretRunCommandLine, redactSecrets } = await load('secret-run');
const { OpenChamberControlError } = await load('error');
const status = code => e => e instanceof OpenChamberControlError && e.statusCode === code;
assert.equal(carriesSecretValue({ values: {} }), false);
assert.equal(carriesSecretValue({ values: [] }), true);
assert.equal(carriesSecretValue({ value: '' }), true);
const args = ['a b', "a'b", '\u202e', '😀'];
assert.equal(secretRunCommand({ program: ' print ', args }).args, args);
assert.equal(secretRunCommandLine('print', args), "print 'a b' 'a'\\''b' '\\u{202E}' '😀'");
assert.equal(redactSecrets('abcabc😀xyz', { A: 'abcab', B: 'abc', C: '😀' }), '[secret:A][secret:B][secret:C]xyz');
assert.equal(redactSecrets('end!aaa', { A: 'long-end', B: 'aa' }, { cutAtStart: true }), '[secret:A]![secret:B]');
let now = 0;
const leases = createSecretLeases({ now: () => now, leaseMs: 20000 });
leases.keep('s', 'TEST_CARD_A', 'one');
assert.equal(leases.read('s', 'TEST_CARD_A'), 'one');
now += 20000;
assert.equal(leases.read('s', 'TEST_CARD_A'), null);
const directory = await mkdtemp(join(tmpdir(), 'control-cards-'));
try {
  const files = createSecretFiles({ directory: join(directory, 'files'), now: () => Date.now() + 90_000_000 });
  let gate = Promise.withResolvers();
  const changes = [];
  const stored = { projectId: 'p', global: {}, project: {} };
  const saved = {
    async read() { return stored; },
    async write(scope, id, patch) { assert.equal(id, 'p'); Object.assign(stored[scope], patch); },
    async remove(id, expected) { assert.equal(id, 'p'); assert.equal(expected.project, stored.project); },
  };
  const api = createSecretRequests({ files, saved, leases, isEnabled: () => true, onWaitChange(event) {
    changes.push(event.type);
    if (event.type === 'waiting') gate.resolve();
  } });
  const call = { directory, sessionId: 's', callId: 'c' };
  const opened = api.request({ label: 'Example', reason: 'test' }, call);
  await gate.promise;
  assert.equal(api.isWaiting(call), true);
  await assert.rejects(api.answer({ ...call, value: ' ' }), status(400));
  await api.answer({ ...call, value: 'fixture' });
  const { answer } = await opened;
  assert.equal(answer.status, 'saved');
  if (process.platform !== 'win32') {
    assert.equal((await stat(answer.file)).mode & 0o777, 0o600);
    assert.equal((await stat(join(directory, 'files'))).mode & 0o777, 0o700);
  }
  await files.sweep();
  await assert.rejects(api.answer({ ...call, value: 'sample' }), status(404));
  assert.deepEqual(await readdir(join(directory, 'files')), []);
  const input = {
    program: process.execPath,
    args: ['-e', 'process.stdout.write(process.env.TEST_CARD_A);process.stderr.write("err:"+process.env.TEST_CARD_A);process.exitCode=7'],
    reason: 'offline fixture', inputs: [{ env: 'TEST_CARD_A', label: 'Sample' }],
  };
  await assert.rejects(api.run(input, call), status(403));
  gate = Promise.withResolvers();
  const launched = api.run(input, { ...call, authorized: true });
  await gate.promise;
  assert.deepEqual(api.fields(call).fields, ['TEST_CARD_A']);
  await assert.rejects(api.answer({ ...call, values: { TEST_CARD_A: 'bad\0input' } }), status(400));
  await api.answer({ ...call, values: { TEST_CARD_A: 'sample' }, save: ['TEST_CARD_A'] });
  const finished = await launched;
  assert.equal(finished.answer.exitCode, 7);
  assert.equal(finished.stdout, '[secret:TEST_CARD_A]');
  assert.equal(finished.stderr, 'err:[secret:TEST_CARD_A]');
  assert.deepEqual(finished.saved, ['TEST_CARD_A']);
  gate = Promise.withResolvers();
  const next = api.run(input, { ...call, authorized: true });
  await gate.promise;
  assert.deepEqual(api.fields(call).saved, ['TEST_CARD_A']);
  await assert.rejects(api.answer({ ...call, values: {} }), status(409));
  stored.project.TEST_CARD_A = 'changed';
  await api.answer({ ...call, values: {}, saved: ['TEST_CARD_A'] });
  assert.equal((await next).answer.outcome, 'not-started');
  assert.deepEqual(changes, Array(3).fill(['waiting', 'settled']).flat());
} finally {
  await rm(directory, { recursive: true, force: true });
}
console.log('control card files, callbacks, consent, expiry and process output passed');
