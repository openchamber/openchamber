import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const cwd = await mkdtemp(join(tmpdir(), 'git-config-'));
const { readEffectiveGitTransportRevision: revision } = await import(pathToFileURL(resolve(process.argv[2], 'build/server/lib/git/transport-config.js')));
try {
  Object.assign(process.env, { HOME: cwd, GIT_CONFIG_NOSYSTEM: '1' });
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' });
  git('init', '-q', '-b', 'main');
  const empty = await revision(cwd);
  git('config', 'http.sslVerify', 'true');
  const changed = await revision(cwd);
  assert.notEqual(changed, empty);
  const read = value => revision(cwd, { execFileImpl: async (binary, args, options) => {
    assert.equal(options.cwd, cwd);
    assert.equal(binary, 'git');
    return { stdout: Buffer.from(args[0] === 'config' ? `command\0command line:\0http.extraheader\n${value}\0` : '') };
  } });
  const trace = await read('TraceParent: fixture');
  assert.equal(trace, await read('traceparent : other'));
  assert.notEqual(trace, await read('TraceState: fixture'));
  await assert.rejects(revision(cwd, { execFileImpl: async () => { throw { code: 1, killed: true }; } }), { status: 409, code: 'STALE_CONFIG' });
  console.log(JSON.stringify({ empty, changed, trace }));
} finally { await rm(cwd, { recursive: true, force: true }); }
