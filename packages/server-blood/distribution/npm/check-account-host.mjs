import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const { createRelayHostLock } = await import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/relay/host-lock.js'))
  : '@openchamber/web/server/lib/relay/host-lock.js');
const root = fs.mkdtempSync(path.join(tmpdir(), 'relay-host-'));
try {
  let time = 0;
  const file = path.join(root, 'claim');
  const options = { fs, process, lockFilePath: file, hostname: 'local', now: () => time };
  const first = createRelayHostLock(options);
  const second = createRelayHostLock(options);
  assert.equal(first.tryClaim(), true);
  assert.equal(second.tryClaim(), false);
  assert.deepEqual(second.otherLiveClaimant(), { pid: process.pid, host: 'local' });
  time = 90000;
  assert.equal(second.tryClaim(), true);
  first.release();
  assert.equal(fs.existsSync(file), true);
  const remote = createRelayHostLock({ ...options, hostname: 'remote', process: { pid: process.pid, kill: assert.fail } });
  assert.equal(remote.tryClaim(), false);
  remote.forceClaim();
  second.release();
  assert.equal(first.otherLiveClaimant().host, 'remote');
  remote.release();
  assert.equal(fs.existsSync(file), false);
  console.log('relay: live, stale, replaced, released');
} finally {
  fs.rmSync(root, { force: true, recursive: true });
}
