import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(process.argv[2], 'build/server/lib/git');
const load = name => import(pathToFileURL(resolve(root, `${name}.js`)));
const { createGitCredentialBroker, parseGitCredentialQuery } = await load('credential-broker');
assert.throws(() => parseGitCredentialQuery('host=a\nhost=b\n'), /Invalid credential query/);
assert.deepEqual(parseGitCredentialQuery('a=1=2\r\na=3\r\n'), { a: '1=2' });
let time = 3;
const broker = createGitCredentialBroker({ now: () => time, capacity: 1, ttlMs: 200 });
const allowedEndpoint = { protocol: 'https', host: 'example.invalid', port: 443, path: 'fixture' };
const issue = () => broker.issue({ operationId: 'fixture', credential: {
  mode: 'managed', transport: 'https', username: 'test', password: 'synthetic', allowedEndpoint,
} });
async function fill(lease, path) {
  const child = spawn('git', [...lease.gitConfigArgs, 'credential', 'fill'], {
    env: { ...lease.env, HOME: process.env.HOME, PATH: '/usr/bin:/bin', GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0' },
    timeout: 5000,
  });
  let output = '';
  child.stdout.on('data', chunk => { output += chunk; });
  child.stderr.resume();
  child.stdin.end(`protocol=https\nhost=example.invalid\npath=${path}\n\n`);
  const code = await new Promise((done, reject) => child.once('error', reject).once('close', done));
  assert.equal(output.includes('password=synthetic\n'), code === 0);
  return code;
}
assert.throws(issue, /not started/);
try {
  await broker.start();
  const lease = issue();
  assert.ok(Object.isFrozen(lease) && Object.isFrozen(lease.env));
  assert.throws(issue, /already owns/);
  assert.equal(await fill(lease, 'elsewhere'), 128);
  assert.equal(await fill(lease, 'fixture'), 0);
  assert.equal(lease.revoke(), false);
  const next = issue();
  time = next.expiresAt;
  assert.equal(broker.snapshot().activeOperations, 0);
  const replacement = issue();
  assert.equal(next.revoke(), false);
  assert.equal(replacement.revoke(), true);
} finally {
  await broker.close();
}
console.log(JSON.stringify(broker.snapshot()));
