import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import https from 'node:https';
import { execFileSync, spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createWorktree,
  getWorktreeBootstrapGateStatus,
  getWorktreeBootstrapStatus,
  populateWorktreeWithLockRecovery,
  runGitCommand,
  waitForActiveWorktreeBootstrap,
} from './service.js';
import { createWorktreeBootstrapStore } from './worktree-bootstrap-storage.js';
import { createSourceControlAuditStore } from '../source-control/audit-storage.js';
import { fingerprintRemoteUrl } from '../source-control/url-redaction.js';
import { createGitCredentialBroker } from './credential-broker.js';
import { createNetworkOperations } from './network-operations.js';
import { configureProjectStartCommandSource } from '../opencode/project-start-command.js';
import {
  acquireMissingWorktreeObjects,
  buildWorktreeNoNetworkEnv,
  configureProjectWorktreeSetupCheck,
  configureWorktreeObjectTransfer,
  recordCheckoutFailure,
} from './worktree-population-recovery.js';

const tempDirs = [];

const createTempDir = async (prefix) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
};

const runGit = (cwd, args, env = process.env) => execFileSync('git', args, {
  cwd,
  encoding: 'utf8',
  env: {
    ...env,
    GIT_TERMINAL_PROMPT: '0',
    GIT_AUTHOR_NAME: 'Test Author',
    GIT_AUTHOR_EMAIL: 'test@example.com',
    GIT_COMMITTER_NAME: 'Test Author',
    GIT_COMMITTER_EMAIL: 'test@example.com',
  },
});

const createPartialCloneFixture = async ({ upstreamName = 'upstream.git' } = {}) => {
  const root = await createTempDir('oc-partial-clone-9044-');
  const upstream = path.join(root, upstreamName);
  const seed = path.join(root, 'seed');
  const partial = path.join(root, 'partial');
  const linked = path.join(root, 'linked-wt');
  const upstreamUrl = pathToFileURL(upstream).href;

  runGit(root, ['init', '--bare', upstream]);
  runGit(upstream, ['config', 'uploadpack.allowFilter', 'true']);
  runGit(upstream, ['config', 'uploadpack.allowAnySHA1InWant', 'true']);

  runGit(root, ['init', '-b', 'main', seed]);
  await fs.writeFile(path.join(seed, 'history-only.txt'), 'historical-only-blob-content\n', 'utf8');
  await fs.writeFile(path.join(seed, 'readme.txt'), 'initial\n', 'utf8');
  runGit(seed, ['add', '.']);
  runGit(seed, ['commit', '-m', 'initial']);
  const historicalBlobOid = runGit(seed, ['rev-parse', 'HEAD:history-only.txt']).trim();

  await fs.rm(path.join(seed, 'history-only.txt'));
  await fs.writeFile(path.join(seed, 'readme.txt'), 'updated-on-main\n', 'utf8');
  runGit(seed, ['add', '-A']);
  runGit(seed, ['commit', '-m', 'remove historical file']);

  runGit(seed, ['checkout', '-b', 'feature/partial']);
  await fs.writeFile(path.join(seed, 'feature.txt'), 'feature-blob-content\n', 'utf8');
  runGit(seed, ['add', 'feature.txt']);
  runGit(seed, ['commit', '-m', 'feature commit']);
  const featureBlobOid = runGit(seed, ['rev-parse', 'HEAD:feature.txt']).trim();

  runGit(seed, ['remote', 'add', 'origin', upstreamUrl]);
  runGit(seed, ['push', 'origin', 'main', 'feature/partial']);

  runGit(root, ['clone', '--filter=blob:none', '--branch', 'main', upstreamUrl, partial]);
  runGit(partial, ['fetch', '--filter=blob:none', 'origin', 'feature/partial:refs/remotes/origin/feature/partial']);
  runGit(partial, ['worktree', 'add', '--no-checkout', '-b', 'task/partial', linked, 'refs/remotes/origin/feature/partial']);

  return { root, upstream, upstreamUrl, partial, linked, historicalBlobOid, featureBlobOid };
};

const AUTHORITY = { repositoryId: 'repo_one', bindingRevision: 1, configRevision: 'config_one' };

const useTransfer = ({ authority, ...options } = {}) => {
  const operations = createNetworkOperations({
    validateGitTransportContext: async ({ directory }) => {
      const endpoint = runGit(directory, ['config', '--local', 'remote.origin.url']).trim();
      return { endpoint, endpointFingerprint: fingerprintRemoteUrl(endpoint), transportMode: 'system', transportRevision: 'one', ...authority };
    },
    credentialResolver: { resolve: async () => { throw new Error('No managed credential expected'); } },
    runtimeIdentity: { id: 'partial-clone-test', platform: 'web' },
    ...options,
  });
  configureWorktreeObjectTransfer((input) => operations.transferCheckoutObjects({ ...input, repositoryAuthority: AUTHORITY }));
};

beforeEach(() => useTransfer());

const recordFailure = async (store, directory, { hasSetupCommands = false, ...state }) => {
  const stored = await store.write(directory, state);
  await recordCheckoutFailure(directory, stored.updatedAt, hasSetupCommands).catch(() => {});
  return stored;
};

afterEach(async () => {
  configureWorktreeObjectTransfer(null);
  configureProjectStartCommandSource(null);
  configureProjectWorktreeSetupCheck?.(null);
  vi.restoreAllMocks();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});

