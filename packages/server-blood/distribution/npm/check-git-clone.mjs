import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/git', `${name}.js`)));
const { cloneSubmoduleCheckout } = await load('submodule-checkout-clone');
const phase = await load('network-phase');
const root = await fs.mkdtemp(path.join(tmpdir(), 'git-module-'));
try {
  const repo = path.join(root, 'repo');
  Object.assign(process.env, { HOME: root, GIT_CONFIG_NOSYSTEM: '1' });
  const git = (cwd, args, input) => execFileSync('git', args, { cwd, encoding: 'utf8', input, stdio: ['pipe', 'pipe', 'pipe'] });
  git(root, ['init', '-q', '-b', 'main', repo]);
  await fs.writeFile(path.join(repo, 'proof'), 'done');
  git(repo, ['add', 'proof']);
  git(repo, ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'one']);
  const gitlink = git(repo, ['rev-parse', 'HEAD']).trim();
  const endpoint = 'https://example.invalid/module.git';
  const trace = [];
  for (const mode of ['system', 'reference', 'retry', 'mismatch']) {
    const childDirectory = path.join(root, mode);
    const childExists = mode !== 'system';
    if (childExists) await fs.mkdir(childDirectory);
    const authority = { transportMode: childExists ? 'managed' : 'system' };
    const clone = cloneSubmoduleCheckout({
      ...phase, operationId: 'operation', directory: root, childDirectory, childExists, gitlink, rawEndpoint: endpoint,
      controls: { markStepCompleted: async step => trace.push(step), isCancellationRequested: () => false },
      deadline: Date.now() + 30000, fsImpl: fs, pathImpl: path,
      openTransport: async () => ({ authority, context: { env: {}, configArgs: [], secrets: [] } }),
      transferGit: async (_, args, context, deadline, { ownAudit }) => {
        trace.push([args.includes('ls-remote'), args.includes('--dissociate'), ownAudit, context.secrets.length]);
        if (args.includes('--dissociate')) {
          assert.ok(args.includes(`core.alternateRefsCommand=printf '${gitlink}\\n'`));
          assert.equal(context.env.GIT_NO_LAZY_FETCH, '1');
          if (mode === 'retry') throw phase.operationError('TRANSPORT_FAILED', 'retry');
        }
        return { stdout: git(root, args.map(arg => arg === endpoint ? repo : arg)) };
      },
      localGit: async (cwd, args, controls, deadline, options) => mode === 'mismatch' && args[0] === 'rev-parse' ? '' : git(cwd, args, options?.input),
      ensureParentDirectories: async () => {}, findReferenceStore: async () => repo,
      sameAuxiliaryAuthority: (a, b) => a === b, safeRevoke: async () => { trace.push('release'); return false; },
      directoryIdentity: info => `${info.dev}:${info.ino}`,
      quarantineAndClean: async (target, id, matches) => {
        assert.equal(target, path.join(childDirectory, '.git'));
        assert.ok(await matches(target));
        await fs.rm(target, { recursive: true });
        return { removed: true };
      },
      occupied: value => value, errorFields: error => error, rethrow: error => { throw error; },
    });
    if (mode === 'mismatch') await assert.rejects(clone, { code: 'INVALID_SUBMODULE_GITLINK' });
    else await clone;
    assert.equal(await fs.readFile(path.join(childDirectory, 'proof'), 'utf8'), 'done');
  }
  console.log(JSON.stringify(trace));
} finally { await fs.rm(root, { recursive: true, force: true }); }
