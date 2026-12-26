import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const runner = fileURLToPath(new URL('./run-isolated-tests.mjs', import.meta.url));

test('names after -- run only the files they match', (t) => {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'isolated-tests-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const file of ['src/chat/send.test.mjs', 'src/chat/stop.test.mjs', 'src/git/send.test.mjs']) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), "import { test } from 'node:test';\ntest('passes', () => {});\n");
  }
  const run = (...args) => {
    const env = { ...process.env };
    // Set by the runner this test itself runs under; with it a nested `node --test` reports nothing.
    delete env.NODE_TEST_CONTEXT;
    const { status, stdout, stderr } = spawnSync(process.execPath, [runner, 'src', ...args], { cwd: root, encoding: 'utf8', env });
    return { status, files: /(\d+)\/\d+ test files passed/.exec(stdout)?.[1] ?? null, stderr };
  };
  assert.equal(run().files, '3');
  assert.equal(run('--').files, '3');
  assert.equal(run('--', 'src/chat/send.test.mjs').files, '1');
  assert.equal(run('--', 'src/chat').files, '2');
  assert.equal(run('--', 'send.test').files, '2');
  assert.equal(run('--', 'src/git', 'stop').files, '2');
  // A typo must not read as a green run.
  const missing = run('--', 'src/chat', 'sned');
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /no test file matches sned/);
  assert.equal(run('--', '-t', 'passes').status, 1);
});