describe('partial-clone worktree population (#9044)', () => {
  it('populates a linked worktree created with --no-checkout in a blob:none partial clone without fetching historical blobs and keeps logs private', async () => {
    const { partial, linked, upstreamUrl, historicalBlobOid, featureBlobOid } = await createPartialCloneFixture();
    const infoLogs = [];
    vi.spyOn(console, 'info').mockImplementation((...args) => {
      infoLogs.push(args.map(String).join(' '));
    });

    await populateWorktreeWithLockRecovery(linked);

    expect(await fs.readFile(path.join(linked, 'feature.txt'), 'utf8')).toBe('feature-blob-content\n');
    expect(await fs.readFile(path.join(linked, 'readme.txt'), 'utf8')).toBe('updated-on-main\n');

    const hasHistoricalBlob = (() => {
      try {
        runGit(partial, ['cat-file', '-e', historicalBlobOid], { ...process.env, GIT_NO_LAZY_FETCH: '1' });
        return true;
      } catch {
        return false;
      }
    })();
    expect(hasHistoricalBlob).toBe(false);

    expect(infoLogs.length).toBeGreaterThanOrEqual(2);
    const joinedLogs = infoLogs.join('\n');
    expect(joinedLogs).toMatch(/Acquiring \d+ promised worktree objects from [A-Za-z0-9_-]{43}/);
    expect(joinedLogs).not.toContain(upstreamUrl);
    expect(joinedLogs).not.toContain(linked);
    expect(joinedLogs).not.toContain(featureBlobOid);
  });

  it('skips the rev-list missing-object probe completely on full clones', async () => {
    const root = await createTempDir('oc-full-clone-9044-');
    const repo = path.join(root, 'repo');
    runGit(root, ['init', '-b', 'main', repo]);
    await fs.writeFile(path.join(repo, 'file.txt'), 'hello\n', 'utf8');
    runGit(repo, ['add', 'file.txt']);
    runGit(repo, ['commit', '-m', 'init']);
    runGit(repo, ['remote', 'add', 'origin', 'https://example.com/org/repo.git']);

    const commands = [];
    await acquireMissingWorktreeObjects(repo, {
      buildGitEnv: async () => ({ ...process.env }),
      runGitCommand: async (cwd, args, options) => {
        commands.push(args);
        return runGitCommand(cwd, args, options);
      },
    });

    expect(commands).toHaveLength(1);
    expect(commands[0][0]).toBe('config');
    expect(commands.some((args) => args.includes('rev-list'))).toBe(false);
  });

  it('strips inherited GIT_CONFIG* and GIT_TRACE* variables case-insensitively', async () => {
    const env = await buildWorktreeNoNetworkEnv('/tmp', async () => ({
      PATH: process.env.PATH,
      git_config: '/tmp/evil.gitconfig',
      git_config_global: '/tmp/evil-global.gitconfig',
      Git_Config_NoSystem: '0',
      git_ssh: '/tmp/evil-ssh',
      GIT_SSH_COMMAND: 'touch /tmp/evil',
      GIT_CONFIG: '/tmp/evil2.gitconfig',
      Git_Config_Parameters: "'core.sshCommand=evil'",
      git_config_count: '1',
      git_config_key_0: 'core.sshCommand',
      git_config_value_0: 'evil',
      git_trace: '1',
      GIT_TRACE2_EVENT: '/tmp/trace.log',
      Git_Trace_Curl: '1',
      git_askpass: '/bin/true',
      ssh_askpass: '/bin/true',
    }));

    const keys = Object.keys(env);
    expect(keys.some((key) => /^git_config/i.test(key))).toBe(false);
    expect(keys.some((key) => /^git_trace/i.test(key))).toBe(false);
    expect(keys.some((key) => /^(?:git|ssh)_askpass$/i.test(key))).toBe(false);
    expect(keys.some((key) => /^git_ssh/i.test(key))).toBe(false);
    expect(env.GIT_NO_LAZY_FETCH).toBe('1');
    expect(env.GIT_ALLOW_PROTOCOL).toBe('');
  });

  it('rejects multiple/duplicate/empty/valueless promisor declarations, URL rewrites, and unvalidated protocols', async () => {
    const cases = [
      {
        name: 'multiple promisor remotes',
        mutate: (partial) => {
          runGit(partial, ['remote', 'add', 'backup', 'https://example.com/org/backup.git']);
          runGit(partial, ['config', 'remote.backup.promisor', 'true']);
        },
      },
      {
        name: 'duplicate promisor declaration',
        mutate: (partial) => {
          runGit(partial, ['config', '--add', 'remote.origin.promisor', 'true']);
        },
      },
      {
        name: 'empty promisor bool value',
        mutate: (partial) => {
          runGit(partial, ['config', 'remote.origin.promisor', '']);
        },
      },
      {
        name: 'valueless promisor bool',
        mutate: async (partial) => {
          const configPath = path.join(partial, '.git', 'config');
          const content = await fs.readFile(configPath, 'utf8');
          await fs.writeFile(configPath, content.replace(/promisor\s*=\s*true/i, 'promisor'), 'utf8');
        },
      },
      {
        name: 'url.*.insteadOf rewrite rule',
        mutate: (partial) => {
          runGit(partial, ['config', 'url.https://mirror.example/.insteadOf', 'file:///']);
        },
      },
      {
        name: 'url.*.pushInsteadOf rewrite rule',
        mutate: (partial) => {
          runGit(partial, ['config', 'url.https://mirror.example/.pushInsteadOf', 'file:///']);
        },
      },
      {
        name: 'ext protocol',
        mutate: (partial) => {
          runGit(partial, ['config', 'remote.origin.url', 'ext::sh -c true']);
        },
      },
      {
        name: 'git protocol',
        mutate: (partial) => {
          runGit(partial, ['config', 'remote.origin.url', 'git://example.com/org/repo.git']);
        },
      },
      {
        name: 'plain http protocol',
        mutate: (partial) => {
          runGit(partial, ['config', 'remote.origin.url', 'http://example.com/org/repo.git']);
        },
      },
    ];

    for (const testCase of cases) {
      const { partial, linked } = await createPartialCloneFixture();
      await testCase.mutate(partial);
      await expect(
        populateWorktreeWithLockRecovery(linked),
        `expected rejection for ${testCase.name}`,
      ).rejects.toMatchObject({ code: 'TRANSPORT_FAILED' });
    }
  });

  it('refuses repository-local core.sshCommand and credential.helper without executing them', async () => {
    const { root, partial, linked } = await createPartialCloneFixture();
    const sshMarker = path.join(root, 'rce-ssh-marker');
    runGit(partial, ['config', 'remote.origin.url', 'ssh://git@example.com/org/repo.git']);
    runGit(partial, ['config', 'core.sshCommand', `touch ${JSON.stringify(sshMarker)}; exit 1`]);

    await expect(populateWorktreeWithLockRecovery(linked)).rejects.toMatchObject({ code: 'TRANSPORT_FAILED' });
    await expect(fs.access(sshMarker)).rejects.toThrow();

    const { root: root2, partial: partial2, linked: linked2 } = await createPartialCloneFixture();
    const credMarker = path.join(root2, 'rce-cred-marker');
    runGit(partial2, ['config', 'credential.helper', `!touch ${JSON.stringify(credMarker)}; exit 1`]);

    await expect(populateWorktreeWithLockRecovery(linked2)).rejects.toMatchObject({ code: 'TRANSPORT_FAILED' });
    await expect(fs.access(credMarker)).rejects.toThrow();
  });

  it('refuses dangerous HTTP transport overrides in worktree config when extensions.worktreeConfig is enabled', async () => {
    const { partial, linked } = await createPartialCloneFixture();
    runGit(partial, ['config', 'extensions.worktreeConfig', 'true']);
    runGit(linked, ['config', '--worktree', 'http.sslVerify', 'false']);

    await expect(populateWorktreeWithLockRecovery(linked)).rejects.toMatchObject({ code: 'TRANSPORT_FAILED' });

    const { partial: partial2, linked: linked2 } = await createPartialCloneFixture();
    runGit(partial2, ['config', 'extensions.worktreeConfig', 'true']);
    runGit(linked2, ['config', '--worktree', 'http.saveCookies', 'true']);

    await expect(populateWorktreeWithLockRecovery(linked2)).rejects.toMatchObject({ code: 'TRANSPORT_FAILED' });
  });

  it('refuses a transfer when the approved endpoint is not the promisor URL', async () => {
    const { linked } = await createPartialCloneFixture();
    const spawnImpl = vi.fn(spawn);
    useTransfer({ spawnImpl, authority: { endpoint: 'https://example.com/other.git' } });
    await expect(populateWorktreeWithLockRecovery(linked)).rejects.toMatchObject({ code: 'TRANSPORT_FAILED' });
    expect(spawnImpl.mock.calls.some(([, args]) => args.includes('fetch'))).toBe(false);
  });

  it('refuses a credential helper added to the repository after the transfer was planned', async () => {
    const { root, partial, linked } = await createPartialCloneFixture();
    const marker = path.join(root, 'late-helper');
    const spawnImpl = vi.fn(spawn);
    useTransfer({
      spawnImpl,
      auditStore: {
        plan: async () => { runGit(partial, ['config', 'credential.helper', `!touch '${marker}'`]); },
        start: async () => {},
        finish: async () => {},
      },
    });
    await expect(populateWorktreeWithLockRecovery(linked)).rejects.toMatchObject({ code: 'TRANSPORT_FAILED' });
    expect(spawnImpl.mock.calls.some(([, args]) => args.includes('fetch'))).toBe(false);
    await expect(fs.access(marker)).rejects.toThrow();
  });

  it('downloads from private HTTPS with the approved credential, audited before the first request', async () => {
    const { root, partial, linked } = await createPartialCloneFixture();
    const key = path.join(root, 'server.key');
    const cert = path.join(root, 'server.crt');
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=127.0.0.1', '-keyout', key, '-out', cert], { stdio: 'ignore' });
    const auditPath = path.join(root, 'audit.json');
    const authorization = `Basic ${Buffer.from('oauth2:promisor-secret').toString('base64')}`;
    const auditAtFirstRequest = [];
    let authenticated = 0;
    const server = https.createServer({ key: await fs.readFile(key), cert: await fs.readFile(cert) }, async (request, response) => {
      if (auditAtFirstRequest.length === 0) auditAtFirstRequest.push(await fs.readFile(auditPath, 'utf8').catch(() => ''));
      if (request.headers.authorization !== authorization) {
        response.writeHead(401, { 'www-authenticate': 'Basic realm="git"' }).end();
        return;
      }
      authenticated += 1;
      const url = new URL(request.url, 'https://127.0.0.1');
      const backend = spawn('git', ['http-backend'], { env: {
        ...process.env, GIT_PROJECT_ROOT: root, GIT_HTTP_EXPORT_ALL: '1', PATH_INFO: url.pathname, QUERY_STRING: url.search.slice(1),
        REQUEST_METHOD: request.method, CONTENT_TYPE: request.headers['content-type'] ?? '',
        HTTP_CONTENT_ENCODING: request.headers['content-encoding'] ?? '', GIT_PROTOCOL: request.headers['git-protocol'] ?? '',
      } });
      request.pipe(backend.stdin);
      const chunks = [];
      backend.stdout.on('data', (chunk) => chunks.push(chunk));
      backend.once('close', () => {
        const output = Buffer.concat(chunks);
        const end = output.indexOf('\r\n\r\n');
        for (const line of output.subarray(0, end).toString().split('\r\n')) {
          const separator = line.indexOf(':');
          if (line.startsWith('Status:')) response.statusCode = Number(line.slice(separator + 1).trim().slice(0, 3));
          else response.setHeader(line.slice(0, separator), line.slice(separator + 1).trim());
        }
        response.end(output.subarray(end + 4));
      });
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const broker = createGitCredentialBroker();
    try {
      const endpoint = `https://127.0.0.1:${server.address().port}/upstream.git`;
      runGit(partial, ['config', 'remote.origin.url', endpoint]);
      useTransfer({
        authority: { transportMode: 'managed', credentialId: 'approved-credential' },
        auditStore: createSourceControlAuditStore({ filePath: auditPath }),
        credentialBroker: broker,
        credentialResolver: { resolve: async ({ endpoint: allowedEndpoint }) => ({
          mode: 'managed', transport: 'https', username: 'oauth2', password: 'promisor-secret', allowedEndpoint,
        }) },
        // Only the fixture accepts its self-signed certificate. Production argv still enforces TLS.
        spawnImpl: (binary, args, options) => spawn(binary, args.map((arg) => arg.replace(/\.sslVerify=true$/, '.sslVerify=false')), options),
      });

      await populateWorktreeWithLockRecovery(linked);

      expect(await fs.readFile(path.join(linked, 'feature.txt'), 'utf8')).toBe('feature-blob-content\n');
      expect(authenticated).toBeGreaterThan(0);
      const [record] = Object.values(JSON.parse(auditAtFirstRequest[0]).records);
      expect(record).toMatchObject({
        state: 'running',
        transportReference: { kind: 'managed', credentialId: 'approved-credential' },
        target: { operation: 'checkout-hydration', remotes: [{ name: 'origin', endpointFingerprint: fingerprintRemoteUrl(endpoint) }] },
      });
      expect(auditAtFirstRequest[0]).not.toMatch(/promisor-secret|https:/);
      expect(Object.values(JSON.parse(await fs.readFile(auditPath, 'utf8')).records)).toMatchObject([{ state: 'succeeded' }]);
    } finally {
      await broker.close();
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  }, 30_000);
});

describe('repaired pre-checkout worktree failure recovery (#9044)', () => {
  const createRepairedWorktreeFixture = async () => {
    const root = await createTempDir('oc-recovery-9044-');
    const repo = path.join(root, 'repo');
    const linked = path.join(root, 'linked-wt');
    const store = createWorktreeBootstrapStore({ filePath: path.join(root, 'bootstrap.json') });

    runGit(root, ['init', '-b', 'main', repo]);
    await fs.writeFile(path.join(repo, 'tracked.txt'), 'original\n', 'utf8');
    runGit(repo, ['add', 'tracked.txt']);
    runGit(repo, ['commit', '-m', 'init']);
    runGit(repo, ['worktree', 'add', '-b', 'task/repair', linked, 'main']);

    return { root, repo, linked, store };
  };

  it('recovers a repaired pre-checkout failure, preserves modified/untracked files, disposes OpenCode location before opening the gate, and survives a concurrent status read', async () => {
    const { linked, store } = await createRepairedWorktreeFixture();
    await fs.writeFile(path.join(linked, 'tracked.txt'), 'locally modified\n', 'utf8');
    await fs.writeFile(path.join(linked, 'untracked.txt'), 'keep me\n', 'utf8');

    await recordFailure(store, linked, {
      status: 'failed',
      phase: 'directory-created',
      error: 'Worktree files could not be downloaded from the partial-clone source',
      errorCode: 'TRANSPORT_FAILED',
      updatedAt: 100,
    });

    const statusAtDisposal = [];
    const disposeInstance = vi.fn(async (directory) => {
      statusAtDisposal.push((await store.read(directory))?.status);
    });

    // Trigger concurrent gate read and status read so the second read replaces the
    // cached in-memory failure with a structurally identical clone mid-recovery.
    const [gateStatus, directStatus] = await Promise.all([
      getWorktreeBootstrapGateStatus(linked, { bootstrapStore: store, disposeInstance }),
      getWorktreeBootstrapStatus(linked, { bootstrapStore: store, disposeInstance }),
    ]);

    expect(gateStatus).toMatchObject({ status: 'ready', phase: 'setup-ready', error: null });
    expect(directStatus).toMatchObject({ status: 'ready', phase: 'setup-ready', error: null });
    expect(await store.read(linked)).toMatchObject({ status: 'ready', phase: 'setup-ready', error: null });
    expect(disposeInstance).toHaveBeenCalledTimes(1);
    expect(statusAtDisposal).toEqual(['failed']);
    expect(await fs.readFile(path.join(linked, 'tracked.txt'), 'utf8')).toBe('locally modified\n');
    expect(await fs.readFile(path.join(linked, 'untracked.txt'), 'utf8')).toBe('keep me\n');
  });

  it('keeps git-ready failures, hydration failures, symlink .git, nested folders, and deleted tracked files blocked', async () => {
    const { root, linked, store } = await createRepairedWorktreeFixture();

    // 1. Interrupted git-ready failure stays blocked.
    await recordFailure(store, linked, {
      status: 'failed',
      phase: 'git-ready',
      error: 'Worktree setup failed',
      errorCode: 'UNKNOWN',
      updatedAt: 1,
    });
    await expect(getWorktreeBootstrapStatus(linked, { bootstrapStore: store }))
      .resolves.toMatchObject({ status: 'failed', phase: 'git-ready' });

    // 2. Hydration failure stays blocked.
    await recordFailure(store, linked, {
      status: 'failed',
      phase: 'directory-created',
      error: 'Hydration failed',
      errorCode: 'TRANSPORT_FAILED',
      updatedAt: 2,
      hydration: {
        status: 'failed',
        submodules: [{ path: 'vendor/mod', status: 'failed', error: { code: 'TRANSPORT_FAILED', message: 'Failed' } }],
        lfs: [],
      },
    });
    await expect(getWorktreeBootstrapStatus(linked, { bootstrapStore: store }))
      .resolves.toMatchObject({ status: 'failed', errorCode: 'TRANSPORT_FAILED' });

    // 3. Nested empty directory inside a valid worktree stays blocked.
    const nested = path.join(linked, 'nested-empty');
    await fs.mkdir(nested, { recursive: true });
    await recordFailure(store, nested, {
      status: 'failed',
      phase: 'directory-created',
      error: 'Failed',
      errorCode: 'UNKNOWN',
      updatedAt: 3,
    });
    await expect(getWorktreeBootstrapStatus(nested, { bootstrapStore: store }))
      .resolves.toMatchObject({ status: 'failed', phase: 'directory-created' });

    // 4. Symlink .git marker stays blocked.
    const symlinkDir = path.join(root, 'symlink-wt');
    await fs.mkdir(symlinkDir, { recursive: true });
    await fs.symlink(path.join(linked, '.git'), path.join(symlinkDir, '.git'));
    await recordFailure(store, symlinkDir, {
      status: 'failed',
      phase: 'directory-created',
      error: 'Failed',
      errorCode: 'UNKNOWN',
      updatedAt: 4,
    });
    await expect(getWorktreeBootstrapStatus(symlinkDir, { bootstrapStore: store }))
      .resolves.toMatchObject({ status: 'failed', phase: 'directory-created' });

    // 5. Deleted tracked file stays blocked.
    await fs.rm(path.join(linked, 'tracked.txt'));
    await recordFailure(store, linked, {
      status: 'failed',
      phase: 'directory-created',
      error: 'Failed',
      errorCode: 'TRANSPORT_FAILED',
      updatedAt: 5,
    });
    await expect(getWorktreeBootstrapStatus(linked, { bootstrapStore: store, disposeInstance: vi.fn(async () => {}) }))
      .resolves.toMatchObject({ status: 'failed', phase: 'directory-created' });
  });

  it('does not recover a failed checkout when disposeInstance is omitted', async () => {
    const { linked, store } = await createRepairedWorktreeFixture();
    await recordFailure(store, linked, {
      status: 'failed',
      phase: 'directory-created',
      error: 'Worktree files could not be downloaded from the partial-clone source',
      errorCode: 'TRANSPORT_FAILED',
      updatedAt: 101,
    });

    await expect(getWorktreeBootstrapStatus(linked, { bootstrapStore: store }))
      .resolves.toMatchObject({ status: 'failed', phase: 'directory-created', errorCode: 'TRANSPORT_FAILED' });
    await expect(getWorktreeBootstrapGateStatus(linked, { bootstrapStore: store }))
      .resolves.toMatchObject({ status: 'failed', phase: 'directory-created', errorCode: 'TRANSPORT_FAILED' });
    expect(await store.read(linked)).toMatchObject({ status: 'failed', phase: 'directory-created' });
  });

  it('does not falsely promote a repaired checkout to setup-ready when submodules or LFS remain unhydrated', async () => {
    const root = await createTempDir('oc-recovery-unhydrated-9044-');
    const subRepo = path.join(root, 'sub');
    const repo = path.join(root, 'repo');
    const linked = path.join(root, 'linked-sub');
    const store = createWorktreeBootstrapStore({ filePath: path.join(root, 'bootstrap.json') });

    runGit(root, ['init', '-b', 'main', subRepo]);
    await fs.writeFile(path.join(subRepo, 'lib.txt'), 'sub\n', 'utf8');
    runGit(subRepo, ['add', 'lib.txt']);
    runGit(subRepo, ['commit', '-m', 'sub init']);

    runGit(root, ['init', '-b', 'main', repo]);
    await fs.writeFile(path.join(repo, 'app.txt'), 'app\n', 'utf8');
    runGit(repo, ['add', 'app.txt']);
    runGit(repo, ['commit', '-m', 'init']);
    runGit(repo, ['-c', 'protocol.file.allow=always', 'submodule', 'add', pathToFileURL(subRepo).href, 'vendor/sub']);
    runGit(repo, ['commit', '-m', 'add submodule']);
    runGit(repo, ['worktree', 'add', '-b', 'task/sub', linked, 'main']);

    // linked worktree has vendor/sub directory empty (submodule not initialized).
    await recordFailure(store, linked, {
      status: 'failed',
      phase: 'directory-created',
      error: 'Worktree files could not be downloaded from the partial-clone source',
      errorCode: 'TRANSPORT_FAILED',
      updatedAt: 200,
    });
    const disposeInstance = vi.fn(async () => {});

    await expect(getWorktreeBootstrapStatus(linked, { bootstrapStore: store, disposeInstance }))
      .resolves.toMatchObject({ status: 'failed', phase: 'directory-created' });
    expect(disposeInstance).not.toHaveBeenCalled();

    // LFS-configured repo also must not falsely promote to setup-ready.
    const lfsRepo = path.join(root, 'lfs-repo');
    const linkedLfs = path.join(root, 'linked-lfs');
    runGit(root, ['init', '-b', 'main', lfsRepo]);
    await fs.writeFile(path.join(lfsRepo, '.gitattributes'), '*.bin filter=lfs diff=lfs merge=lfs -text\n', 'utf8');
    await fs.writeFile(path.join(lfsRepo, 'asset.bin'), 'version https://git-lfs.github.com/spec/v1\n', 'utf8');
    runGit(lfsRepo, ['add', '.']);
    runGit(lfsRepo, ['commit', '-m', 'lfs init']);
    runGit(lfsRepo, ['worktree', 'add', '-b', 'task/lfs', linkedLfs, 'main']);

    await recordFailure(store, linkedLfs, {
      status: 'failed',
      phase: 'directory-created',
      error: 'Worktree files could not be downloaded from the partial-clone source',
      errorCode: 'TRANSPORT_FAILED',
      updatedAt: 201,
    });

    await expect(getWorktreeBootstrapStatus(linkedLfs, { bootstrapStore: store, disposeInstance }))
      .resolves.toMatchObject({ status: 'failed', phase: 'directory-created' });
    expect(disposeInstance).not.toHaveBeenCalled();
  });

  it('does not falsely promote to setup-ready when setupWorktree/startCommand, failing start-command lookup, or linked-worktree carried files are present', async () => {
    const { repo, linked, store } = await createRepairedWorktreeFixture();
    const disposeInstance = vi.fn(async () => {});

    // (a1) Failure recorded with hasSetupCommands: true (OpenChamber setupWorktree / startCommand).
    await recordFailure(store, linked, {
      status: 'failed',
      phase: 'directory-created',
      error: 'Worktree files could not be downloaded from the partial-clone source',
      errorCode: 'TRANSPORT_FAILED',
      hasSetupCommands: true,
      updatedAt: 300,
    });
    await expect(getWorktreeBootstrapStatus(linked, { bootstrapStore: store, disposeInstance }))
      .resolves.toMatchObject({ status: 'failed', phase: 'directory-created' });
    expect(disposeInstance).not.toHaveBeenCalled();

    // (a2) Shared .openchamber/project.json with setupWorktree blocks promotion even without hasSetupCommands flag.
    await fs.mkdir(path.join(linked, '.openchamber'), { recursive: true });
    await fs.writeFile(
      path.join(linked, '.openchamber', 'project.json'),
      JSON.stringify({ version: 1, setupWorktree: ['bun install'] }),
      'utf8',
    );
    await recordFailure(store, linked, {
      status: 'failed',
      phase: 'directory-created',
      error: 'Worktree files could not be downloaded from the partial-clone source',
      errorCode: 'TRANSPORT_FAILED',
      updatedAt: 301,
    });
    await expect(getWorktreeBootstrapStatus(linked, { bootstrapStore: store, disposeInstance }))
      .resolves.toMatchObject({ status: 'failed', phase: 'directory-created' });
    expect(disposeInstance).not.toHaveBeenCalled();
    await fs.rm(path.join(linked, '.openchamber'), { recursive: true, force: true });

    // (b) Start-command lookup queries primary project directory (never the blocked worktree) and fails closed on error.
    const queriedDirectories = [];
    configureProjectStartCommandSource({
      read: async (directory) => {
        queriedDirectories.push(directory);
        throw new Error('OpenCode unavailable');
      },
    });
    await recordFailure(store, linked, {
      status: 'failed',
      phase: 'directory-created',
      error: 'Worktree files could not be downloaded from the partial-clone source',
      errorCode: 'TRANSPORT_FAILED',
      updatedAt: 302,
    });
    await expect(getWorktreeBootstrapStatus(linked, { bootstrapStore: store, disposeInstance }))
      .resolves.toMatchObject({ status: 'failed', phase: 'directory-created' });
    expect(disposeInstance).not.toHaveBeenCalled();
    expect(queriedDirectories).toHaveLength(1);
    expect(await fs.realpath(queriedDirectories[0])).toBe(await fs.realpath(repo));
    expect(await fs.realpath(queriedDirectories[0])).not.toBe(await fs.realpath(linked));
    configureProjectStartCommandSource(null);

    // (c) Carried files present in a linked-worktree project's gitDir (not commonDir) block promotion.
    const linkedGitDir = runGit(linked, ['rev-parse', '--absolute-git-dir']).trim();
    await fs.writeFile(path.join(linkedGitDir, 'openchamber-carried-files.json'), JSON.stringify(['.env.local']), 'utf8');
    await recordFailure(store, linked, {
      status: 'failed',
      phase: 'directory-created',
      error: 'Worktree files could not be downloaded from the partial-clone source',
      errorCode: 'TRANSPORT_FAILED',
      updatedAt: 303,
    });
    await expect(getWorktreeBootstrapStatus(linked, { bootstrapStore: store, disposeInstance }))
      .resolves.toMatchObject({ status: 'failed', phase: 'directory-created' });
    expect(disposeInstance).not.toHaveBeenCalled();
  });

  it('blocks recovery when personal setupWorktree commands are configured', async () => {
    const { repo, linked, store } = await createRepairedWorktreeFixture();
    const disposeInstance = vi.fn(async () => {});
    const checkedDirs = [];
    configureProjectWorktreeSetupCheck(async (primaryDirectory) => {
      checkedDirs.push(primaryDirectory);
      return true;
    });

    await recordFailure(store, linked, {
      status: 'failed',
      phase: 'directory-created',
      error: 'Worktree files could not be downloaded from the partial-clone source',
      errorCode: 'TRANSPORT_FAILED',
      updatedAt: 400,
    });

    await expect(getWorktreeBootstrapStatus(linked, { bootstrapStore: store, disposeInstance }))
      .resolves.toMatchObject({ status: 'failed', phase: 'directory-created' });
    expect(disposeInstance).not.toHaveBeenCalled();
    expect(checkedDirs).toHaveLength(1);
    expect(await fs.realpath(checkedDirs[0])).toBe(await fs.realpath(repo));
  });

  it('blocks recovery for standalone LFS pointer files and initialized-but-mismatched or nested submodules', async () => {
    const root = await createTempDir('oc-recovery-lfs-nested-9044-');
    const store = createWorktreeBootstrapStore({ filePath: path.join(root, 'bootstrap.json') });
    const disposeInstance = vi.fn(async () => {});

    // 1. Standalone LFS pointer file without .gitattributes or .lfsconfig.
    const lfsRepo = path.join(root, 'standalone-lfs');
    const linkedLfs = path.join(root, 'linked-standalone-lfs');
    runGit(root, ['init', '-b', 'main', lfsRepo]);
    await fs.writeFile(
      path.join(lfsRepo, 'model.bin'),
      'version https://git-lfs.github.com/spec/v1\noid sha256:4d7a214614ab2935c943f9e0ff69d22eadbb8f32b1258daaa5e2ca24d17e2393\nsize 12345\n',
      'utf8',
    );
    runGit(lfsRepo, ['add', 'model.bin']);
    runGit(lfsRepo, ['commit', '-m', 'add standalone lfs pointer']);
    runGit(lfsRepo, ['worktree', 'add', '-b', 'task/lfs-ptr', linkedLfs, 'main']);
    await recordFailure(store, linkedLfs, {
      status: 'failed',
      phase: 'directory-created',
      error: 'Worktree files could not be downloaded from the partial-clone source',
      errorCode: 'TRANSPORT_FAILED',
      updatedAt: 410,
    });
    await expect(getWorktreeBootstrapStatus(linkedLfs, { bootstrapStore: store, disposeInstance }))
      .resolves.toMatchObject({ status: 'failed', phase: 'directory-created' });
    expect(disposeInstance).not.toHaveBeenCalled();

    // 2. Initialized-but-mismatched submodule (+ status in git submodule status --recursive).
    const subRepo = path.join(root, 'sub-mismatch');
    const parentRepo = path.join(root, 'parent-mismatch');
    const linkedParent = path.join(root, 'linked-mismatch');
    runGit(root, ['init', '-b', 'main', subRepo]);
    await fs.writeFile(path.join(subRepo, 'a.txt'), 'v1\n', 'utf8');
    runGit(subRepo, ['add', 'a.txt']);
    runGit(subRepo, ['commit', '-m', 'sub v1']);
    await fs.writeFile(path.join(subRepo, 'a.txt'), 'v2\n', 'utf8');
    runGit(subRepo, ['add', 'a.txt']);
    runGit(subRepo, ['commit', '-m', 'sub v2']);

    runGit(root, ['init', '-b', 'main', parentRepo]);
    runGit(parentRepo, ['-c', 'protocol.file.allow=always', 'submodule', 'add', pathToFileURL(subRepo).href, 'vendor/sub']);
    runGit(parentRepo, ['commit', '-m', 'add sub']);
    runGit(parentRepo, ['worktree', 'add', '-b', 'task/sub-mismatch', linkedParent, 'main']);
    runGit(linkedParent, ['-c', 'protocol.file.allow=always', 'submodule', 'update', '--init']);
    // Move submodule checkout to HEAD~1 so it is initialized (.git exists) but mismatched (+).
    runGit(path.join(linkedParent, 'vendor/sub'), ['checkout', 'HEAD~1']);

    await recordFailure(store, linkedParent, {
      status: 'failed',
      phase: 'directory-created',
      error: 'Worktree files could not be downloaded from the partial-clone source',
      errorCode: 'TRANSPORT_FAILED',
      updatedAt: 411,
    });
    await expect(getWorktreeBootstrapStatus(linkedParent, { bootstrapStore: store, disposeInstance }))
      .resolves.toMatchObject({ status: 'failed', phase: 'directory-created' });
    expect(disposeInstance).not.toHaveBeenCalled();
  });

  it('does not let an unrelated sibling worktree carry list block recovery', async () => {
    const { root, repo, linked, store } = await createRepairedWorktreeFixture();
    const sibling = path.join(root, 'sibling-wt');
    runGit(repo, ['worktree', 'add', '-b', 'task/sibling', sibling, 'main']);
    const siblingGitDir = runGit(sibling, ['rev-parse', '--absolute-git-dir']).trim();
    await fs.writeFile(path.join(siblingGitDir, 'openchamber-carried-files.json'), JSON.stringify(['.env.sibling']), 'utf8');

    await recordFailure(store, linked, {
      status: 'failed',
      phase: 'directory-created',
      error: 'Worktree files could not be downloaded from the partial-clone source',
      errorCode: 'TRANSPORT_FAILED',
      updatedAt: 420,
    });
    const disposeInstance = vi.fn(async () => {});

    await expect(getWorktreeBootstrapStatus(linked, { bootstrapStore: store, disposeInstance }))
      .resolves.toMatchObject({ status: 'ready', phase: 'setup-ready', error: null });
    expect(disposeInstance).toHaveBeenCalledTimes(1);
  });

  const TRANSFER_FAILURE = {
    status: 'failed',
    phase: 'directory-created',
    error: 'Worktree files could not be downloaded from the partial-clone source',
    errorCode: 'TRANSPORT_FAILED',
  };

  it.each([false, true])('recovers a failed creation after an in-place repair unless it asked for a start command (%s)', async (asked) => {
    const { partial } = await createPartialCloneFixture();
    const root = await createTempDir('oc-create-9044-');
    const store = createWorktreeBootstrapStore({ filePath: path.join(root, 'bootstrap.json') });
    configureWorktreeObjectTransfer(async () => ({ state: 'failed', error: { code: 'TRANSPORT_FAILED' } }));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const created = await createWorktree(partial, {
      mode: 'new', worktreeName: 'created', branchName: 'task/created', startRef: 'refs/remotes/origin/feature/partial',
      startCommand: asked ? 'true' : '',
    }, { bootstrapStore: store });
    tempDirs.push(created.path);
    await waitForActiveWorktreeBootstrap(created.path);
    expect(await store.read(created.path)).toMatchObject({ status: 'failed', errorCode: 'TRANSPORT_FAILED' });

    runGit(created.path, ['reset', '--hard']);
    await expect(getWorktreeBootstrapGateStatus(created.path, { bootstrapStore: store, disposeInstance: async () => {} }))
      .resolves.toMatchObject({ status: asked ? 'failed' : 'ready' });
  });

  it('keeps the failure when nothing records whether a start command was requested', async () => {
    const { linked, store } = await createRepairedWorktreeFixture();
    const disposeInstance = vi.fn(async () => {});
    await store.write(linked, { ...TRANSFER_FAILURE, updatedAt: 500 });

    await expect(getWorktreeBootstrapStatus(linked, { bootstrapStore: store, disposeInstance })).resolves.toMatchObject({ status: 'failed' });
    expect(disposeInstance).not.toHaveBeenCalled();
  });

  it.each(['clone', 'new worktree'])('keeps the failure when the checkout was replaced by a %s at the same path', async (replacement) => {
    const { repo, linked, store } = await createRepairedWorktreeFixture();
    const disposeInstance = vi.fn(async () => {});
    await recordFailure(store, linked, { ...TRANSFER_FAILURE, updatedAt: 510 });
    runGit(repo, ['worktree', 'remove', '--force', linked]);
    if (replacement === 'clone') runGit(repo, ['clone', repo, linked]);
    else runGit(repo, ['worktree', 'add', linked, 'task/repair']);

    await expect(getWorktreeBootstrapStatus(linked, { bootstrapStore: store, disposeInstance })).resolves.toMatchObject({ status: 'failed' });
    expect(disposeInstance).not.toHaveBeenCalled();
  });

  it('stays blocked while OpenCode cannot release the folder, then recovers on a later read', async () => {
    const { linked, store } = await createRepairedWorktreeFixture();
    await recordFailure(store, linked, { ...TRANSFER_FAILURE, updatedAt: 520 });
    const disposeInstance = vi.fn(async () => {}).mockRejectedValueOnce(new Error('OpenCode is unavailable'));
    const options = { bootstrapStore: store, disposeInstance };
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    await expect(getWorktreeBootstrapGateStatus(linked, options)).resolves.toMatchObject({ status: 'failed' });
    expect(await store.read(linked)).toMatchObject({ status: 'failed' });

    const now = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(now + 6_000);
    await expect(getWorktreeBootstrapGateStatus(linked, options)).resolves.toMatchObject({ status: 'ready' });
    expect(disposeInstance).toHaveBeenCalledTimes(2);
  });

  it('checks an unrepaired checkout once for a run of reads and again for a new failure', async () => {
    const { linked, store } = await createRepairedWorktreeFixture();
    const setupChecks = vi.fn(async () => true);
    configureProjectWorktreeSetupCheck(setupChecks);
    const options = { bootstrapStore: store, disposeInstance: vi.fn(async () => {}) };
    await recordFailure(store, linked, { ...TRANSFER_FAILURE, updatedAt: 530 });

    for (let read = 0; read < 5; read += 1) await getWorktreeBootstrapGateStatus(linked, options);
    expect(setupChecks).toHaveBeenCalledTimes(1);

    await recordFailure(store, linked, { ...TRANSFER_FAILURE, updatedAt: 531 });
    await getWorktreeBootstrapStatus(linked, options);
    expect(setupChecks).toHaveBeenCalledTimes(2);
  });
});
