import fsSync from 'node:fs';
import { LFS_DISCOVERY_LIMITS } from './lfs-discovery.js';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import https from 'node:https';
import http from 'node:http';
import crypto from 'node:crypto';
import { execFile, spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fingerprintRemoteUrl } from '../source-control/url-redaction.js';
import { directoryReachability } from '../directory-reachability/index.js';
import { createHttpsCredentialReference, createSshCredentialReference } from './credential-resolver.js';
import { createNetworkOperations, createTrustedDirectoriesConfig } from './network-operations.js';
import { createGitNetworkOperationStore } from './network-operation-storage.js';
import { SUBMODULE_DISCOVERY_LIMITS } from './submodule-discovery.js';
import { createBindingService } from '../source-control/binding-service.js';
import { createBindingStore } from '../source-control/binding-storage.js';
import { createSourceControlAuditStore } from '../source-control/audit-storage.js';
import { createProviderDescriptors } from '../source-control/provider-descriptors.js';
import { giteaDescriptor } from '../gitea/descriptor.js';
import { resolveRepositoryIdentity } from '../source-control/repository-identity.js';

const SHA = 'a'.repeat(40);
const ENDPOINT = 'https://example.com/owner/repository.git';
const CLONE_ACCOUNT = { provider: 'gitlab', instance: 'https://example.com', accountId: 'account-one' };
const CLONE_CREDENTIAL = {
  id: CLONE_ACCOUNT.accountId,
  credentialId: CLONE_ACCOUNT.accountId,
  credentialRevision: 3,
  providerUserId: 'https://example.com#42',
  status: 'valid',
  secret: 'clone-secret',
};
const temporaryDirectories = [];
const execFileAsync = promisify(execFile);
const LFS_FILTER_CONFIG = 'filter.lfs.clean\ngit-lfs clean -- %f\0';
// The read of the person's own line-ending and LFS settings before a pull rebase.
const OWN_CONFIG_PATTERN = '^(core\\.(autocrlf|eol|safecrlf|attributesfile)|filter\\.lfs\\.clean|lfs\\.extension\\..*)$';

const createLocalRepository = async () => {
  const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-local-integration-'));
  temporaryDirectories.push(parent);
  const directory = path.join(parent, 'repository');
  const env = { ...process.env, HOME: parent, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_LFS_SKIP_SMUDGE: '1' };
  await execFileAsync('git', ['init', '-b', 'published', directory], { env });
  const git = async (...args) => (await execFileAsync('git', args, { cwd: directory, env })).stdout.trim();
  await git('config', 'user.name', 'Fixture');
  await git('config', 'user.email', 'fixture@example.invalid');
  await git('config', 'commit.gpgsign', 'false');
  // Background maintenance after a large commit writes into the repository while cleanup deletes it.
  await git('config', 'maintenance.auto', 'false');
  await fs.writeFile(path.join(directory, 'README.md'), 'ordinary content\n');
  await git('add', '.');
  await git('commit', '-m', 'base');
  return { parent, directory, env, git };
};

afterEach(async () => {
  vi.useRealTimers();
  processKillSpy?.mockRestore();
  fakeChildren.clear();
  await Promise.all(temporaryDirectories.splice(0).map((directory) => fs.rm(directory, { recursive: true, force: true })));
});

const request = (operation = 'push', overrides = {}) => ({
  operation,
  directory: '/repository',
  repositoryId: 'repo_one',
  bindingRevision: 2,
  configRevision: 'config_one',
  remote: {
    name: 'publish',
    endpoint: { displayUrl: ENDPOINT, fingerprint: fingerprintRemoteUrl(ENDPOINT) },
  },
  sourceRef: 'refs/heads/feature',
  destinationRef: 'refs/heads/published',
  transportMode: 'managed',
  ...overrides,
});
const syncRequest = (overrides = {}) => ({
  operation: 'sync',
  directory: '/repository',
  repositoryId: 'repo_one',
  bindingRevision: 2,
  configRevision: 'config_one',
  fetch: {
    remote: {
      name: 'upstream',
      endpoint: { displayUrl: ENDPOINT, fingerprint: fingerprintRemoteUrl(ENDPOINT) },
    },
    sourceRef: 'refs/heads/main',
    destinationRef: 'refs/remotes/upstream/main',
    transportMode: 'managed',
  },
  pull: { destinationRef: 'refs/heads/published' },
  push: {
    remote: {
      name: 'origin',
      endpoint: { displayUrl: ENDPOINT, fingerprint: fingerprintRemoteUrl(ENDPOINT) },
    },
    sourceRef: 'refs/heads/published',
    destinationRef: 'refs/heads/published',
    transportMode: 'managed',
  },
  ...overrides,
});

// Fake children carry made-up pids, and cancellation signals a child's whole
// process group with process.kill(-pid). Unrouted, that signal reaches
// whatever real process group owns the number (a system daemon on macOS, a
// runner process in CI) and never reaches the fake child. Each fake pid is
// unique in the file and its group signal is delivered to the fake child.
const fakeChildren = new Map();
let nextFakePid = 10_000;
const realProcessKill = process.kill.bind(process);
let processKillSpy;
beforeEach(() => {
  processKillSpy = vi.spyOn(process, 'kill').mockImplementation((pid, signal) => {
    const child = fakeChildren.get(Math.abs(pid));
    if (!child) return realProcessKill(pid, signal);
    return child.kill(signal);
  });
});

const createSpawn = (results = [], responder) => {
  const calls = [];
  const children = [];
  const spawnImpl = vi.fn((file, args, options) => {
    const child = new EventEmitter();
    child.pid = nextFakePid++;
    fakeChildren.set(child.pid, child);
    child.exitCode = null;
    child.killed = false;
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.stdin = new PassThrough();
    let result = responder?.({ file, args, options, callIndex: calls.length }) ?? results.shift() ?? { code: 0 };
    if (args.includes('ls-files') && args.includes('--stage') && result.stdout) {
      const output = Buffer.from(result.stdout).toString('utf8');
      if (!/^([0-7]{6}) [0-9a-f]{40}(?:[0-9a-f]{24})? [0-3]\t/.test(output)) {
        result = {
          ...result,
          stdout: output.slice(0, -1).split('\0').map((entry) => `100644 ${SHA} 0\t${entry}\0`).join(''),
        };
      }
    }
    const close = (code = result.code ?? 0, signal = null) => {
      if (child.exitCode !== null) return;
      child.exitCode = code;
      child.emit('close', code, signal);
    };
    child.kill = vi.fn((signal = 'SIGTERM') => {
      child.killed = true;
      queueMicrotask(() => {
        child.stdout.end();
        child.stderr.end();
        close(null, signal);
      });
      return true;
    });
    child.unref = vi.fn();
    calls.push({ file, args, options, child });
    children.push(child);
    if (!result.manual) queueMicrotask(async () => {
      await result.onSpawn?.({ file, args, options, child });
      if (result.stdout) child.stdout.write(result.stdout);
      if (result.stderr) child.stderr.write(result.stderr);
      child.stdout.end();
      child.stderr.end();
      close();
    });
    return child;
  });
  return { spawnImpl, calls, children };
};

const setup = ({ mode = 'managed', transport = 'https', credentialId = 'opaque-credential', keyPath = '/keys/selected key', spawnResults, spawnResponder, env, timeoutMs, fsImpl, validateGitIdentity = async () => {}, validateManagedSshCredential, resolveSourceControlAccount = vi.fn(async () => CLONE_CREDENTIAL), applyGitIdentity, bindClonedRepository = async () => {}, inspectMergeState, enumerateManagedConfigKeys = vi.fn(async () => []), resolveChangeRequestSource, validateGitAuxiliaryContext, onCheckoutHydrated, auditStore, operationStore, authorityFor, trustedDirectoriesConfig, sourceControlProviders } = {}) => {
  const authority = {
    endpoint: transport === 'ssh' ? 'git@example.com:owner/repository.git' : ENDPOINT,
    endpointFingerprint: fingerprintRemoteUrl(transport === 'ssh' ? 'git@example.com:owner/repository.git' : ENDPOINT),
    transportMode: mode,
    transportRevision: 'transport_one',
  };
  if (mode === 'managed') authority.credentialId = credentialId;
  const validateGitTransportContext = vi.fn(async (input) => authorityFor?.(input, authority) ?? authority);
  const resolveRef = vi.fn(async () => SHA);
  const resolveSymbolicRef = vi.fn(async () => 'refs/heads/published');
  const credential = transport === 'ssh'
    ? { mode: 'managed', transport: 'ssh', key: { privateKeyPath: keyPath, sourcePath: '/keys/source', fingerprint: `SHA256:${'a'.repeat(43)}`, cleanup: vi.fn() } }
    : {
      mode: 'managed', transport: 'https', username: 'oauth2', password: 'top-secret',
      actor: { provider: 'gitlab', instance: 'https://example.com', accountId: 'https://example.com#42', login: null },
      allowedEndpoint: { protocol: 'https', host: 'example.com', port: 443, path: 'owner/repository.git' },
    };
  const credentialResolver = { resolve: vi.fn(async ({ mode: requestedMode }) => requestedMode === 'system' ? { mode: 'system' } : credential) };
  const credentialBroker = {
    start: vi.fn(async () => {}),
    issue: vi.fn(() => ({ gitConfigArgs: ['-c', 'credential.helper=!broker nonce'], revoke: vi.fn() })),
    revoke: vi.fn(),
  };
  const spawned = createSpawn(spawnResults, (call) => {
    const response = spawnResponder?.(call);
    if (call.args.includes('rev-parse') && call.args.includes('HEAD')
      && (response === undefined || response.code === 0 && response.stdout === undefined)) {
      return { ...response, code: 0, stdout: SHA };
    }
    return response ?? (call.args.includes('^filter\\..*\\.(process|smudge|clean|required)$')
      || call.args.includes(OWN_CONFIG_PATTERN)
      || call.args.includes('HEAD:.gitmodules') || call.args.includes('ls-tree') || call.args.includes('ls-files') || call.args.includes('rev-list')
      ? { code: 0 } : undefined);
  });
  const service = createNetworkOperations({
    validateGitTransportContext,
    validateManagedSshCredential,
    resolveSourceControlAccount,
    resolveRef,
    resolveSymbolicRef,
    credentialResolver,
    credentialBroker,
    runtimeIdentity: { id: 'runtime_one', platform: 'web' },
    idFactory: () => 'git_operation_one',
    spawnImpl: spawned.spawnImpl,
    inheritedEnv: env ?? {},
    platform: 'darwin',
    timeoutMs,
    fsImpl,
    validateGitIdentity,
    applyGitIdentity,
    bindClonedRepository,
    inspectMergeState,
    enumerateManagedConfigKeys,
    resolveChangeRequestSource,
    validateGitAuxiliaryContext,
    onCheckoutHydrated,
    auditStore,
    operationStore,
    trustedDirectoriesConfig,
    sourceControlProviders,
  });
  return { service, authority, validateGitTransportContext, resolveRef, resolveSymbolicRef, credentialResolver, credentialBroker, ...spawned };
};

const createLfsPublicationFixture = async ({ transport = 'https', timeoutMs, ordinary = false } = {}) => {
    const fixture = await createLocalRepository();
    const oid = 'd'.repeat(64);
    const lfsEndpoint = 'https://media.example.net/storage';
    await fs.writeFile(path.join(fixture.directory, 'asset.bin'), ordinary ? 'ordinary content' : `version https://git-lfs.github.com/spec/v1\noid sha256:${oid}\nsize 12\n`);
    await fs.writeFile(path.join(fixture.directory, '.lfsconfig'), `[lfs]\nurl = ${lfsEndpoint}\n`);
    await fixture.git('add', '.');
    await fixture.git('commit', '-m', 'pointer');
    const pinned = await fixture.git('rev-parse', 'HEAD');
    await fixture.git('branch', 'feature');
    await fixture.git('reset', '--hard', 'HEAD^');
    const calls = [];
    const uploadResult = { code: 0 };
    const refResult = { code: 0 };
    const binaryResult = { code: 0, stdout: 'git-lfs/3.7.1\n' };
    // What the push endpoint lists for `ls-remote`; empty unless a test sets it.
    const listedResult = { code: 0, stdout: '' };
    const transfers = createSpawn([], ({ args }) => args.includes('ls-remote') ? listedResult : args.includes('version') ? binaryResult : args.includes('lfs') ? uploadResult : args.includes('push') ? refResult : { code: 0 });
    const parentEndpoint = transport === 'https' ? ENDPOINT : 'git@example.com:owner/repository.git';
    const validateGitAuxiliaryContext = vi.fn(async ({ rawEndpoint }) => ({
      endpoint: rawEndpoint, endpointFingerprint: fingerprintRemoteUrl(rawEndpoint),
      transportMode: 'managed', credentialId: 'lfs-only', transportRevision: 'transport_one',
    }));
    const credentialResolver = { resolve: vi.fn(async ({ credentialId, endpoint }) => credentialId !== 'lfs-only' && transport === 'ssh'
      ? { mode: 'managed', transport: 'ssh', key: { privateKeyPath: '/private/parent-key', sourcePath: '/private/source-key', fingerprint: `SHA256:${'a'.repeat(43)}`, cleanup: vi.fn() } }
      : ({
      mode: 'managed', transport: 'https', username: 'oauth2', password: credentialId === 'lfs-only' ? 'lfs-secret' : 'parent-secret',
      actor: { provider: 'github', instance: 'github.com', accountId: credentialId, login: null },
      allowedEndpoint: endpoint,
    })) };
    const broker = { start: vi.fn(async () => {}), issue: vi.fn(() => ({ gitConfigArgs: [], revoke: vi.fn() })), revoke: vi.fn() };
    const auditStore = { plan: vi.fn(async (record) => ({ status: 'planned', record })), start: vi.fn(async () => {}), finish: vi.fn(async () => {}) };
    const validateGitTransportContext = vi.fn(async () => ({ endpoint: parentEndpoint, endpointFingerprint: fingerprintRemoteUrl(parentEndpoint),
      transportMode: 'managed', credentialId: 'opaque-credential', transportRevision: 'transport_one' }));
    const service = createNetworkOperations({
      validateGitTransportContext,
      validateGitAuxiliaryContext, credentialResolver, credentialBroker: broker,
      runtimeIdentity: { id: 'fixture', platform: 'web' }, inheritedEnv: fixture.env,
      timeoutMs, auditStore,
      spawnImpl: (binary, args, options) => {
        calls.push({ args, options });
        if (args.includes('lfs') || args.includes('push') || args.includes('fetch') || args.includes('ls-remote')) {
          return transfers.spawnImpl(binary, args, options);
        }
        return spawn(binary, args, options);
      },
    });
    const pushRequest = request('push', { directory: fixture.directory,
      remote: { name: 'publish', endpoint: { displayUrl: parentEndpoint, fingerprint: fingerprintRemoteUrl(parentEndpoint) } } });
    return { ...fixture, service, calls, oid, lfsEndpoint, pinned, parentEndpoint, pushRequest,
      validateGitTransportContext, validateGitAuxiliaryContext, credentialResolver, broker, auditStore, uploadResult, refResult, binaryResult, listedResult, transfers };
};

describe('Git network operations', () => {
  it.each([
    ['https', 'fetch', 'url.ext::unused.insteadof'],
    ['https', 'push', 'url.https://other.invalid/.pushinsteadof'],
    ['ssh', 'fetch', 'url.file:///unused.insteadof'],
  ])('refuses a repository rewrite before resolving credentials for %s %s', async (transport, operation, key) => {
    const run = setup({
      transport, enumerateManagedConfigKeys: null,
      spawnResponder: ({ args }) => {
        if (args.includes('--get-regexp') && new RegExp(args.at(-1)).test(key)) return { code: 0, stdout: `${key}\n` };
      },
    });
    const plan = await run.service.plan(request(operation, {
      remote: { name: 'publish', endpoint: { displayUrl: run.authority.endpoint, fingerprint: run.authority.endpointFingerprint } },
    }));
    expect(await run.service.execute(plan.operationId)).toMatchObject({ state: 'failed', error: { code: 'RUNTIME_UNSUPPORTED' } });
    expect(run.credentialResolver.resolve).not.toHaveBeenCalled();
    expect(run.credentialBroker.issue).not.toHaveBeenCalled();
    expect(run.calls.some(call => call.args.includes(operation))).toBe(false);
  });

  it('executes anonymous fetch without resolver or broker and audits an anonymous marker', async () => {
    const auditStore = { plan: vi.fn(async () => {}), start: vi.fn(async () => {}), finish: vi.fn(async () => {}) };
    const operation = setup({ mode: 'anonymous', auditStore,
      env: { PATH: '/bin', GIT_ASKPASS: '/ambient/askpass', SSH_AUTH_SOCK: '/ambient/agent',
        GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'http.extraHeader', GIT_CONFIG_VALUE_0: 'Authorization: ambient', HTTPS_PROXY: 'ambient' },
      enumerateManagedConfigKeys: async () => ['http.https://example.com/owner/.extraheader', 'http.sslcert', 'http.cookiefile', 'credential.helper'],
    });
    const plan = await operation.service.plan(request('fetch', { transportMode: 'anonymous' }));
    const result = await operation.service.execute(plan.operationId);
    expect(result.state).toBe('succeeded');
    expect(result.transport).toEqual({ mode: 'anonymous', verification: { status: 'anonymous' } });
    expect(result.completedSteps).not.toContain('authenticated');
    expect(operation.credentialResolver.resolve).not.toHaveBeenCalled();
    expect(operation.credentialBroker.start).not.toHaveBeenCalled();
    expect(operation.credentialBroker.issue).not.toHaveBeenCalled();
    const transfer = operation.calls.find((call) => call.args.includes('fetch'));
    expect(transfer.options.env).toMatchObject({ GIT_ALLOW_PROTOCOL: 'https', HOME: '/dev/null', GIT_TERMINAL_PROMPT: '0' });
    expect(JSON.stringify(transfer)).not.toContain('ambient');
    expect(transfer.args).toContain('http.https://example.com/owner/.extraheader=');
    expect(transfer.args).toContain('http.sslcert=');
    expect(auditStore.plan).toHaveBeenCalledWith(expect.objectContaining({ providerAccountId: null, transportReference: { kind: 'anonymous' } }));
    expect(JSON.stringify(result)).not.toMatch(/credentialId|accountId|top-secret/);
  });

  it('does not transfer anonymous writes or reuse a changed endpoint', async () => {
    const operation = setup({ mode: 'anonymous' });
    const sync = syncRequest();
    sync.push.transportMode = 'anonymous';
    const deletion = request('delete-remote-branch', { transportMode: 'anonymous' });
    delete deletion.sourceRef;
    for (const input of [request('push', { transportMode: 'anonymous' }), deletion, sync]) {
      await expect(operation.service.plan(input)).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
    }
    expect(operation.calls).toHaveLength(0);
    const plan = await operation.service.plan(request('fetch', { transportMode: 'anonymous' }));
    operation.authority.endpoint = 'https://example.com/changed.git';
    expect(await operation.service.execute(plan.operationId)).toMatchObject({ state: 'conflicted', error: { code: 'REMOTE_CHANGED' } });
    expect(operation.calls).toHaveLength(0);
    expect(operation.credentialResolver.resolve).not.toHaveBeenCalled();
  });

  it('reports a grant whose account needs attention as authentication required', async () => {
    let attention = false;
    const operation = setup({
      authorityFor: () => {
        if (!attention) return undefined;
        throw Object.assign(new Error('Git transport remote binding needs attention'), {
          code: 'SOURCE_CONTROL_BINDING_STALE', reason: 'needs-attention', status: 409,
        });
      },
    });
    const plan = await operation.service.plan(request('fetch'));
    attention = true;
    expect(await operation.service.execute(plan.operationId)).toMatchObject({ error: { code: 'AUTHENTICATION_REQUIRED' } });
    expect(operation.calls).toHaveLength(0);
  });

  it.each([false, true])('does not reuse anonymous parent authority for a submodule, exact grant=%s', async (granted) => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-anonymous-submodule-'));
    temporaryDirectories.push(directory);
    const operation = setup({ mode: 'anonymous', validateGitAuxiliaryContext: async ({ rawEndpoint }) => {
      if (!granted) throw Object.assign(new Error('Missing exact grant'), { code: 'GIT_AUXILIARY_AUTHORIZATION_REQUIRED' });
      return { endpoint: rawEndpoint, endpointFingerprint: fingerprintRemoteUrl(rawEndpoint), transportMode: 'anonymous', transportRevision: 'one' };
    }, spawnResponder: ({ args }) => {
      if (args.includes('HEAD:.gitmodules')) return { code: 0, stdout: 'submodule.child.path\nvendor/child\0submodule.child.url\n../child.git\0' };
      if (args.includes('ls-tree')) return { code: 0, stdout: `160000 commit ${SHA}\tvendor/child\0` };
      return { code: 0 };
    } });
    const result = await operation.service.hydrateBoundCheckout({ directory, parentRemoteName: 'publish',
      repositoryAuthority: { repositoryId: 'repo_one', bindingRevision: 2, configRevision: 'config_one' } });
    expect(result.submodules[0]).toMatchObject(granted
      ? { status: 'succeeded' }
      : { status: 'authorization-required', error: { code: 'AUTHENTICATION_REQUIRED' } });
    expect(operation.calls.some((call) => call.args.includes('clone'))).toBe(granted);
    expect(operation.credentialResolver.resolve).not.toHaveBeenCalled();
    expect(operation.credentialBroker.start).not.toHaveBeenCalled();
  });

  it('clones, fetches and pulls public HTTPS with no ambient authentication, including after a challenge', async () => {
    const fixture = await createLocalRepository();
    const bare = path.join(fixture.parent, 'public.git');
    await execFileAsync('git', ['clone', '--bare', fixture.directory, bare], { env: fixture.env });
    await execFileAsync('git', ['--git-dir', bare, 'update-server-info'], { env: fixture.env });
    const key = path.join(fixture.parent, 'server.key');
    const cert = path.join(fixture.parent, 'server.crt');
    await execFileAsync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=127.0.0.1', '-keyout', key, '-out', cert]);
    const requests = [];
    let challenge = false;
    const server = https.createServer({ key: await fs.readFile(key), cert: await fs.readFile(cert) }, async (incoming, response) => {
      requests.push(incoming.headers);
      if (challenge) { response.writeHead(401, { 'www-authenticate': 'Basic realm="git"' }).end(); return; }
      const file = path.resolve(fixture.parent, `.${new URL(incoming.url, 'https://localhost').pathname}`);
      if (!file.startsWith(`${bare}/`)) { response.writeHead(404).end(); return; }
      try { response.end(await fs.readFile(file)); } catch { response.writeHead(404).end(); }
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const endpoint = `https://127.0.0.1:${server.address().port}/public.git`;
      const marker = path.join(fixture.parent, 'ambient-called');
      const helper = path.join(fixture.parent, 'ambient-helper');
      await fs.writeFile(helper, `#!/bin/sh\ntouch '${marker}'\n`);
      await fs.chmod(helper, 0o700);
      await fs.writeFile(path.join(fixture.parent, '.netrc'), 'machine 127.0.0.1 login ambient password ambient-secret\n');
      const cookie = path.join(fixture.parent, 'cookies');
      await fs.writeFile(cookie, '127.0.0.1\tFALSE\t/\tTRUE\t2147483647\tambient-cookie\tsecret\n');
      const globalConfig = path.join(fixture.parent, '.gitconfig');
      await fs.writeFile(globalConfig, `[credential]\nhelper = ${helper}\n[http]\nextraHeader = Authorization: Bearer ambient-global\ncookieFile = ${cookie}\n`);
      const credentialResolver = { resolve: vi.fn(async () => { throw new Error('Credential resolver must not run'); }) };
      const binding = createBindingService({ store: createBindingStore({ filePath: path.join(fixture.parent, 'bindings.json') }), resolveRepository: resolveRepositoryIdentity });
      const destination = path.join(fixture.parent, 'checkout');
      const service = createNetworkOperations({
        validateGitTransportContext: async () => ({ endpoint, endpointFingerprint: fingerprintRemoteUrl(endpoint), transportMode: 'anonymous', transportRevision: 'one' }),
        credentialResolver, bindClonedRepository: binding.bindClonedRepository,
        validateGitAuxiliaryContext: binding.validateGitAuxiliaryContext,
        runtimeIdentity: { id: 'public-https-test', platform: 'web' },
        inheritedEnv: { ...fixture.env, HOME: fixture.parent, GIT_CONFIG_GLOBAL: globalConfig, GIT_ASKPASS: helper,
          SSH_ASKPASS: helper, SSH_AUTH_SOCK: marker, HTTPS_PROXY: 'http://127.0.0.1:1', GIT_TRACE_CURL: marker },
        // Only the fixture accepts its self-signed certificate. Production argv still enforces TLS.
        spawnImpl: (file, args, options) => spawn(file, args.some((arg) => ['fetch', 'clone'].includes(arg))
          ? ['-c', 'http.sslVerify=false', ...args.map((arg) => arg.endsWith('.sslVerify=true') || arg === 'http.sslVerify=true' ? arg.replace(/true$/, 'false') : arg)] : args, options),
      });
      const cloned = await service.plan({ operation: 'clone', remoteUrl: endpoint, destinationPath: destination, transportMode: 'anonymous' });
      const cloneResult = await service.execute(cloned.operationId);
      expect(cloneResult, JSON.stringify(cloneResult)).toMatchObject({ state: 'succeeded' });
      expect(await binding.get(destination)).toMatchObject({ revision: 1, binding: { remotes: [{ mode: 'anonymous' }] } });
      expect(await fs.readFile(path.join(destination, 'README.md'), 'utf8')).toBe('ordinary content\n');
      const included = path.join(fixture.parent, 'local-auth.config');
      await fs.writeFile(included, `[http "${endpoint}/"]\nextraHeader = Authorization: Bearer ambient-local\nextraHeader = PRIVATE-TOKEN: ambient-private\ncookieFile = ${cookie}\n[credential]\nhelper = ${helper}\n[core]\naskPass = ${helper}\n`);
      await execFileAsync('git', ['config', 'include.path', included], { cwd: destination, env: fixture.env });
      const remote = { name: 'origin', endpoint: { displayUrl: endpoint, fingerprint: fingerprintRemoteUrl(endpoint) } };
      for (const operation of ['fetch', 'pull']) {
        const planned = await service.plan(request(operation, { directory: destination, remote, transportMode: 'anonymous', sourceRef: 'refs/heads/published', destinationRef: operation === 'pull' ? 'refs/heads/published' : 'refs/remotes/origin/published' }));
        const result = await service.execute(planned.operationId);
        expect(result, JSON.stringify(result)).toMatchObject({ state: 'succeeded' });
      }
      challenge = true;
      const denied = await service.plan(request('fetch', { directory: destination, remote, transportMode: 'anonymous' }));
      expect(await service.execute(denied.operationId)).toMatchObject({ state: 'failed' });
      challenge = false;
      await execFileAsync('git', ['config', 'http.sslCert', '/missing/ambient-cert'], { cwd: destination, env: fixture.env });
      const certificatePlan = await service.plan(request('fetch', { directory: destination, remote, transportMode: 'anonymous' }));
      const certificateResult = await service.execute(certificatePlan.operationId);
      // Some Git/Curl builds reject an empty certificate reset rather than ignoring it. Never retry with host auth.
      expect(['succeeded', 'failed']).toContain(certificateResult.state);
      expect(JSON.stringify(certificateResult)).not.toContain('/missing/ambient-cert');
      expect(requests.length).toBeGreaterThan(3);
      for (const headers of requests) {
        expect(headers.authorization).toBeUndefined();
        expect(headers.cookie).toBeUndefined();
        expect(headers['private-token']).toBeUndefined();
      }
      expect(credentialResolver.resolve).not.toHaveBeenCalled();
      await expect(fs.stat(marker)).rejects.toMatchObject({ code: 'ENOENT' });
    } finally { await new Promise((resolve) => server.close(resolve)); }
  }, 30_000);
  it.each(['https', 'ssh'])('uploads only pinned source LFS objects before publishing the %s Git ref', async (transport) => {
    const { service, calls, oid, lfsEndpoint, pinned, parentEndpoint, pushRequest, validateGitAuxiliaryContext, credentialResolver, auditStore, broker } = await createLfsPublicationFixture({ transport });
    const planned = await service.plan(pushRequest);
    const result = await service.execute(planned.operationId);
    expect(result.state).toBe('succeeded');
    const publications = calls.filter((call) => call.args.includes('push'));
    expect(publications).toHaveLength(2);
    expect(publications[0].args.slice(publications[0].args.indexOf('lfs'))).toEqual(['lfs', 'push', '--object-id', 'openchamber-lfs', oid]);
    expect(publications[0].args).not.toContain('--all');
    expect(publications[0].args).toContain(`lfs.pushurl=${lfsEndpoint}`);
    expect(publications[1].args.slice(-4)).toEqual(['push', '--', parentEndpoint, `${pinned}:refs/heads/published`]);
    expect(validateGitAuxiliaryContext).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'lfs', rawEndpoint: lfsEndpoint, directory: expect.any(String), repositoryId: 'repo_one',
    }));
    expect(credentialResolver.resolve).toHaveBeenCalledWith(expect.objectContaining({ credentialId: 'lfs-only' }));
    expect(JSON.stringify(result)).not.toMatch(/lfs-secret|parent-secret|media\.example/);
    expect(publications[0].options.env).not.toHaveProperty('OPENCHAMBER_GIT_SSH_KEY');
    expect(publications[0].options.env.HOME).toBe(publications[0].options.cwd);
    await expect(fs.stat(publications[0].options.cwd)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(broker.revoke).toHaveBeenCalledWith(`${planned.operationId}:lfs-upload`);
    expect(broker.issue.mock.calls.map(([input]) => input.operationId)).toEqual(transport === 'https'
      ? [`${planned.operationId}:lfs-upload`, planned.operationId] : [`${planned.operationId}:lfs-upload`]);
    expect(auditStore.plan).toHaveBeenCalledWith(expect.objectContaining({
      id: `git:${planned.operationId}:lfs-upload`, transportReference: { kind: 'managed', credentialId: 'lfs-only' },
      target: { kind: 'git-network', operation: 'push', remotes: [{ role: 'push', name: 'lfs-upload',
        endpointFingerprint: fingerprintRemoteUrl(lfsEndpoint), sourceRef: 'refs/heads/feature' }] },
    }));
    expect(JSON.stringify(auditStore.plan.mock.calls)).not.toMatch(/https:\/\/|lfs-secret|parent-secret/);
  });

  it.each(['checkout inspection', 'publication preparation'])('accepts identical global and local canonical LFS filters during %s', async (operation) => {
    const fixture = await createLfsPublicationFixture();
    await fixture.git('checkout', 'feature');
    fixture.env.GIT_CONFIG_GLOBAL = path.join(fixture.parent, 'global.gitconfig');
    for (const [key, value] of [
      ['filter.lfs.clean', 'git-lfs clean -- %f'],
      ['filter.lfs.smudge', 'git-lfs smudge -- %f'],
      ['filter.lfs.process', 'git-lfs filter-process'],
      ['filter.lfs.required', 'true'],
    ]) {
      await fixture.git('config', '--global', key, value);
      await fixture.git('config', '--local', key, value);
    }
    if (operation === 'checkout inspection') {
      const result = await fixture.service.inspectCheckoutHydration({
        directory: fixture.directory, parentEndpoint: ENDPOINT, parentRemoteName: 'publish',
      });
      expect(result.requirements).toEqual([{ kind: 'lfs', path: '.', endpoint: {
        displayUrl: fixture.lfsEndpoint, fingerprint: fingerprintRemoteUrl(fixture.lfsEndpoint),
      } }]);
      expect(fixture.transfers.calls.some((call) => call.args.includes('fetch') || call.args.includes('push') || call.args.includes('clone'))).toBe(false);
    } else {
      const plan = await fixture.service.plan(fixture.pushRequest);
      expect(await fixture.service.execute(plan.operationId)).toMatchObject({ state: 'succeeded' });
      expect(fixture.transfers.calls.filter((call) => call.args.includes('push'))).toHaveLength(2);
    }
  });

  it('publishes ordinary history without probing git-lfs or adding a network transfer', async () => {
    const fixture = await createLfsPublicationFixture({ ordinary: true });
    fixture.binaryResult.code = 1;
    fixture.binaryResult.stdout = '';
    const plan = await fixture.service.plan(fixture.pushRequest);
    expect((await fixture.service.execute(plan.operationId)).state).toBe('succeeded');
    expect(fixture.calls.filter((call) => call.args.includes('push'))).toHaveLength(1);
    expect(fixture.calls.some((call) => call.args.includes('lfs'))).toBe(false);
    expect(fixture.validateGitAuxiliaryContext).not.toHaveBeenCalled();
    expect(fixture.auditStore.plan).toHaveBeenCalledOnce();
  });

  it('uploads through real git-lfs using only the exact LFS broker credential', async ({ skip }) => {
    const fixture = await createLocalRepository();
    try { await fixture.git('lfs', 'version'); } catch (error) {
      if (error.code === 1 && error.stderr.includes("'lfs' is not a git command")) {
        skip('git-lfs is not installed; real HTTPS upload verification requires the system client');
      }
      throw error;
    }
    const key = path.join(fixture.parent, 'server.key');
    const cert = path.join(fixture.parent, 'server.crt');
    await execFileAsync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
      '-subj', '/CN=127.0.0.1', '-keyout', key, '-out', cert]);
    const data = Buffer.from('selected LFS object\n');
    const oid = crypto.createHash('sha256').update(data).digest('hex');
    const requests = [];
    const uploaded = [];
    let endpoint;
    const server = https.createServer({ key: await fs.readFile(key), cert: await fs.readFile(cert) }, (req, res) => {
      const chunks = [];
      req.on('data', (chunk) => chunks.push(chunk));
      req.on('end', () => {
        requests.push({ path: req.url, authorization: req.headers.authorization });
        if (req.headers.authorization !== `Basic ${Buffer.from('oauth2:lfs-fixture-secret').toString('base64')}`) {
          res.writeHead(401, { 'www-authenticate': 'Basic realm="lfs"' }).end();
          return;
        }
        if (req.url === '/storage/objects/batch') {
          const request = JSON.parse(Buffer.concat(chunks).toString());
          res.writeHead(200, { 'content-type': 'application/vnd.git-lfs+json' }).end(JSON.stringify({
            // No `authenticated` flag: like GitLab, the upload href needs the same Basic credential as the batch call.
            transfer: 'basic', objects: request.objects.map((object) => ({ ...object,
              actions: { upload: { href: `${endpoint}/upload/${object.oid}` } } })),
          }));
        } else if (req.url === `/storage/upload/${oid}`) {
          uploaded.push(Buffer.concat(chunks));
          res.writeHead(200).end();
        } else res.writeHead(404).end();
      });
    });
    const broker = (await import('./credential-broker.js')).createGitCredentialBroker();
    try {
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
      endpoint = `https://127.0.0.1:${server.address().port}/storage`;
      await fs.writeFile(path.join(fixture.directory, 'asset.bin'), `version https://git-lfs.github.com/spec/v1\noid sha256:${oid}\nsize ${data.length}\n`);
      await fs.writeFile(path.join(fixture.directory, '.lfsconfig'), `[lfs]\nurl = ${endpoint}\n`);
      await fixture.git('add', '.');
      await fixture.git('commit', '-m', 'LFS source');
      await fixture.git('branch', 'feature');
      const storage = path.join(fixture.directory, '.git', 'lfs', 'objects', oid.slice(0, 2), oid.slice(2, 4));
      await fs.mkdir(storage, { recursive: true });
      await fs.writeFile(path.join(storage, oid), data);
      await fixture.git('reset', '--hard', 'HEAD^');
      await fs.writeFile(path.join(fixture.parent, '.netrc'), 'machine 127.0.0.1 login ambient password ambient-secret\n');
      let refPublished = false;
      let uploadDirectory;
      const credentialResolver = { resolve: vi.fn(async ({ endpoint: allowedEndpoint, credentialId }) => ({
        mode: 'managed', transport: 'https', username: 'oauth2', password: credentialId === 'lfs-only' ? 'lfs-fixture-secret' : 'parent-fixture-secret', allowedEndpoint,
      })) };
      const service = createNetworkOperations({
        credentialResolver, credentialBroker: broker,
        validateGitTransportContext: async () => ({ endpoint: ENDPOINT, endpointFingerprint: fingerprintRemoteUrl(ENDPOINT),
          transportMode: 'managed', credentialId: 'parent', transportRevision: 'transport_one' }),
        validateGitAuxiliaryContext: async ({ rawEndpoint }) => {
          expect(rawEndpoint).toBe(endpoint);
          return { endpoint, endpointFingerprint: fingerprintRemoteUrl(endpoint), transportMode: 'managed', credentialId: 'lfs-only', transportRevision: 'transport_one' };
        },
        runtimeIdentity: { id: 'fixture', platform: 'web' }, inheritedEnv: { ...fixture.env, LFS_DEBUG_HTTP: '1', GIT_LFS_SKIP_PUSH: '1' },
        timeoutMs: 15_000,
        spawnImpl: (binary, args, options) => {
          if (args.includes('push') && !args.includes('lfs')) {
            expect(uploaded).toEqual([data]);
            refPublished = true;
            return createSpawn().spawnImpl(binary, args, options);
          }
          if (args.includes('--object-id')) {
            uploadDirectory = options.cwd;
            expect(options.env.LFS_DEBUG_HTTP).toBeUndefined();
            expect(options.env.GIT_LFS_SKIP_PUSH).toBeUndefined();
            // Only this disposable TLS fixture overrides certificate validation.
            const index = args.indexOf('lfs');
            return spawn(binary, [...args.slice(0, index), '-c', 'http.sslVerify=false', '-c', `http.${endpoint}.sslVerify=false`, ...args.slice(index)], options);
          }
          return spawn(binary, args, options);
        },
      });
      const plan = await service.plan(request('push', { directory: fixture.directory }));
      const result = await service.execute(plan.operationId);
      expect(result, JSON.stringify(result)).toMatchObject({ state: 'succeeded' });
      expect(refPublished).toBe(true);
      expect(requests.map((request) => request.path)).toEqual(['/storage/objects/batch', `/storage/upload/${oid}`]);
      expect(requests.every((request) => request.authorization === `Basic ${Buffer.from('oauth2:lfs-fixture-secret').toString('base64')}`)).toBe(true);
      expect(broker.snapshot().activeOperations).toBe(0);
      expect(credentialResolver.resolve).toHaveBeenCalledWith(expect.objectContaining({ credentialId: 'lfs-only',
        endpoint: { protocol: 'https', host: '127.0.0.1', port: server.address().port, path: 'storage' } }));
      await expect(fs.stat(uploadDirectory)).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      await broker.close();
      await new Promise((resolve) => server.close(resolve));
    }
  }, 30_000);

  it('ignores unrelated refs and working-tree LFS configuration when publishing a pinned source', async () => {
    const fixture = await createLfsPublicationFixture();
    const unrelated = 'e'.repeat(64);
    await fs.writeFile(path.join(fixture.directory, 'unrelated.bin'), `version https://git-lfs.github.com/spec/v1\noid sha256:${unrelated}\nsize 12\n`);
    await fs.writeFile(path.join(fixture.directory, '.lfsconfig'), '[lfs]\nurl = https://ungranted.invalid/storage\n');
    await fixture.git('add', '.');
    await fixture.git('commit', '-m', 'unrelated HEAD');
    const plan = await fixture.service.plan(fixture.pushRequest);
    expect((await fixture.service.execute(plan.operationId)).state).toBe('succeeded');
    const upload = fixture.calls.find((call) => call.args.includes('--object-id'));
    expect(upload.args.slice(upload.args.indexOf('lfs'))).toEqual(['lfs', 'push', '--object-id', 'openchamber-lfs', fixture.oid]);
    expect(upload.args).toContain(`lfs.pushurl=${fixture.lfsEndpoint}`);
    expect(upload.args).not.toContain(unrelated);
    expect(fixture.calls.some((call) => call.args.includes('ls-remote'))).toBe(false);
  });

  // A history with more LFS pointers than one publication scan accepts, then
  // one new commit with one new pointer on top of it.
  const createLongLfsHistory = async () => {
    const fixture = await createLfsPublicationFixture();
    await fixture.git('checkout', '-q', 'feature');
    for (let index = 0; index <= LFS_DISCOVERY_LIMITS.maxPublicRecords; index += 1) {
      await fs.writeFile(path.join(fixture.directory, `published-${index}.bin`),
        `version https://git-lfs.github.com/spec/v1\noid sha256:${index.toString(16).padStart(64, '0')}\nsize 12\n`);
    }
    await fixture.git('add', '.');
    await fixture.git('commit', '-m', 'published LFS history');
    const published = await fixture.git('rev-parse', 'HEAD');
    const added = 'f'.repeat(64);
    await fs.writeFile(path.join(fixture.directory, 'added.bin'), `version https://git-lfs.github.com/spec/v1\noid sha256:${added}\nsize 12\n`);
    await fixture.git('add', '.');
    await fixture.git('commit', '-m', 'one new LFS file');
    return { ...fixture, published, added };
  };

  it('leaves history the push endpoint lists out of the LFS publication scan', async () => {
    const fixture = await createLongLfsHistory();
    fixture.listedResult.stdout = `${fixture.published}\trefs/heads/published\n${'c'.repeat(40)}\trefs/heads/elsewhere\n`;
    const plan = await fixture.service.plan(fixture.pushRequest);
    const result = await fixture.service.execute(plan.operationId);
    expect(result, JSON.stringify(result)).toMatchObject({ state: 'succeeded' });
    const listing = fixture.calls.find((call) => call.args.includes('ls-remote'));
    expect(listing.args.slice(listing.args.indexOf('ls-remote'))).toEqual(['ls-remote', '--heads', '--tags', '--', fixture.parentEndpoint]);
    const upload = fixture.calls.find((call) => call.args.includes('--object-id'));
    expect(upload.args.slice(upload.args.indexOf('lfs'))).toEqual(['lfs', 'push', '--object-id', 'openchamber-lfs', fixture.added]);
    expect(fixture.calls.some((call) => call.args.includes('push') && !call.args.includes('lfs'))).toBe(true);
  });

  // Tracking refs say what some server had at the last fetch or push, not what
  // the current push endpoint has now, so they never shrink the scan.
  it.each([
    ['a separate fetch URL', () => ''],
    ['a changed remote URL', () => `${'c'.repeat(40)}\trefs/heads/published\n`],
    ['a deleted remote branch', ({ base }) => `${base}\trefs/heads/main\n`],
    ['an unreachable push endpoint', () => null],
  ])('fails publication instead of trusting tracking refs from %s', async (_case, listed) => {
    const fixture = await createLongLfsHistory();
    await fixture.git('update-ref', 'refs/remotes/publish/published', fixture.published);
    const base = await fixture.git('rev-list', '--max-parents=0', 'HEAD');
    const stdout = listed({ base });
    if (stdout === null) Object.assign(fixture.listedResult, { code: 128, stdout: '', stderr: 'fatal: unable to access' });
    else fixture.listedResult.stdout = stdout;
    const plan = await fixture.service.plan(fixture.pushRequest);
    const result = await fixture.service.execute(plan.operationId);
    expect(result, JSON.stringify(result)).toMatchObject({ state: 'failed', error: { code: 'INVALID_REQUEST' } });
    expect(result.error.message).toMatch(/Git refs were not published/);
    expect(fixture.calls.some((call) => call.args.includes('ls-remote'))).toBe(true);
    expect(fixture.calls.some((call) => call.args.includes('--object-id'))).toBe(false);
    expect(fixture.calls.some((call) => call.args.includes('push'))).toBe(false);
  });

  it.each(['missing', 'system', 'wrong-endpoint', 'wrong-credential', 'client-missing'])('blocks LFS and Git publication for %s', async (problem) => {
    const fixture = await createLfsPublicationFixture();
    if (problem === 'missing') fixture.validateGitAuxiliaryContext.mockRejectedValue(Object.assign(new Error('private endpoint details'), { code: 'GIT_AUXILIARY_AUTHORIZATION_REQUIRED' }));
    if (problem === 'system' || problem === 'wrong-endpoint') fixture.validateGitAuxiliaryContext.mockResolvedValue({
      endpoint: problem === 'wrong-endpoint' ? 'https://other.example/storage' : fixture.lfsEndpoint,
      endpointFingerprint: fingerprintRemoteUrl(fixture.lfsEndpoint), transportMode: problem === 'system' ? 'system' : 'managed', credentialId: 'lfs-only',
    });
    if (problem === 'wrong-credential') {
      const resolve = fixture.credentialResolver.resolve.getMockImplementation();
      fixture.credentialResolver.resolve.mockImplementation((input) => {
        if (input.credentialId === 'lfs-only') throw new Error('stored credential is unavailable');
        return resolve(input);
      });
    }
    if (problem === 'client-missing') Object.assign(fixture.binaryResult, { code: 1, stdout: '' });
    const plan = await fixture.service.plan(fixture.pushRequest);
    const result = await fixture.service.execute(plan.operationId);
    expect(result).toMatchObject({ state: 'failed', error: { code: problem === 'client-missing' ? 'GIT_LFS_CLIENT_MISSING' : 'AUTHENTICATION_REQUIRED' } });
    expect(result.error.message).toMatch(problem === 'client-missing' ? /Install git-lfs/ : /Grant.*stored credential/);
    expect(fixture.calls.some((call) => call.args.includes('push'))).toBe(false);
    expect(JSON.stringify(result)).not.toMatch(/private endpoint|lfs-secret|parent-secret/);
    for (const call of fixture.calls.filter((call) => call.args.includes('init'))) {
      await expect(fs.stat(call.options.cwd)).rejects.toMatchObject({ code: 'ENOENT' });
    }
  });

  it('refuses a repository URL rewrite before resolving the LFS upload credential', async () => {
    const fixture = await createLfsPublicationFixture();
    await fixture.git('config', 'url.https://ungranted.invalid/.pushInsteadOf', fixture.parentEndpoint);
    const plan = await fixture.service.plan(fixture.pushRequest);
    const result = await fixture.service.execute(plan.operationId);
    expect(result).toMatchObject({ state: 'failed', error: { code: 'RUNTIME_UNSUPPORTED' } });
    expect(fixture.credentialResolver.resolve).not.toHaveBeenCalled();
    expect(fixture.broker.issue).not.toHaveBeenCalled();
    expect(fixture.auditStore.plan).toHaveBeenCalledOnce();
    expect(fixture.calls.some((call) => call.args.includes('init') || call.args.includes('push'))).toBe(false);
  });

  it.each(['grant', 'source', 'config'])('revalidates the %s after LFS credentials resolve', async (changed) => {
    const fixture = await createLfsPublicationFixture();
    const resolve = fixture.credentialResolver.resolve.getMockImplementation();
    fixture.credentialResolver.resolve.mockImplementation(async (input) => {
      if (input.credentialId === 'lfs-only') {
        if (changed === 'grant') fixture.validateGitAuxiliaryContext.mockResolvedValue({
          endpoint: fixture.lfsEndpoint, endpointFingerprint: fingerprintRemoteUrl(fixture.lfsEndpoint), transportMode: 'managed', credentialId: 'changed', transportRevision: 'changed',
        });
        else if (changed === 'config') await fixture.git('config', 'lfs.pushurl', 'https://changed.example/storage');
        else await fixture.git('update-ref', 'refs/heads/feature', 'HEAD');
      }
      return resolve(input);
    });
    const plan = await fixture.service.plan(fixture.pushRequest);
    expect(await fixture.service.execute(plan.operationId)).toMatchObject({ state: 'conflicted', error: { code: changed === 'grant' ? 'REMOTE_CHANGED' : 'STALE_CONFIG' } });
    expect(fixture.calls.some((call) => call.args.includes('push'))).toBe(false);
    expect(fixture.broker.revoke).toHaveBeenCalledWith(`${plan.operationId}:lfs-upload`);
  });

  it.each(['cancel', 'timeout'])('owns and cleans an LFS upload interrupted by %s without publishing refs', async (reason) => {
    const fixture = await createLfsPublicationFixture({ timeoutMs: reason === 'timeout' ? 2_000 : 10_000 });
    fixture.uploadResult.manual = true;
    const plan = await fixture.service.plan(fixture.pushRequest);
    const running = fixture.service.execute(plan.operationId);
    await vi.waitFor(() => expect(fixture.calls.some((call) => call.args.includes('--object-id'))).toBe(true));
    if (reason === 'cancel') fixture.service.cancel(plan.operationId);
    const result = await running;
    expect(result).toMatchObject({ state: 'cancelled', error: { code: reason === 'cancel' ? 'CANCELLED' : 'TIMEOUT' } });
    expect(result.completedSteps).not.toContain('transferred');
    expect(fixture.calls.filter((call) => call.args.includes('push'))).toHaveLength(1);
    expect(fixture.transfers.children.at(-1).kill).toHaveBeenCalled();
    const upload = fixture.calls.find((call) => call.args.includes('--object-id'));
    await expect(fs.stat(upload.options.cwd)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(fixture.broker.revoke).toHaveBeenCalledWith(`${plan.operationId}:lfs-upload`);
    expect(fixture.broker.revoke).toHaveBeenCalledWith(plan.operationId);
    expect(fixture.auditStore.finish).toHaveBeenCalledWith(`git:${plan.operationId}:lfs-upload`, expect.objectContaining({ state: 'cancelled' }));
  });

  it('does not publish refs after upload failure or claim success after subsequent Git push failure', async () => {
    for (const uploadFails of [true, false]) {
      const fixture = await createLfsPublicationFixture();
      Object.assign(uploadFails ? fixture.uploadResult : fixture.refResult, { code: 1, stderr: uploadFails ? 'rejected lfs-secret' : 'rejected parent-secret' });
      const plan = await fixture.service.plan(fixture.pushRequest);
      const result = await fixture.service.execute(plan.operationId);
      expect(result.state).toBe('failed');
      expect(fixture.calls.filter((call) => call.args.includes('push'))).toHaveLength(uploadFails ? 1 : 2);
      if (!uploadFails) expect(result.error.message).toContain('LFS objects were uploaded');
      expect(JSON.stringify(result)).not.toMatch(/lfs-secret|parent-secret/);
    }
  });

  it.each(['cancel-after-upload', 'credential-cleanup', 'audit-completion'])('blocks ref publication on %s after LFS upload', async (failure) => {
    const fixture = await createLfsPublicationFixture();
    const plan = await fixture.service.plan(fixture.pushRequest);
    if (failure === 'cancel-after-upload') fixture.uploadResult.onSpawn = ({ child }) => {
      child.once('close', () => fixture.service.cancel(plan.operationId));
    };
    if (failure === 'credential-cleanup') fixture.broker.issue.mockImplementation(({ operationId }) => ({
      gitConfigArgs: [], revoke: () => { if (operationId.endsWith(':lfs-upload')) throw new Error('private cleanup failure'); },
    }));
    if (failure === 'audit-completion') fixture.auditStore.finish.mockImplementation(async (id) => {
      if (id.endsWith(':lfs-upload')) throw new Error('private audit failure');
    });
    const result = await fixture.service.execute(plan.operationId);
    expect(result).toMatchObject({ state: failure === 'cancel-after-upload' ? 'cancelled' : 'failed',
      error: { code: failure === 'cancel-after-upload' ? 'CANCELLED' : 'UNKNOWN' } });
    expect(fixture.calls.filter((call) => call.args.includes('push'))).toHaveLength(1);
    await expect(fs.stat(fixture.calls.find((call) => call.args.includes('--object-id')).options.cwd)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(JSON.stringify(result)).not.toContain('private');
  });

  it.each(['missing-grant', 'missing-client', 'push-failure', 'success'])('preserves completed Sync integration with LFS publication outcome %s', async (outcome) => {
    const fixture = await createLfsPublicationFixture();
    await fixture.git('checkout', 'feature');
    await fixture.git('rm', 'asset.bin');
    await fixture.git('commit', '-m', 'remove pointer from tip but retain history');
    const source = await fixture.git('rev-parse', 'HEAD');
    await fixture.git('checkout', 'published');
    await fixture.git('update-ref', 'refs/remotes/upstream/main', source);
    if (outcome === 'missing-grant') fixture.validateGitAuxiliaryContext.mockRejectedValue(Object.assign(new Error('not granted'), { code: 'GIT_AUXILIARY_AUTHORIZATION_REQUIRED' }));
    if (outcome === 'missing-client') Object.assign(fixture.binaryResult, { code: 1, stdout: '' });
    if (outcome === 'push-failure') Object.assign(fixture.refResult, { code: 1 });
    const plan = await fixture.service.plan(syncRequest({ directory: fixture.directory }));
    const result = await fixture.service.execute(plan.operationId);
    expect(result.state).toBe(outcome === 'success' ? 'succeeded' : 'partial');
    expect(result.stepResults).toMatchObject([
      { step: 'fetch', status: 'succeeded' }, { step: 'pull', status: 'succeeded' },
      { step: 'push', status: outcome === 'success' ? 'succeeded' : 'failed' },
    ]);
    expect(await fixture.git('rev-parse', 'HEAD')).toBe(source);
    if (outcome === 'missing-client') expect(result.stepResults[2].error.code).toBe('GIT_LFS_CLIENT_MISSING');
    if (outcome === 'missing-grant') expect(result.error.code).toBe('AUTHENTICATION_REQUIRED');
    if (outcome.startsWith('missing')) expect(fixture.calls.some((call) => call.args.includes('push'))).toBe(false);
    else expect(fixture.calls.findLast((call) => call.args.includes('push')).args).toContain(`${source}:refs/heads/published`);
  });

  const remoteFetchRequest = () => {
    const input = request('fetch');
    delete input.sourceRef;
    delete input.destinationRef;
    return { ...input, fetchScope: 'remote' };
  };

  it.each(['managed', 'system', 'anonymous'])('remote Fetch resolves configured heads on the selected remote using %s transport', async (mode) => {
    const auditStore = {
      plan: vi.fn(async (record) => ({ status: 'planned', record: { ...record, state: 'planned' } })),
      start: vi.fn(async () => ({})), finish: vi.fn(async () => ({})),
    };
    const operation = setup({ mode, auditStore, spawnResponder: ({ args }) => args[0] === 'config'
      ? { code: 0, stdout: '+refs/heads/*:refs/remotes/publish/*\0' } : { code: 0 } });
    expect(operation.calls).toHaveLength(0);
    const planned = await operation.service.plan({ ...remoteFetchRequest(), transportMode: mode });
    expect(operation.calls.every((call) => call.args[0] === 'config')).toBe(true);
    expect(operation.credentialResolver.resolve).not.toHaveBeenCalled();
    const [result, duplicate] = await Promise.all([
      operation.service.execute(planned.operationId), operation.service.execute(planned.operationId),
    ]);
    expect(result.state).toBe('succeeded');
    expect(duplicate).toEqual(result);
    const transfers = operation.calls.filter((call) => call.args.includes('fetch'));
    expect(transfers).toHaveLength(1);
    expect(transfers[0].args.slice(transfers[0].args.indexOf('fetch'))).toEqual([
      'fetch', '--atomic', '--no-tags', '--no-prune', '--no-prune-tags', '--no-recurse-submodules', '--refmap=',
      '--', ENDPOINT, '+refs/heads/*:refs/remotes/publish/*',
    ]);
    expect(operation.resolveRef).not.toHaveBeenCalled();
    expect(operation.resolveSymbolicRef).not.toHaveBeenCalled();
    expect(auditStore.plan.mock.calls[0][0].target).toEqual({
      kind: 'git-network', operation: 'fetch', fetchScope: 'remote', force: true,
      remotes: [{ role: 'operation', name: 'publish', endpointFingerprint: fingerprintRemoteUrl(ENDPOINT) }],
    });
    expect(JSON.stringify(auditStore.plan.mock.calls)).not.toContain(ENDPOINT);
  });

  it.each([1, 2])('remote Fetch rejects mapping drift at execution validation %s before transfer', async (changeAt) => {
    let reads = 0;
    const operation = setup({ mode: 'system', spawnResponder: () => ({ code: 0, stdout: reads++ >= changeAt
      ? 'refs/heads/*:refs/remotes/publish/*\0' : '+refs/heads/*:refs/remotes/publish/*\0' }) });
    const planned = await operation.service.plan({ ...remoteFetchRequest(), transportMode: 'system' });
    const result = await operation.service.execute(planned.operationId);
    expect(result).toMatchObject({ state: 'conflicted', error: { code: 'STALE_CONFIG' } });
    expect(operation.calls.every((call) => call.args[0] === 'config')).toBe(true);
    expect(operation.credentialResolver.resolve).not.toHaveBeenCalled();
  });

  it.each([
    { code: 1 }, { code: 128, stderr: 'private config contents' },
    { code: 0, stdout: '+refs/*:refs/*\0' },
    { code: 0, stdout: 'x'.repeat(8193) },
  ])('remote Fetch rejects unavailable or unsupported configuration without a transfer', async (response) => {
    const operation = setup({ spawnResponder: () => response });
    await expect(operation.service.plan(remoteFetchRequest())).rejects.toBeInstanceOf(Error);
    expect(operation.calls).toHaveLength(1);
    expect(operation.credentialResolver.resolve).not.toHaveBeenCalled();
  });

  it('remote Fetch cancellation before execute starts no transfer', async () => {
    const operation = setup({ spawnResponder: () => ({ code: 0, stdout: '+refs/heads/*:refs/remotes/publish/*\0' }) });
    const planned = await operation.service.plan(remoteFetchRequest());
    expect((await operation.service.cancel(planned.operationId)).state).toBe('cancelled');
    await expect(operation.service.execute(planned.operationId)).rejects.toThrow('Git network operation cannot start');
    expect(operation.calls).toHaveLength(1);
    expect(operation.credentialResolver.resolve).not.toHaveBeenCalled();
  });

  const contributorSource = (overrides = {}) => ({
    context: {
      repositoryId: 'repo_one', bindingRevision: 2, accountId: 'account_one',
      instance: 'github.com', primaryRemote: 'origin', provider: 'github', directory: '/repository',
    },
    targetProject: { id: 'acme/app', owner: 'acme', name: 'app' },
    sourceProject: { id: 'alice/app', owner: 'alice', name: 'app' },
    number: 42, headRef: 'refs/heads/feature', headSha: SHA,
    requestedRemoteName: 'pr-alice', endpoint: ENDPOINT, classification: 'contributor-fork',
    ...overrides,
  });
  const contributorRequest = {
    context: {
      repositoryId: 'repo_one', bindingRevision: 2, accountId: 'account_one',
      instance: 'github.com', primaryRemote: 'origin', provider: 'github', directory: '/repository',
    },
    project: { id: 'acme/app', owner: 'acme', name: 'app' }, number: 42,
    expectedHeadSha: SHA, requestedRemoteName: 'pr-alice',
  };

  it('uses one audit identity for duplicate execute calls and records the compact result', async () => {
    const auditStore = {
      plan: vi.fn(async (record) => ({ status: 'planned', record: { ...record, state: 'planned' } })),
      start: vi.fn(async () => ({})),
      finish: vi.fn(async () => ({})),
    };
    const credentialId = createHttpsCredentialReference({
      provider: 'gitlab', instance: 'https://example.com', credentialId: 'credential-one',
      credentialRevision: 4, providerUserId: 'https://example.com#42',
    });
    const operation = setup({ auditStore, credentialId });
    const planned = await operation.service.plan(request());
    const [first, duplicate] = await Promise.all([
      operation.service.execute(planned.operationId),
      operation.service.execute(planned.operationId),
    ]);

    expect(first.state).toBe('succeeded');
    expect(duplicate).toEqual(first);
    expect(operation.calls.filter((call) => call.args.includes('push'))).toHaveLength(1);
    expect(auditStore.plan).toHaveBeenCalledOnce();
    expect(auditStore.plan).toHaveBeenCalledWith(expect.objectContaining({
      id: 'git:git_operation_one', initiator: 'user', executorKind: 'openchamber-server-git',
      repositoryId: 'repo_one', providerAccountId: 'https://example.com#42',
      transportReference: { kind: 'managed', credentialId },
    }));
    expect(auditStore.finish).toHaveBeenCalledOnce();
    expect(auditStore.finish).toHaveBeenLastCalledWith('git:git_operation_one', {
      state: 'succeeded', errorCode: null, steps: ['validated', 'authenticated', 'transferred'],
    });
  });

  it('preserves separate system and managed sync transport references', async () => {
    const auditStore = {
      plan: vi.fn(async (record) => ({ status: 'planned', record: { ...record, state: 'planned' } })),
      start: vi.fn(async () => ({})),
      finish: vi.fn(async () => ({})),
    };
    const credentialId = createHttpsCredentialReference({
      provider: 'github', instance: 'github.com', credentialId: 'github-credential',
      credentialRevision: 2, providerUserId: 'github.com#42',
    });
    const operation = setup({
      auditStore,
      credentialId,
      authorityFor: (input, authority) => input.endpointKind === 'fetch'
        ? { ...authority, transportMode: 'system', credentialId: undefined }
        : { ...authority, credentialId },
    });
    const input = syncRequest();
    input.fetch.transportMode = 'system';
    await operation.service.plan(input);

    expect(auditStore.plan).toHaveBeenCalledWith(expect.objectContaining({
      providerAccountId: 'github.com#42',
      transportReference: {
        kind: 'sync',
        fetch: { kind: 'system', marker: 'system-credentials' },
        push: { kind: 'managed', credentialId },
      },
    }));
  });

  it('audits contributor fetch with its exact credential and provider-user identity', async () => {
    const auditStore = {
      plan: vi.fn(async (record) => ({ status: 'planned', record: { ...record, state: 'planned' } })),
      start: vi.fn(async () => ({})),
      finish: vi.fn(async () => ({})),
    };
    const credentialId = createHttpsCredentialReference({
      provider: 'github', instance: 'github.com', credentialId: 'account_one',
      credentialRevision: 2, providerUserId: 'github.com#42',
    });
    const operation = setup({ auditStore, credentialId, resolveChangeRequestSource: vi.fn(async () => contributorSource()) });
    await operation.service.transferContributorHead({
      directory: '/repository', sourceRequest: contributorRequest, source: contributorSource(),
      credentialId, destinationRef: 'refs/remotes/pr-alice/feature',
    });

    expect(auditStore.plan).toHaveBeenCalledWith(expect.objectContaining({
      repositoryId: 'repo_one',
      providerAccountId: 'github.com#42',
      transportReference: { kind: 'managed', credentialId },
      target: expect.objectContaining({ operation: 'contributor-fetch' }),
    }));
  });

  it('does not expose a credential ID as provider identity for an older v2 reference without attribution', async () => {
    const auditStore = {
      plan: vi.fn(async (record) => ({ status: 'planned', record: { ...record, state: 'planned' } })),
      start: vi.fn(async () => ({})),
      finish: vi.fn(async () => ({})),
    };
    const attributed = createHttpsCredentialReference({
      provider: 'github', instance: 'github.com', credentialId: 'opaque-credential',
      credentialRevision: 2, providerUserId: 'github.com#42',
    });
    const credentialId = attributed.split(':').slice(0, -1).join(':');

    await setup({ auditStore, credentialId }).service.plan(request());

    expect(auditStore.plan).toHaveBeenCalledWith(expect.objectContaining({
      providerAccountId: null,
      transportReference: { kind: 'managed', credentialId },
    }));
  });

  it('rolls back registration when audit planning fails and does not touch audit on duplicate registration', async () => {
    const auditFailure = Object.assign(new Error('audit unavailable'), { code: 'AUDIT_UNAVAILABLE' });
    const failedAudit = {
      plan: vi.fn(async () => { throw auditFailure; }),
      start: vi.fn(),
      finish: vi.fn(),
    };
    const failed = setup({ auditStore: failedAudit });
    await expect(failed.service.plan(request())).rejects.toBe(auditFailure);
    expect(failed.service.get('git_operation_one')).toMatchObject({ state: 'cancelled' });
    expect(failedAudit.start).not.toHaveBeenCalled();

    const auditStore = {
      plan: vi.fn(async (record) => ({ status: 'planned', record: { ...record, state: 'planned' } })),
      start: vi.fn(),
      finish: vi.fn(),
    };
    const duplicate = setup({ auditStore });
    await duplicate.service.plan(request());
    await expect(duplicate.service.plan(request())).rejects.toMatchObject({ code: 'GIT_NETWORK_OPERATION_EXISTS' });
    expect(auditStore.plan).toHaveBeenCalledOnce();
    expect(duplicate.service.get('git_operation_one')).toMatchObject({ state: 'planned' });
  });

  it('re-resolves contributor authority and strips ambient credentials before managed fetch', async () => {
    const resolveChangeRequestSource = vi.fn(async () => contributorSource());
    const setupValue = setup({
      resolveChangeRequestSource,
      env: { GIT_ASKPASS: '/ambient/askpass', SSH_AUTH_SOCK: '/ambient/agent', HOME: '/ambient/home' },
    });
    const result = await setupValue.service.transferContributorHead({
      directory: '/repository', sourceRequest: contributorRequest, source: contributorSource(),
      credentialId: 'opaque-credential', destinationRef: 'refs/remotes/pr-alice/feature',
    });

    expect(result.state).toBe('succeeded');
    expect(resolveChangeRequestSource).toHaveBeenCalledTimes(3);
    expect(setupValue.calls).toHaveLength(1);
    const fetchCall = setupValue.calls[0];
    expect(fetchCall.args).toEqual(expect.arrayContaining([
      // Forced, so a force-pushed change request head still replaces the stale tracking ref.
      'fetch', '--no-tags', '--', ENDPOINT, '+refs/heads/feature:refs/remotes/pr-alice/feature',
    ]));
    expect(fetchCall.options.env.GIT_ASKPASS).toBeUndefined();
    expect(fetchCall.options.env.SSH_AUTH_SOCK).toBeUndefined();
    // An ambient ~/.netrc must not answer for the selected HTTPS account.
    expect(fetchCall.options.env.HOME).toBe('/dev/null');
    expect(fetchCall.options.env.GIT_CONFIG_GLOBAL).toBe('/dev/null');
    expect(fetchCall.options.env.GIT_TERMINAL_PROMPT).toBe('0');
  });

  it('lets managed fetch trust the directories the person trusted, and nothing else from their configuration', async () => {
    const setupValue = setup({
      resolveChangeRequestSource: vi.fn(async () => contributorSource()),
      trustedDirectoriesConfig: vi.fn(async () => '/tmp/trust/config'),
    });
    const result = await setupValue.service.transferContributorHead({
      directory: '/repository', sourceRequest: contributorRequest, source: contributorSource(),
      credentialId: 'opaque-credential', destinationRef: 'refs/remotes/pr-alice/feature',
    });

    expect(result.state).toBe('succeeded');
    expect(setupValue.calls[0].options.env.GIT_CONFIG_GLOBAL).toBe('/tmp/trust/config');
    expect(setupValue.calls[0].options.env.GIT_CONFIG_NOSYSTEM).toBe('1');
  });

  it('reports why a contributor fetch failed instead of blaming the account', async () => {
    const setupValue = setup({
      resolveChangeRequestSource: vi.fn(async () => contributorSource()),
      spawnResponder: ({ args }) => (args.includes('fetch')
        ? { code: 128, stderr: "fatal: detected dubious ownership in repository at '/repository'\n" }
        : undefined),
    });
    const result = await setupValue.service.transferContributorHead({
      directory: '/repository', sourceRequest: contributorRequest, source: contributorSource(),
      credentialId: 'opaque-credential', destinationRef: 'refs/remotes/pr-alice/feature',
    });

    expect(result).toMatchObject({ state: 'failed', error: { code: 'TRANSPORT_FAILED' } });
    expect(result.error.message).toContain('dubious ownership');
  });

  it('rejects a changed contributor endpoint before transfer', async () => {
    const resolveChangeRequestSource = vi.fn(async () => contributorSource({ endpoint: 'https://example.com/attacker/repository.git' }));
    const setupValue = setup({ resolveChangeRequestSource });
    const result = await setupValue.service.transferContributorHead({
      directory: '/repository', sourceRequest: contributorRequest, source: contributorSource(),
      credentialId: 'opaque-credential', destinationRef: 'refs/remotes/pr-alice/feature',
    });

    expect(result).toMatchObject({ state: 'conflicted', error: { code: 'STALE_CONFIG' } });
    expect(setupValue.calls).toHaveLength(0);
  });

  it('distinguishes malformed provider data from unavailable contributor authorization', async () => {
    const malformed = setup({
      resolveChangeRequestSource: vi.fn(async () => {
        throw Object.assign(new Error('bad provider payload'), { code: 'MALFORMED_PROVIDER_RESPONSE' });
      }),
    });
    const malformedResult = await malformed.service.transferContributorHead({
      directory: '/repository', sourceRequest: contributorRequest, source: contributorSource(),
      credentialId: 'opaque-credential', destinationRef: 'refs/remotes/pr-alice/feature',
    });
    expect(malformedResult).toMatchObject({ state: 'failed', error: { code: 'UNKNOWN' } });
    expect(malformed.calls).toHaveLength(0);

    const unavailable = setup({
      resolveChangeRequestSource: vi.fn(async () => {
        throw Object.assign(new Error('not found'), { status: 404 });
      }),
    });
    const unavailableResult = await unavailable.service.transferContributorHead({
      directory: '/repository', sourceRequest: contributorRequest, source: contributorSource(),
      credentialId: 'opaque-credential', destinationRef: 'refs/remotes/pr-alice/feature',
    });
    expect(unavailableResult).toMatchObject({
      state: 'failed', error: { code: 'AUTHENTICATION_REQUIRED' },
    });
    expect(unavailable.calls).toHaveLength(0);
  });

  it('runs checkout actions only for an unchanged explicit trust decision', async () => {
    const setupValue = setup();
    const inspect = vi.fn(async () => ({
      digest: 'digest_one',
      actions: [{ kind: 'setup-command', command: 'bun install' }],
    }));
    const result = await setupValue.service.decideCheckoutTrust({
      directory: '/repository', repositoryId: 'repo_one', digest: 'digest_one', decision: 'run', inspect,
      headSha: SHA, nullRef: '0'.repeat(40),
    });

    expect(result.state).toBe('succeeded');
    expect(inspect).toHaveBeenCalledTimes(2);
    expect(setupValue.calls).toHaveLength(1);
    expect(setupValue.calls[0].args).toEqual(['-c', 'bun install']);
  });

  it('executes checkout actions with audit enabled and records one compact result', async () => {
    const auditStore = {
      plan: vi.fn(async (record) => ({ status: 'planned', record: { ...record, state: 'planned' } })),
      start: vi.fn(async () => ({})),
      finish: vi.fn(async () => ({})),
    };
    const operation = setup({ auditStore });
    const inspect = vi.fn(async () => ({
      digest: 'digest_one', actions: [{ kind: 'setup-command', command: 'bun install' }],
    }));
    const result = await operation.service.decideCheckoutTrust({
      directory: '/repository', repositoryId: 'repo_one', digest: 'digest_one', decision: 'run', inspect,
      headSha: SHA, nullRef: '0'.repeat(40),
    });

    expect(result.state).toBe('succeeded');
    expect(operation.calls).toHaveLength(1);
    expect(auditStore.plan).toHaveBeenCalledOnce();
    expect(auditStore.plan).toHaveBeenCalledWith(expect.objectContaining({
      repositoryId: 'repo_one',
      transportReference: { kind: 'system', marker: 'local-checkout-actions' },
      target: { kind: 'git-network', operation: 'checkout-actions', remotes: [] },
    }));
    expect(auditStore.start).toHaveBeenCalledOnce();
    expect(auditStore.finish).toHaveBeenCalledOnce();
    expect(auditStore.finish).toHaveBeenCalledWith(expect.stringMatching(/^git:/), {
      state: 'succeeded', errorCode: null, steps: ['validated'],
    });
  });

  it('executes a verified operation-owned hook snapshot and cleans it after a repository replacement', async () => {
    const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-hook-race-'));
    temporaryDirectories.push(parent);
    const mutableHook = path.join(parent, 'post-checkout');
    const approved = Buffer.from('#!/bin/sh\nexit 0\n');
    await fs.writeFile(mutableHook, approved, { mode: 0o700 });
    let snapshotPath = '';
    const setupValue = setup({
      env: { HOME: '/home/test' },
      spawnResponder: ({ file, options }) => ({
        code: 0,
        onSpawn: async () => {
          snapshotPath = file;
          expect(file).not.toBe(mutableHook);
          expect(await fs.readFile(file)).toEqual(approved);
          expect(options.env).toMatchObject({ GIT_DIR: '/repository/.git', GIT_WORK_TREE: '/repository' });
        },
      }),
    });
    const action = {
      kind: 'post-checkout-hook', path: mutableHook, content: approved,
      contentDigest: crypto.createHash('sha256').update(approved).digest('base64url'),
      gitDir: '/repository/.git', workTree: '/repository',
    };
    const inspect = vi.fn(async () => {
      if (inspect.mock.calls.length === 2) await fs.writeFile(mutableHook, '#!/bin/sh\nexit 99\n');
      return { digest: 'digest_one', actions: [action] };
    });

    const result = await setupValue.service.decideCheckoutTrust({
      directory: '/repository', repositoryId: 'repo_one', digest: 'digest_one', decision: 'run', inspect,
      headSha: SHA, nullRef: '0'.repeat(40),
    });

    expect(result.state).toBe('succeeded');
    expect(snapshotPath).not.toBe('');
    await expect(fs.stat(snapshotPath)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('cleans a hook snapshot after timeout cancellation', async () => {
    const approved = Buffer.from('#!/bin/sh\nexit 0\n');
    let snapshotPath = '';
    const setupValue = setup({
      timeoutMs: 100,
      spawnResponder: ({ file }) => {
        snapshotPath = file;
        return { manual: true };
      },
    });
    const inspect = vi.fn(async () => ({
      digest: 'digest_one',
      actions: [{
        kind: 'post-checkout-hook', path: '/repository/.git/hooks/post-checkout', content: approved,
        contentDigest: crypto.createHash('sha256').update(approved).digest('base64url'),
        gitDir: '/repository/.git', workTree: '/repository',
      }],
    }));

    const result = await setupValue.service.decideCheckoutTrust({
      directory: '/repository', repositoryId: 'repo_one', digest: 'digest_one', decision: 'run', inspect,
      headSha: SHA, nullRef: '0'.repeat(40),
    });

    expect(result.state).toBe('cancelled');
    expect(snapshotPath).not.toBe('');
    await expect(fs.stat(snapshotPath)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('rejects changed checkout actions before execution and skips without execution', async () => {
    const changed = setup();
    const inspectChanged = vi.fn()
      .mockResolvedValueOnce({ digest: 'digest_one', actions: [] })
      .mockResolvedValueOnce({ digest: 'digest_two', actions: [] });
    const changedResult = await changed.service.decideCheckoutTrust({
      directory: '/repository', repositoryId: 'repo_one', digest: 'digest_one', decision: 'run', inspect: inspectChanged,
      headSha: SHA, nullRef: '0'.repeat(40),
    });
    expect(changedResult).toMatchObject({ state: 'conflicted', error: { code: 'STALE_CONFIG' } });
    expect(changed.calls).toHaveLength(0);

    const skipped = setup();
    const skippedResult = await skipped.service.decideCheckoutTrust({
      directory: '/repository', repositoryId: 'repo_one', digest: 'digest_one', decision: 'skip',
      inspect: vi.fn(async () => ({ digest: 'digest_one', actions: [] })),
      headSha: SHA, nullRef: '0'.repeat(40),
    });
    expect(skippedResult).toEqual({ state: 'skipped', digest: 'digest_one' });
    expect(skipped.calls).toHaveLength(0);
  });

  it('does not invoke ambient helpers or AskPass after a managed broker mismatch', async () => {
    const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-network-ambient-auth-'));
    temporaryDirectories.push(parent);
    const helperMarker = path.join(parent, 'helper-marker');
    const askPassMarker = path.join(parent, 'askpass-marker');
    const helper = path.join(parent, 'ambient-helper.mjs');
    const askPass = path.join(parent, 'ambient-askpass.mjs');
    const fakeGit = path.join(parent, 'fake-git.mjs');
    const quote = (value) => `'${value.replace(/'/g, `'\\''`)}'`;
    await fs.writeFile(helper, `import fs from 'node:fs'; fs.appendFileSync(${JSON.stringify(helperMarker)}, 'used');\n`);
    await fs.writeFile(askPass, `import fs from 'node:fs'; fs.appendFileSync(${JSON.stringify(askPassMarker)}, 'used'); process.stdout.write('ambient');\n`);
    await fs.writeFile(fakeGit, `#!/usr/bin/env node\nimport { spawnSync } from 'node:child_process';\nconst input = 'protocol=https\\nhost=example.com\\npath=wrong/repository.git\\n\\n';\nconst split = process.argv.indexOf('push');\nconst result = spawnSync('git', [...process.argv.slice(2, split), 'credential', 'fill'], { env: process.env, input, stdio: ['pipe', 'pipe', 'pipe'] });\nprocess.stderr.write(result.stderr || '');\nprocess.exit(Number.isInteger(result.status) ? result.status : 1);\n`);
    await fs.chmod(fakeGit, 0o700);
    await fs.writeFile(path.join(parent, '.gitconfig'), [
      '[credential]',
      `\thelper = !${quote(process.execPath)} ${quote(helper)}`,
      '[credential "https://example.com"]',
      `\thelper = !${quote(process.execPath)} ${quote(helper)}`,
      '[core]',
      `\taskPass = ${askPass}`,
      '',
    ].join('\n'));
    const credentialBroker = (await import('./credential-broker.js')).createGitCredentialBroker();
    const authority = {
      endpoint: ENDPOINT,
      endpointFingerprint: fingerprintRemoteUrl(ENDPOINT),
      transportMode: 'managed',
      credentialId: 'opaque-credential',
      transportRevision: 'transport_one',
    };
    const service = createNetworkOperations({
      validateGitTransportContext: async () => authority,
      resolveRef: async () => SHA,
      resolveSymbolicRef: async () => 'refs/heads/published',
      credentialResolver: {
        resolve: async () => ({
          mode: 'managed',
          transport: 'https',
          username: 'oauth2',
          password: 'managed-secret',
          allowedEndpoint: { protocol: 'https', host: 'example.com', port: 443, path: 'owner/repository.git' },
        }),
      },
      credentialBroker,
      runtimeIdentity: { id: 'runtime_one', platform: 'web' },
      idFactory: () => 'git_ambient_test',
      gitBinary: fakeGit,
      inheritedEnv: { ...process.env, HOME: parent, GIT_ASKPASS: askPass, SSH_ASKPASS: askPass },
      timeoutMs: 10_000,
      enumerateManagedConfigKeys: async () => [],
    });
    const plan = await service.plan(request());
    await expect(service.execute(plan.operationId)).resolves.toMatchObject({ state: 'failed' });
    await credentialBroker.close();
    await expect(fs.stat(helperMarker)).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(fs.stat(askPassMarker)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('sends only broker authentication to managed HTTPS endpoints', async () => {
    const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-network-http-auth-'));
    temporaryDirectories.push(parent);
    const keyPath = path.join(parent, 'server.key');
    const certificatePath = path.join(parent, 'server.crt');
    await execFileAsync('openssl', [
      'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
      '-subj', '/CN=127.0.0.1', '-keyout', keyPath, '-out', certificatePath,
    ]);
    const requests = [];
    const redirectedRequests = [];
    const proxyRequests = [];
    const expectedAuthorization = `Basic ${Buffer.from('oauth2:managed-secret').toString('base64')}`;
    const redirectedServer = https.createServer({
      key: await fs.readFile(keyPath),
      cert: await fs.readFile(certificatePath),
    }, (incoming, response) => {
      redirectedRequests.push(incoming.headers);
      response.writeHead(403).end();
    });
    await new Promise((resolve, reject) => {
      redirectedServer.once('error', reject);
      redirectedServer.listen(0, '127.0.0.1', resolve);
    });
    const proxyServer = http.createServer((incoming, response) => {
      proxyRequests.push(incoming.headers);
      response.writeHead(502).end();
    });
    proxyServer.on('connect', (incoming, socket) => {
      proxyRequests.push(incoming.headers);
      socket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n');
    });
    await new Promise((resolve, reject) => {
      proxyServer.once('error', reject);
      proxyServer.listen(0, '127.0.0.1', resolve);
    });
    const server = https.createServer({
      key: await fs.readFile(keyPath),
      cert: await fs.readFile(certificatePath),
    }, (incoming, response) => {
      requests.push(incoming.headers);
      if (incoming.headers.authorization === expectedAuthorization) {
        response.writeHead(302, {
          location: `https://127.0.0.1:${redirectedServer.address().port}/redirected.git`,
        }).end();
      } else {
        response.writeHead(401, { 'www-authenticate': 'Basic realm="git"' }).end();
      }
    });
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const endpoint = `https://127.0.0.1:${server.address().port}/owner/repository.git`;
    const cookiePath = path.join(parent, 'cookies.txt');
    const configPath = path.join(parent, '.gitconfig');
    await fs.writeFile(cookiePath, '127.0.0.1\tFALSE\t/\tTRUE\t2147483647\tambient-cookie\tsecret\n');
    await fs.writeFile(configPath, [
      '[http]',
      '\textraHeader = Authorization: Bearer ambient-global',
      '\textraHeader = PRIVATE-TOKEN: ambient-global-private',
      `\tcookieFile = ${cookiePath}`,
      '\tsaveCookies = true',
      '\tsslVerify = false',
      `[http "${endpoint}"]`,
      `\tproxy = http://127.0.0.1:${proxyServer.address().port}`,
      '\textraHeader = Authorization: Bearer ambient-scoped',
      '\textraHeader = PRIVATE-TOKEN: ambient-scoped-private',
      `\tcookieFile = ${cookiePath}`,
      '\tsaveCookies = true',
      '',
    ].join('\n'));
    const gitBinary = (await execFileAsync('which', ['git'])).stdout.trim();
    const fixtureGit = path.join(parent, 'fixture-git.mjs');
    await fs.writeFile(fixtureGit, `#!/usr/bin/env node\nimport { spawnSync } from 'node:child_process';\nconst args = process.argv.slice(2);\nconst operation = args.findIndex((value) => value === 'fetch' || value === 'push' || value === 'clone');\nconst endpoint = args.find((value) => value.startsWith('https://'));\nargs.splice(operation, 0, '-c', 'http.sslVerify=false', '-c', \`http.\${endpoint}.sslVerify=false\`);\nconst result = spawnSync(${JSON.stringify(gitBinary)}, args, { env: process.env, stdio: 'inherit' });\nprocess.exit(Number.isInteger(result.status) ? result.status : 1);\n`);
    await fs.chmod(fixtureGit, 0o700);
    const repository = path.join(parent, 'repository');
    await execFileAsync(gitBinary, ['init', repository]);
    const credentialBroker = (await import('./credential-broker.js')).createGitCredentialBroker();
    const authority = {
      endpoint,
      endpointFingerprint: `fp_${fingerprintRemoteUrl(endpoint)}`,
      transportMode: 'managed',
      credentialId: 'opaque-credential',
      transportRevision: 'transport_one',
    };
    const service = createNetworkOperations({
      validateGitTransportContext: async () => authority,
      resolveRef: async () => SHA,
      resolveSymbolicRef: async () => 'refs/heads/published',
      credentialResolver: {
        resolve: async () => ({
          mode: 'managed', transport: 'https', username: 'oauth2', password: 'managed-secret',
          actor: { provider: 'gitlab', instance: `https://127.0.0.1:${server.address().port}`, accountId: 'account-one', login: null },
          allowedEndpoint: { protocol: 'https', host: '127.0.0.1', port: server.address().port, path: 'owner/repository.git' },
        }),
      },
      credentialBroker,
      runtimeIdentity: { id: 'runtime_one', platform: 'web' },
      idFactory: () => 'git_http_auth_test',
      gitBinary: fixtureGit,
      inheritedEnv: {
        ...process.env,
        HOME: parent,
        GIT_CONFIG_GLOBAL: configPath,
        HTTPS_PROXY: `http://127.0.0.1:${proxyServer.address().port}`,
        https_proxy: `http://127.0.0.1:${proxyServer.address().port}`,
        GIT_TRACE_CURL: path.join(parent, 'git-curl.trace'),
      },
      timeoutMs: 10_000,
      enumerateManagedConfigKeys: async () => [],
    });
    try {
      const plan = await service.plan(request('fetch', {
        directory: repository,
        remote: { name: 'publish', endpoint: { displayUrl: endpoint, fingerprint: authority.endpointFingerprint } },
      }));
      const result = await service.execute(plan.operationId);
      expect(result).toMatchObject({ state: 'failed' });
      expect(requests.map((headers) => headers.authorization), JSON.stringify(result)).toContain(expectedAuthorization);
      for (const headers of requests) {
        expect(String(headers.authorization ?? '')).not.toContain('ambient');
        expect(headers['private-token']).toBeUndefined();
        expect(headers.cookie).toBeUndefined();
      }
      expect(redirectedRequests).toEqual([]);
      expect(proxyRequests).toEqual([]);
      await expect(fs.stat(path.join(parent, 'git-curl.trace'))).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      await credentialBroker.close();
      await new Promise((resolve) => server.close(resolve));
      await new Promise((resolve) => redirectedServer.close(resolve));
      await new Promise((resolve) => proxyServer.close(resolve));
    }
  });

  it('resets longer local include URL sections before managed HTTPS transfer', async () => {
    const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-network-http-config-'));
    temporaryDirectories.push(parent);
    const repository = path.join(parent, 'repository');
    const includedConfig = path.join(parent, 'included.gitconfig');
    const fakeGit = path.join(parent, 'fake-git.mjs');
    const gitBinary = (await execFileAsync('which', ['git'])).stdout.trim();
    await execFileAsync(gitBinary, ['init', repository]);
    await fs.writeFile(includedConfig, [
      `[http "${ENDPOINT}/info"]`,
      '\textraHeader = Authorization: Bearer ambient',
      '\tproxy = http://proxy.invalid',
      '\tsslVerify = false',
      '\tsslCAInfo = /private/ambient-ca.pem',
      '',
    ].join('\n'));
    await execFileAsync(gitBinary, ['config', '--local', 'include.path', includedConfig], { cwd: repository });
    await fs.writeFile(fakeGit, `#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
const args = process.argv.slice(2);
if (args.includes('rev-list')) process.exit(0);
const operation = args.findIndex((value) => value === 'push');
if (operation < 0) {
  const result = spawnSync(${JSON.stringify(gitBinary)}, args, { env: process.env, stdio: 'inherit' });
  process.exit(Number.isInteger(result.status) ? result.status : 1);
}
const prefix = args.slice(0, operation);
const url = '${ENDPOINT}/info/refs';
const read = (key) => spawnSync(${JSON.stringify(gitBinary)}, [...prefix, 'config', '--get-urlmatch', key, url], { env: process.env, encoding: 'utf8' }).stdout.trim();
const safe = read('http.extraHeader') === ''
  && read('http.proxy') === ''
  && read('http.sslVerify') === 'true'
  && read('http.sslCAInfo') === '';
process.exit(safe ? 0 : 1);
`);
    await fs.chmod(fakeGit, 0o700);
    const credentialBroker = {
      start: vi.fn(async () => {}),
      issue: vi.fn(() => ({ gitConfigArgs: ['-c', 'credential.helper=!broker nonce'], revoke: vi.fn() })),
      revoke: vi.fn(),
    };
    const authority = {
      endpoint: ENDPOINT,
      endpointFingerprint: fingerprintRemoteUrl(ENDPOINT),
      transportMode: 'managed',
      credentialId: 'opaque-credential',
      transportRevision: 'transport_one',
    };
    const service = createNetworkOperations({
      validateGitTransportContext: vi.fn(async () => authority),
      resolveRef: async () => SHA,
      resolveSymbolicRef: async () => 'refs/heads/published',
      credentialResolver: { resolve: async () => ({
        mode: 'managed', transport: 'https', username: 'oauth2', password: 'managed-secret',
        allowedEndpoint: { protocol: 'https', host: 'example.com', port: 443, path: 'owner/repository.git' },
      }) },
      credentialBroker,
      runtimeIdentity: { id: 'runtime_one', platform: 'web' },
      idFactory: () => 'git_config_test',
      gitBinary: fakeGit,
      inheritedEnv: { ...process.env, HOME: parent },
      timeoutMs: 10_000,
    });
    const plan = await service.plan(request('push', { directory: repository }));

    await expect(service.execute(plan.operationId)).resolves.toMatchObject({ state: 'succeeded' });
    expect(credentialBroker.issue).toHaveBeenCalledOnce();
  });

  it('uses only the exact endpoint and refspec for managed push and clears ambient transport configuration', async () => {
    const env = {
      PATH: '/bin', GIT_ASKPASS: 'ambient', SSH_ASKPASS: 'ambient', SSH_ASKPASS_REQUIRE: 'force',
      GIT_CONFIG_COUNT: '2', GIT_CONFIG_KEY_0: 'credential.helper', GIT_CONFIG_VALUE_0: 'store',
      GIT_CONFIG_PARAMETERS: 'unsafe', GIT_SSH: 'wrapper', GIT_SSH_COMMAND: 'wrapper', GIT_PROXY_COMMAND: 'proxy',
      HTTP_PROXY: 'http://proxy.invalid', https_proxy: 'http://proxy.invalid', NO_PROXY: 'example.com',
      GIT_TRACE: '/tmp/git-trace', GIT_TRACE_CURL: '/tmp/git-curl-trace', GIT_REDIRECT_STDERR: '/tmp/git-stderr',
      CURL_CA_BUNDLE: '/tmp/ca.pem', SSL_CERT_FILE: '/tmp/cert.pem', GIT_SSL_NO_VERIFY: '1',
    };
    const setupValue = setup({ env });
    const plan = await setupValue.service.plan(request());
    const result = await setupValue.service.execute(plan.operationId);

    expect(result.state).toBe('succeeded');
    expect(setupValue.calls).toHaveLength(3);
    expect(setupValue.calls.at(-1).args.slice(-3)).toEqual(['update-ref', 'refs/remotes/publish/published', SHA]);
    const call = setupValue.calls.find((entry) => entry.args.includes('push'));
    expect(call.args).toEqual([
      '-c', 'protocol.ext.allow=never',
      '-c', 'core.askPass=', '-c', 'credential.helper=', '-c', 'http.followRedirects=false', '-c', 'core.hooksPath=/dev/null',
      '-c', 'http.proxy=', '-c', 'http.sslVerify=true',
      '-c', 'http.extraHeader=', '-c', 'http.cookieFile=',
      '-c', 'http.saveCookies=false', '-c', 'http.emptyAuth=false', '-c', 'http.delegation=none',
      '-c', 'http.sslAutoClientCert=false', '-c', 'credential.username=', '-c', 'credential.interactive=false',
      '-c', 'submodule.recurse=false', '-c', 'fetch.recurseSubmodules=false',
      '-c', `http.${ENDPOINT}.proxy=`, '-c', `http.${ENDPOINT}.sslVerify=true`,
      '-c', `http.${ENDPOINT}.followRedirects=false`,
      '-c', `http.${ENDPOINT}.extraHeader=`, '-c', `http.${ENDPOINT}.cookieFile=`,
      '-c', `http.${ENDPOINT}.saveCookies=false`,
      '-c', `http.${ENDPOINT}.emptyAuth=false`, '-c', `http.${ENDPOINT}.delegation=none`, '-c', `http.${ENDPOINT}.sslAutoClientCert=false`,
      '-c', 'credential.helper=!broker nonce',
      'push', '--', ENDPOINT, `${SHA}:refs/heads/published`,
    ]);
    expect(call.args).not.toContain('publish');
    expect(call.options).toMatchObject({ shell: false, windowsHide: true, detached: true });
    expect(call.options.env).toEqual({
      GIT_ALLOW_PROTOCOL: 'https',
      PATH: '/bin', GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
      HOME: '/dev/null', USERPROFILE: '/dev/null', XDG_CONFIG_HOME: '/dev/null',
    });
    expect(JSON.stringify(result)).not.toContain('top-secret');
    expect(result.transport.actor).toEqual({
      kind: 'provider', provider: 'gitlab', instance: 'https://example.com', accountId: 'https://example.com#42',
    });
    expect(setupValue.credentialBroker.revoke).toHaveBeenCalledWith(plan.operationId);
  });

  it('pushes for review with the composed refspec, writes no tracking ref, and stops when the gate closed', async () => {
    const changeHost = { ...giteaDescriptor, id: 'review', capabilities: { ...giteaDescriptor.capabilities, createVia: 'push' } };
    let primaryOf = ['review'];
    const reviewSetup = () => setup({
      sourceControlProviders: createProviderDescriptors([giteaDescriptor, changeHost]),
      authorityFor: (_input, authority) => ({ ...authority, primaryOf }),
      spawnResponder: ({ args }) => (args.includes('check-ref-format') ? { code: 0, stdout: 'main\n' } : undefined),
    });
    const reviewRequest = request('push', { review: { target: 'main', topic: 'sync', wip: true } });
    delete reviewRequest.destinationRef;

    const setupValue = reviewSetup();
    const plan = await setupValue.service.plan(reviewRequest);
    expect(plan.target.destinationRef).toBe('refs/for/main');
    await expect(setupValue.service.execute(plan.operationId)).resolves.toMatchObject({ state: 'succeeded' });
    const pushes = setupValue.calls.filter((call) => call.args.includes('push'));
    expect(pushes.map((call) => call.args.slice(-3))).toEqual([['--', ENDPOINT, `${SHA}:refs/for/main%topic=sync,wip`]]);
    expect(setupValue.calls.some((call) => call.args.includes('update-ref'))).toBe(false);

    // The association went away between plan and execute: nothing is sent.
    const closed = reviewSetup();
    const closedPlan = await closed.service.plan(reviewRequest);
    primaryOf = [];
    await expect(closed.service.execute(closedPlan.operationId)).resolves.toMatchObject({ state: 'conflicted', error: { code: 'REMOTE_CHANGED' } });
    expect(closed.calls.some((call) => call.args.includes('push'))).toBe(false);
  });

  it('leads a refused push\'s error with the remote\'s rejection, without its progress output', async () => {
    const stderr = [
      'remote: Processing changes: refs: 1',
      'remote: Processing changes: refs: 1, done',
      'remote: ERROR: commit 1a2b3c4: missing Change-Id in message footer',
      'remote:',
      'remote: Hint: to automatically insert a Change-Id, install the hook:',
      'To https://example.com/owner/repository.git',
      ' ! [remote rejected] abc -> refs/for/main (commit 1a2b3c4: missing Change-Id in message footer)',
      'error: failed to push some refs to \'https://example.com/owner/repository.git\'',
    ].join('\n');
    const setupValue = setup({ spawnResponder: ({ args }) => (args.includes('push') ? { code: 1, stderr } : undefined) });
    const plan = await setupValue.service.plan(request());
    const result = await setupValue.service.execute(plan.operationId);
    expect(result.state).toBe('failed');
    expect(result.error.message.split('\n')).toEqual([
      '! [remote rejected] abc -> refs/for/main (commit 1a2b3c4: missing Change-Id in message footer)',
      'remote: ERROR: commit 1a2b3c4: missing Change-Id in message footer',
    ]);
  });

  it('configures the exact local upstream only after a successful push', async () => {
    const setupValue = setup();
    const plan = await setupValue.service.plan(request('push', { configureUpstream: true }));

    const result = await setupValue.service.execute(plan.operationId);

    expect(result.state).toBe('succeeded');
    expect(result.completedSteps).toEqual(['validated', 'authenticated', 'transferred', 'updated-local-repository']);
    expect(setupValue.calls.filter((call) => !call.args.includes('rev-list')).map((call) => call.args.slice(-3))).toEqual([
      ['--', ENDPOINT, `${SHA}:refs/heads/published`],
      ['update-ref', 'refs/remotes/publish/published', SHA],
      ['config', 'branch.feature.remote', 'publish'],
      ['config', 'branch.feature.merge', 'refs/heads/published'],
    ]);
  });

  it('reports partial when upstream configuration fails after a successful push', async () => {
    const setupValue = setup({ spawnResults: [{ code: 0 }, { code: 0 }, { code: 1 }] });
    const plan = await setupValue.service.plan(request('push', { configureUpstream: true }));

    const result = await setupValue.service.execute(plan.operationId);

    expect(result.state).toBe('partial');
    expect(result.completedSteps).toContain('transferred');
    expect(result.error).toEqual({
      code: 'TRANSPORT_FAILED',
      message: 'Push succeeded, but local upstream configuration failed',
    });
    expect(setupValue.calls).toHaveLength(4);
  });

  it('deletes one exact remote branch through the push transport', async () => {
    const setupValue = setup();
    const input = request();
    delete input.sourceRef;
    input.operation = 'delete-remote-branch';
    const plan = await setupValue.service.plan(input);

    const result = await setupValue.service.execute(plan.operationId);

    expect(result.state).toBe('succeeded');
    expect(setupValue.calls).toHaveLength(3);
    expect(setupValue.calls[0].args.slice(-5)).toEqual(['ls-remote', '--symref', '--', ENDPOINT, 'HEAD']);
    expect(setupValue.calls[1].args.slice(-4)).toEqual([
      'push', '--', ENDPOINT, ':refs/heads/published',
    ]);
    expect(setupValue.calls[2].args.slice(-3)).toEqual(['update-ref', '-d', 'refs/remotes/publish/published']);
  });

  it('asks for the remote default branch on a credential lease of its own', async () => {
    const setupValue = setup();
    const revoked = [];
    let issued = 0;
    setupValue.credentialBroker.issue.mockImplementation(() => {
      const lease = ++issued;
      return { gitConfigArgs: ['-c', `credential.helper=!broker nonce-${lease}`], revoke: vi.fn(() => { revoked.push(lease); }) };
    });
    const input = request();
    delete input.sourceRef;
    input.operation = 'delete-remote-branch';
    const plan = await setupValue.service.plan(input);

    const result = await setupValue.service.execute(plan.operationId);

    expect(result.state).toBe('succeeded');
    const probe = setupValue.calls.find((call) => call.args.includes('ls-remote'));
    const push = setupValue.calls.find((call) => call.args.includes('push'));
    expect(probe.args).toContain('credential.helper=!broker nonce-1');
    expect(push.args).toContain('credential.helper=!broker nonce-2');
    expect(revoked).toEqual([1, 2]);
  });

  it('refuses to delete the branch the remote names as its default', async () => {
    const setupValue = setup({
      spawnResponder: (call) => (call.args.includes('ls-remote')
        ? { code: 0, stdout: `ref: refs/heads/published\tHEAD\n${SHA}\tHEAD\n` }
        : undefined),
    });
    const input = request();
    delete input.sourceRef;
    input.operation = 'delete-remote-branch';
    const plan = await setupValue.service.plan(input);

    const result = await setupValue.service.execute(plan.operationId);

    expect(result.state).toBe('failed');
    expect(result.error).toEqual({ code: 'INVALID_REQUEST', message: "The remote's default branch can't be deleted" });
    expect(setupValue.calls.some((call) => call.args.includes('push'))).toBe(false);
  });

  it('resets each discovered CA and client certificate setting by its exact key', async () => {
    const configuredKeys = [
      'http.sslCAInfo', 'http.sslCAPath', 'http.sslCert', 'http.sslCertType', 'http.sslCertPasswordProtected',
      `http.${ENDPOINT}/info.sslKey`, `http.${ENDPOINT}/info.sslKeyType`,
    ];
    const setupValue = setup({ enumerateManagedConfigKeys: vi.fn(async () => configuredKeys) });
    const plan = await setupValue.service.plan(request());
    await setupValue.service.execute(plan.operationId);
    const args = setupValue.calls.find((call) => call.args.includes('push')).args;
    for (const key of configuredKeys) {
      const expected = key.toLowerCase().endsWith('sslcertpasswordprotected') ? 'false' : '';
      expect(args).toContain(`${key}=${expected}`);
    }
  });

  it('adds only the requested force lease and preserves system transport configuration as unverified', async () => {
    const managed = setup();
    const plan = await managed.service.plan(request('push', { forceWithLease: { expectedRemoteSha: 'b'.repeat(40) } }));
    await managed.service.execute(plan.operationId);
    expect(managed.calls.find((call) => call.args.includes('push')).args).toContain(`--force-with-lease=refs/heads/published:${'b'.repeat(40)}`);

    const inherited = {
      GIT_ASKPASS: 'user-helper',
      GIT_SSH_COMMAND: 'user-wrapper',
      SSH_AUTH_SOCK: '/agent',
      HTTPS_PROXY: 'http://user-proxy.example',
      GIT_TRACE_CURL: '/tmp/user-git-trace',
      CURL_CA_BUNDLE: '/tmp/user-ca.pem',
      GIT_SSL_CERT: '/tmp/user-client-cert.pem',
    };
    const system = setup({ mode: 'system', env: inherited });
    const systemPlan = await system.service.plan(request('fetch', { transportMode: 'system' }));
    await system.service.execute(systemPlan.operationId);
    expect(systemPlan.transport).toEqual({ mode: 'system', verification: { status: 'unverified', reason: 'system-credentials' } });
    expect(system.calls[0].options.env).toEqual(inherited);
    expect(system.calls[0].args).toEqual(['fetch', '--no-tags', '--no-recurse-submodules', '--', ENDPOINT, 'refs/heads/feature:refs/heads/published']);
    expect(system.credentialBroker.start).not.toHaveBeenCalled();
  });

  it('pins managed SSH to one verified key without config or agent fallback', async () => {
    const setupValue = setup({ transport: 'ssh', env: { SSH_AUTH_SOCK: '/agent', HOME: '/home/user' } });
    const input = request('fetch', {
      remote: {
        name: 'publish',
        endpoint: { displayUrl: 'git@example.com:owner/repository.git', fingerprint: setupValue.authority.endpointFingerprint },
      },
    });
    const plan = await setupValue.service.plan(input);
    await setupValue.service.execute(plan.operationId);
    expect(setupValue.calls[0].options.env).toMatchObject({
      GIT_ALLOW_PROTOCOL: 'ssh',
      GIT_TERMINAL_PROMPT: '0',
      OPENCHAMBER_GIT_SSH_KEY: '/keys/selected key',
      GIT_SSH_VARIANT: 'ssh',
    });
    expect(setupValue.calls[0].options.env.GIT_SSH_COMMAND).not.toContain('/keys/selected key');
    expect(setupValue.calls[0].options.env).not.toHaveProperty('SSH_AUTH_SOCK');
    expect(setupValue.credentialBroker.start).not.toHaveBeenCalled();
  });

  it('keeps SSH key path shell metacharacters out of the command string', async () => {
    const keyPath = "/keys/space $() `tick` ' quote";
    const setupValue = setup({ transport: 'ssh', keyPath });
    const plan = await setupValue.service.plan(request('fetch', {
      remote: {
        name: 'publish',
        endpoint: { displayUrl: 'git@example.com:owner/repository.git', fingerprint: setupValue.authority.endpointFingerprint },
      },
    }));
    await setupValue.service.execute(plan.operationId);

    expect(setupValue.calls[0].options.env.OPENCHAMBER_GIT_SSH_KEY).toBe(keyPath);
    expect(setupValue.calls[0].options.env.GIT_SSH_COMMAND).not.toContain(keyPath);
    expect(setupValue.calls[0].options.shell).toBe(false);
  });

  it('forwards only the resolved SSH passphrase and redacts it from failed transfers', async () => {
    const passphrase = 'ssh-passphrase-canary';
    const setupValue = setup({ transport: 'ssh', env: { OPENCHAMBER_GIT_SSH_PASSPHRASE: 'ambient-secret',
      OPENCHAMBER_GIT_SSH_EXECUTABLE: '/ambient/ssh',
      SSH_ASKPASS: '/ambient/helper' }, spawnResults: [{ code: 1, stderr: `Permission denied ${passphrase}` }] });
    const cleanup = vi.fn(async () => true);
    const askpassEnv = { SSH_ASKPASS: '/owned/helper', SSH_ASKPASS_REQUIRE: 'force', DISPLAY: ':0',
      OPENCHAMBER_GIT_SSH_PASSPHRASE: passphrase };
    setupValue.credentialResolver.resolve.mockResolvedValue({ mode: 'managed', transport: 'ssh', key: {
      privateKeyPath: '/owned/key', sourcePath: '/original/key', fingerprint: `SHA256:${'a'.repeat(43)}`,
      askpassEnv, cleanup,
    } });
    const plan = await setupValue.service.plan(request('fetch', { remote: { name: 'publish',
      endpoint: { displayUrl: 'git@example.com:owner/repository.git', fingerprint: setupValue.authority.endpointFingerprint } } }));
    const result = await setupValue.service.execute(plan.operationId);
    expect(setupValue.calls[0].options.env).toMatchObject(askpassEnv);
    expect(setupValue.calls[0].options.env).not.toHaveProperty('OPENCHAMBER_GIT_SSH_EXECUTABLE');
    expect(JSON.stringify(setupValue.calls[0].args)).not.toContain(passphrase);
    expect(result.state).toBe('failed');
    expect(JSON.stringify(result)).not.toContain(passphrase);
    expect(cleanup).toHaveBeenCalled();
  });

  it('rejects config, remote, or source changes before spawning', async () => {
    const setupValue = setup();
    const plan = await setupValue.service.plan(request());
    setupValue.validateGitTransportContext.mockResolvedValueOnce({ ...setupValue.authority, endpoint: 'https://example.com/changed.git' });
    await expect(setupValue.service.execute(plan.operationId)).resolves.toMatchObject({ state: 'conflicted', error: { code: 'REMOTE_CHANGED' } });
    expect(setupValue.calls).toHaveLength(0);

    const source = setup();
    const sourcePlan = await source.service.plan(request());
    source.resolveRef.mockResolvedValueOnce('b'.repeat(40));
    await expect(source.service.execute(sourcePlan.operationId)).resolves.toMatchObject({ state: 'conflicted', error: { code: 'STALE_CONFIG' } });
    expect(source.calls).toHaveLength(0);
  });

  it('runs checkout hydration as a pinned operation and marks retained setup ready only after success', async () => {
    const onCheckoutHydrated = vi.fn(async () => {});
    const auditStore = {
      plan: vi.fn(async (record) => ({ status: 'planned', record })),
      start: vi.fn(async () => {}), finish: vi.fn(async () => {}),
    };
    const setupValue = setup({
      onCheckoutHydrated,
      auditStore,
      spawnResponder: ({ args }) => {
        const command = args.join(' ');
        if (command.includes('rev-parse --verify HEAD')) return { code: 0, stdout: SHA };
        if (command.includes('config --blob HEAD:.gitmodules')) return { code: 1 };
        if (command.includes('ls-tree -rz') || command.includes('ls-files -z')) return { code: 0 };
        return { code: 1 };
      },
    });
    const plan = await setupValue.service.plan({
      operation: 'checkout-hydration', directory: '/repository', repositoryId: 'repo_one',
      bindingRevision: 2, configRevision: 'config_one', remote: request('fetch').remote,
    });

    expect(plan.target).toMatchObject({ operation: 'checkout-hydration', requirements: [] });
    const result = await setupValue.service.execute(plan.operationId);
    expect(result).toMatchObject({ state: 'succeeded', hydration: { status: 'not-needed' } });
    expect(onCheckoutHydrated).toHaveBeenCalledExactlyOnceWith('/repository');
    expect(setupValue.calls.some((call) => call.args.includes('clone') || call.args.includes('fetch'))).toBe(false);
    expect(auditStore.plan).toHaveBeenCalledWith(expect.objectContaining({
      providerAccountId: null,
      transportReference: null,
      target: { kind: 'git-network', operation: 'checkout-hydration', remotes: [], auxiliaries: [] },
    }));
    expect(auditStore.finish).toHaveBeenCalledWith('git:git_operation_one', {
      state: 'succeeded', errorCode: null, steps: ['validated', 'checked-out'],
    });
  });

  it('audits manual hydration with only its server-validated child grant and revalidates it', async () => {
    const childEndpoint = 'https://modules.example.net/team/child.git';
    const childCredential = createHttpsCredentialReference({
      provider: 'github', instance: 'github.com', credentialId: 'child-account',
      credentialRevision: 3, providerUserId: 'github.com#child-user',
    });
    let childTransportRevision = 'child-transport';
    const validateGitAuxiliaryContext = vi.fn(async ({ kind, rawEndpoint }) => ({
      endpoint: rawEndpoint,
      endpointFingerprint: fingerprintRemoteUrl(rawEndpoint),
      transportMode: 'managed',
      transportRevision: childTransportRevision,
      credentialId: childCredential,
      kind,
    }));
    const auditStore = {
      plan: vi.fn(async (record) => ({ status: 'planned', record })),
      start: vi.fn(async () => {}), finish: vi.fn(async () => {}),
    };
    const operation = setup({
      credentialId: 'parent-credential-must-not-be-audited',
      validateGitAuxiliaryContext,
      auditStore,
      spawnResponder: ({ args }) => {
        const command = args.join(' ');
        if (command.includes('rev-parse --verify HEAD')) return { code: 0, stdout: SHA };
        if (command.includes('config --blob HEAD:.gitmodules')) {
          return { code: 0, stdout: `submodule.child.path\nvendor/child\0submodule.child.url\n${childEndpoint}\0` };
        }
        if (command.includes('ls-tree -rz')) return { code: 0, stdout: `160000 commit ${SHA}\tvendor/child\0` };
        if (command.includes('ls-files -z')) return { code: 0 };
        return { code: 1 };
      },
    });

    const planned = await operation.service.plan({
      operation: 'checkout-hydration', directory: '/repository', repositoryId: 'repo_one',
      bindingRevision: 2, configRevision: 'config_one', remote: request('fetch').remote,
    });

    expect(planned.target.requirements).toEqual([{
      kind: 'submodule', path: 'vendor/child',
      endpoint: { displayUrl: childEndpoint, fingerprint: fingerprintRemoteUrl(childEndpoint) },
    }]);
    expect(auditStore.plan).toHaveBeenCalledWith(expect.objectContaining({
      providerAccountId: null,
      transportReference: { kind: 'auxiliary', entries: [{
        kind: 'submodule', endpointFingerprint: fingerprintRemoteUrl(childEndpoint),
        transport: { kind: 'managed', credentialId: childCredential },
      }] },
      target: { kind: 'git-network', operation: 'checkout-hydration', remotes: [], auxiliaries: [{
        kind: 'submodule', endpointFingerprint: fingerprintRemoteUrl(childEndpoint),
      }] },
    }));
    expect(JSON.stringify(auditStore.plan.mock.calls)).not.toMatch(/parent-credential|modules\.example|vendor\/child/);

    childTransportRevision = 'changed-child-transport';
    await expect(operation.service.execute(planned.operationId)).resolves.toMatchObject({
      state: 'failed', hydration: { status: 'failed' }, error: { code: 'TRANSPORT_FAILED' },
    });
    expect(operation.calls.some((call) => call.args.includes('clone'))).toBe(false);
    expect(operation.credentialResolver.resolve).not.toHaveBeenCalled();
  });

  it('plans manual hydration with an unsafe submodule URL as a failed operation that names the submodule', async () => {
    const validateGitAuxiliaryContext = vi.fn();
    const operation = setup({
      validateGitAuxiliaryContext,
      spawnResponder: ({ args }) => {
        const command = args.join(' ');
        if (command.includes('rev-parse --verify HEAD')) return { code: 0, stdout: SHA };
        if (command.includes('config --blob HEAD:.gitmodules')) {
          return { code: 0, stdout: 'submodule.child.path\nvendor/child\0submodule.child.url\nhttps://fixture-user:fixture-secret@example.invalid/child.git\0' };
        }
        if (command.includes('ls-tree -rz')) return { code: 0, stdout: `160000 commit ${SHA}\tvendor/child\0` };
        if (command.includes('ls-files -z')) return { code: 0 };
        return { code: 1 };
      },
    });

    const planned = await operation.service.plan({
      operation: 'checkout-hydration', directory: '/repository', repositoryId: 'repo_one',
      bindingRevision: 2, configRevision: 'config_one', remote: request('fetch').remote,
    });

    expect(planned.target.requirements).toEqual([]);
    const result = await operation.service.execute(planned.operationId);
    expect(result).toMatchObject({
      state: 'failed', error: { code: 'INVALID_REQUEST' },
      hydration: { status: 'invalid', submodules: [{ path: 'vendor/child', status: 'invalid' }], lfs: [] },
    });
    expect(JSON.stringify(result)).not.toMatch(/fixture-user|fixture-secret|example\.invalid/);
    expect(operation.calls.some((call) => call.args.includes('clone') || call.args.includes('fetch'))).toBe(false);
    expect(validateGitAuxiliaryContext).not.toHaveBeenCalled();
  });

  it('keeps initial worktree hydration separate from retained-checkout repair completion', async () => {
    const onCheckoutHydrated = vi.fn(async () => {});
    const snapshots = [];
    const operationStore = {
      recover: vi.fn(async () => []), read: vi.fn(async () => null),
      claim: vi.fn(async (snapshot) => { snapshots.push(snapshot); return snapshot; }),
      update: vi.fn(async (_operationId, input) => { snapshots.push(input.snapshot); return input.snapshot; }),
    };
    const auditStore = {
      plan: vi.fn(async (record) => ({ status: 'planned', record })),
      start: vi.fn(async () => {}), finish: vi.fn(async () => {}),
    };
    const setupValue = setup({
      onCheckoutHydrated,
      auditStore,
      operationStore,
      spawnResponder: ({ args }) => {
        const command = args.join(' ');
        if (command.includes('rev-parse --verify HEAD')) return { code: 0, stdout: SHA };
        if (command.includes('config --blob HEAD:.gitmodules')) return { code: 1 };
        if (command.includes('ls-tree -rz') || command.includes('ls-files -z')) return { code: 0 };
        return { code: 1 };
      },
    });

    await expect(setupValue.service.hydrateBoundCheckout({
      directory: '/repository', parentRemoteName: 'publish',
      repositoryAuthority: { repositoryId: 'repo_one', bindingRevision: 2, configRevision: 'config_one' },
    })).resolves.toMatchObject({ status: 'not-needed' });
    expect(onCheckoutHydrated).not.toHaveBeenCalled();
    expect(auditStore.plan).toHaveBeenCalledWith(expect.objectContaining({
      repositoryId: 'repo_one', providerAccountId: null, transportReference: null,
      target: { kind: 'git-network', operation: 'checkout-hydration', remotes: [], auxiliaries: [] },
    }));
    expect(snapshots.at(-1)).toMatchObject({
      state: 'succeeded', transport: null, completedSteps: ['validated', 'checked-out'], hydration: { status: 'not-needed' },
    });
    expect(snapshots.some((snapshot) => snapshot.completedSteps.includes('authenticated')
      || snapshot.completedSteps.includes('transferred'))).toBe(false);
  });

  it('preserves the offending nested submodule path in sanitized operation records', async () => {
    const { parent, directory, env, git } = await createLocalRepository();
    const badDirectory = path.join(directory, 'vendor/parent');
    const badGit = async (...args) => (await execFileAsync('git', args, { cwd: badDirectory, env })).stdout.trim();
    await execFileAsync('git', ['init', '-b', 'main', badDirectory], { env });
    await badGit('config', 'user.name', 'Fixture');
    await badGit('config', 'user.email', 'fixture@example.invalid');
    await badGit('config', 'commit.gpgsign', 'false');
    await fs.writeFile(path.join(badDirectory, '.gitmodules'), '[submodule "broken"]\npath = broken\nurl = https://fixture-user:fixture-secret@example.invalid/child.git\n');
    await badGit('add', '.gitmodules');
    await badGit('update-index', '--add', '--cacheinfo', `160000,${SHA},broken`);
    await badGit('commit', '-m', 'unsafe submodule URL');
    const childHead = await badGit('rev-parse', 'HEAD');
    await fs.writeFile(path.join(directory, '.gitmodules'), '[submodule "parent"]\npath = vendor/parent\nurl = ../parent.git\n');
    await git('add', '.gitmodules');
    await git('update-index', '--add', '--cacheinfo', `160000,${childHead},vendor/parent`);
    await git('commit', '-m', 'parent submodule');
    const filePath = path.join(parent, 'operations.json');
    const credentialResolver = { resolve: vi.fn() };
    const validateGitAuxiliaryContext = vi.fn();
    const service = createNetworkOperations({
      validateGitTransportContext: async () => { throw new Error('No parent transfer is needed'); },
      validateGitAuxiliaryContext, credentialResolver, inheritedEnv: env,
      runtimeIdentity: { id: 'server_fixture', platform: 'web' },
      operationStore: createGitNetworkOperationStore({ filePath }),
    });

    const hydration = await service.hydrateBoundCheckout({ directory, parentEndpoint: ENDPOINT, parentRemoteName: 'origin' });
    const expectedPath = 'vendor/parent/broken';
    expect(hydration).toMatchObject({
      status: 'invalid', submodules: [{ path: expectedPath, status: 'invalid', error: { code: 'INVALID_REQUEST' } }], lfs: [],
    });
    const operation = Object.values(JSON.parse(await fs.readFile(filePath, 'utf8')).records)[0].snapshot;
    expect(operation.hydration.submodules[0]).toMatchObject({ path: expectedPath, error: { message: 'Git operation input was invalid' } });
    expect(JSON.stringify(operation)).not.toMatch(/fixture-user|fixture-secret|example\.invalid/);
    expect(credentialResolver.resolve).not.toHaveBeenCalled();
    expect(validateGitAuxiliaryContext).not.toHaveBeenCalled();
  });

  it('identifies an unsafe submodule URL after Sync integrates without exposing its credentials', async () => {
    const { parent, directory, env, git } = await createLocalRepository();
    await git('checkout', '-b', 'incoming');
    await fs.writeFile(path.join(directory, '.gitmodules'), '[submodule "broken"]\npath = vendor/broken\nurl = https://fixture-user:fixture-secret@example.invalid/child.git\n');
    await git('add', '.gitmodules');
    await git('update-index', '--add', '--cacheinfo', `160000,${SHA},vendor/broken`);
    await git('commit', '-m', 'incoming unsafe submodule URL');
    const incoming = await git('rev-parse', 'HEAD');
    await git('checkout', 'published');
    const filePath = path.join(parent, 'operations.json');
    const service = createNetworkOperations({
      validateGitTransportContext: async () => ({ endpoint: ENDPOINT, endpointFingerprint: fingerprintRemoteUrl(ENDPOINT), transportMode: 'system', transportRevision: 'one' }),
      credentialResolver: { resolve: async () => { throw new Error('System transport needs no credential'); } },
      inheritedEnv: env, runtimeIdentity: { id: 'server_fixture', platform: 'web' },
      operationStore: createGitNetworkOperationStore({ filePath }),
      spawnImpl: (binary, args, options) => {
        const fetch = args.indexOf('fetch');
        if (fetch !== -1) return spawn(binary, [...args.slice(0, fetch), 'update-ref', args.at(-1).split(':')[1], incoming], options);
        if (args.includes('push')) throw new Error('Invalid hydration must skip publication');
        return spawn(binary, args, options);
      },
    });
    const remote = { name: 'origin', endpoint: { displayUrl: ENDPOINT, fingerprint: fingerprintRemoteUrl(ENDPOINT) } };
    const plan = await service.plan(syncRequest({
      directory,
      fetch: { remote, sourceRef: 'refs/heads/published', destinationRef: 'refs/remotes/origin/published', transportMode: 'system' },
      push: { remote, sourceRef: 'refs/heads/published', destinationRef: 'refs/heads/published', transportMode: 'system' },
    }));

    const result = await service.execute(plan.operationId);

    expect(result).toMatchObject({ state: 'partial', hydration: {
      status: 'invalid', submodules: [{ path: 'vendor/broken', status: 'invalid' }], lfs: [],
    }, stepResults: [{ step: 'fetch', status: 'succeeded' }, { step: 'pull', status: 'failed' }, { step: 'push', status: 'skipped' }] });
    expect(await git('rev-parse', 'HEAD')).toBe(incoming);
    const saved = Object.values(JSON.parse(await fs.readFile(filePath, 'utf8')).records)[0].snapshot;
    expect(saved.hydration.submodules[0]).toMatchObject({ path: 'vendor/broken', error: { message: 'Git operation input was invalid' } });
    expect(JSON.stringify(saved)).not.toMatch(/fixture-user|fixture-secret|example\.invalid/);
  });

  it('hydrates submodules from the explicit parent authority and preserves an authorized sibling', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-submodule-siblings-'));
    temporaryDirectories.push(root);
    const alphaEndpoint = 'https://example.com/owner/alpha.git';
    const betaEndpoint = 'https://objects.example.net/team/beta.git';
    const manifest = [
      'submodule.alpha.path\nvendor/alpha\0',
      'submodule.alpha.url\n../alpha.git\0',
      'submodule.beta.path\nvendor/beta\0',
      `submodule.beta.url\n${betaEndpoint}\0`,
    ].join('');
    const validateGitAuxiliaryContext = vi.fn(async ({ rawEndpoint }) => {
      if (rawEndpoint === betaEndpoint) {
        throw Object.assign(new Error('private grant detail'), { code: 'GIT_AUXILIARY_AUTHORIZATION_REQUIRED' });
      }
      return {
        endpoint: rawEndpoint,
        endpointFingerprint: fingerprintRemoteUrl(rawEndpoint),
        transportMode: 'managed',
        credentialId: 'alpha-endpoint-credential',
        transportRevision: 'transport_one',
      };
    });
    const auditStore = {
      plan: vi.fn(async (record) => ({ status: 'planned', record })),
      start: vi.fn(async () => {}), finish: vi.fn(async () => {}),
    };
    const setupValue = setup({
      validateGitAuxiliaryContext,
      auditStore,
      spawnResponder: ({ args, options }) => {
        const command = args.join(' ');
        if (command.includes('config --blob HEAD:.gitmodules')) {
          return options.cwd === root ? { code: 0, stdout: manifest } : { code: 1 };
        }
        if (command.includes('ls-tree -rz')) return options.cwd === root ? {
          code: 0,
          stdout: `160000 commit ${'b'.repeat(40)}\tvendor/alpha\0` + `160000 commit ${'c'.repeat(40)}\tvendor/beta\0`,
        } : { code: 0 };
        if (command.includes('rev-parse --verify HEAD') && options.cwd.endsWith('vendor/alpha')) {
          return { code: 0, stdout: 'b'.repeat(40) };
        }
        if (command.includes('ls-files -z')) return { code: 0 };
        if (command.includes('HEAD:.lfsconfig') || command.includes('config --includes')) return { code: 1 };
        if (command.includes('lfs version')) return { code: 1 };
        return { code: 0 };
      },
    });

    const result = await setupValue.service.hydrateBoundCheckout({
      directory: root, parentRemoteName: 'publish',
      repositoryAuthority: { repositoryId: 'repo_one', bindingRevision: 2, configRevision: 'config_one' },
    });

    expect(result).toMatchObject({
      status: 'authorization-required',
      submodules: [
        { path: 'vendor/alpha', status: 'succeeded', endpoint: { displayUrl: alphaEndpoint } },
        { path: 'vendor/beta', status: 'authorization-required', endpoint: { displayUrl: betaEndpoint } },
      ],
    });
    expect(setupValue.calls.filter((call) => call.args.includes('clone')).map((call) => call.args))
      .toEqual([expect.arrayContaining([alphaEndpoint])]);
    expect(setupValue.credentialResolver.resolve).toHaveBeenCalledWith(expect.objectContaining({
      credentialId: 'alpha-endpoint-credential',
    }));
    expect(auditStore.plan).toHaveBeenCalledWith(expect.objectContaining({
      repositoryId: 'repo_one', providerAccountId: null,
      transportReference: { kind: 'auxiliary', entries: [{
        kind: 'submodule', endpointFingerprint: fingerprintRemoteUrl(alphaEndpoint),
        transport: { kind: 'managed', credentialId: 'alpha-endpoint-credential' },
      }] },
      target: { kind: 'git-network', operation: 'checkout-hydration', remotes: [], auxiliaries: [
        { kind: 'submodule', endpointFingerprint: fingerprintRemoteUrl(alphaEndpoint) },
        { kind: 'submodule', endpointFingerprint: fingerprintRemoteUrl(betaEndpoint) },
      ] },
    }));
    expect(auditStore.finish).toHaveBeenCalledWith(expect.stringMatching(/^git:/), {
      state: 'failed', errorCode: 'AUTHENTICATION_REQUIRED', steps: ['validated', 'authenticated', 'transferred'],
    });
    expect(JSON.stringify(auditStore.plan.mock.calls)).not.toMatch(/example\.com\/owner|objects\.example|vendor\/|opaque-credential|top-secret/);
    await expect(fs.lstat(path.join(root, 'vendor', 'alpha'))).resolves.toMatchObject({});
    expect(JSON.stringify(result)).not.toContain('private grant detail');
  });

  const submoduleDeadlineFixture = async ({ names, timeoutMs, cloneResult, fsImpl, onClone, revoke = () => {} }) => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-submodule-deadline-'));
    temporaryDirectories.push(root);
    const gitlinks = { alpha: 'b'.repeat(40), beta: 'c'.repeat(40), gamma: 'd'.repeat(40) };
    const manifest = names.map((name) => `submodule.${name}.path\nvendor/${name}\0submodule.${name}.url\n../${name}.git\0`).join('');
    const setupValue = setup({
      timeoutMs,
      fsImpl,
      validateGitAuxiliaryContext: vi.fn(async ({ rawEndpoint }) => ({
        endpoint: rawEndpoint, endpointFingerprint: fingerprintRemoteUrl(rawEndpoint),
        transportMode: 'managed', credentialId: 'child-credential', transportRevision: 'transport_one',
      })),
      spawnResponder: ({ args, options }) => {
        const command = args.join(' ');
        if (command.includes('config --blob HEAD:.gitmodules')) {
          return options.cwd === root ? { code: 0, stdout: manifest } : { code: 1 };
        }
        if (command.includes('ls-tree -rz')) return options.cwd === root ? {
          code: 0,
          stdout: names.map((name) => `160000 commit ${gitlinks[name]}\tvendor/${name}\0`).join(''),
        } : { code: 0 };
        if (args.includes('clone')) {
          onClone?.(setupValue);
          return cloneResult;
        }
        if (command.includes('rev-parse --verify HEAD')) {
          const name = names.find((candidate) => options.cwd === path.join(root, 'vendor', candidate));
          return { code: 0, stdout: name ? gitlinks[name] : SHA };
        }
        if (command.includes('ls-files -z')) return { code: 0 };
        if (command.includes('HEAD:.lfsconfig') || command.includes('config --includes')) return { code: 1 };
        if (command.includes('lfs version')) return { code: 1 };
        return { code: 0 };
      },
    });
    setupValue.credentialBroker.issue.mockImplementation(() => ({ gitConfigArgs: [], revoke }));
    const result = await setupValue.service.hydrateBoundCheckout({
      directory: root, parentRemoteName: 'publish',
      repositoryAuthority: { repositoryId: 'repo_one', bindingRevision: 2, configRevision: 'config_one' },
    });
    const clones = setupValue.calls.filter((call) => call.args.includes('clone')).map((call) => path.relative(root, call.args.at(-1)));
    return { result, clones };
  };

  it('gives each submodule clone its own deadline instead of one deadline for the whole tree', async () => {
    // Each clone takes 400 of the 1000 ms window, so three of them outlast a
    // single shared deadline while no clone comes close to its own.
    vi.useFakeTimers({ toFake: ['Date'] });
    const { result } = await submoduleDeadlineFixture({
      names: ['alpha', 'beta', 'gamma'],
      timeoutMs: 1_000,
      cloneResult: { code: 0, onSpawn: () => vi.setSystemTime(Date.now() + 400) },
    });

    expect(result).toMatchObject({
      status: 'succeeded',
      submodules: [
        { path: 'vendor/alpha', status: 'succeeded' },
        { path: 'vendor/beta', status: 'succeeded' },
        { path: 'vendor/gamma', status: 'succeeded' },
      ],
    });
  });

  it('still times out a single submodule clone that never finishes', async () => {
    const { result } = await submoduleDeadlineFixture({
      names: ['alpha'],
      timeoutMs: 500,
      cloneResult: { manual: true },
    });

    expect(result).toMatchObject({
      status: 'cancelled',
      submodules: [{ path: 'vendor/alpha', status: 'cancelled', error: { code: 'TIMEOUT' } }],
    });
  });

  it.each(['TIMEOUT', 'CANCELLED'])('stops at a submodule %s even when its cleanup fails too', async (code) => {
    const cleanupFailure = () => { throw new Error('private cleanup failure'); };
    const revoke = vi.fn(cleanupFailure);
    const quarantine = vi.fn(cleanupFailure);
    const { result, clones } = await submoduleDeadlineFixture({
      names: ['alpha', 'beta'],
      timeoutMs: code === 'TIMEOUT' ? 500 : undefined,
      cloneResult: { manual: true },
      fsImpl: {
        ...fs,
        mkdtemp: async (prefix) => String(prefix).includes('.openchamber-quarantine-') ? quarantine() : fs.mkdtemp(prefix),
      },
      revoke,
      onClone: ({ service, credentialBroker }) => {
        if (code === 'CANCELLED') queueMicrotask(() => void service.cancel(credentialBroker.issue.mock.calls[0][0].operationId));
      },
    });

    expect(result).toMatchObject({
      status: 'cancelled',
      submodules: [{ path: 'vendor/alpha', status: 'cancelled', error: { code } }],
    });
    expect(result.submodules).toHaveLength(1);
    expect(clones).toEqual([path.join('vendor', 'alpha')]);
    expect(revoke).toHaveBeenCalled();
    expect(quarantine).toHaveBeenCalled();
  });

  it.each([
    ['', false],
    [' even when its credential cleanup fails too', true],
  ])('stops hydration after an LFS timeout instead of cloning the next submodule%s', async (_name, cleanupFails) => {
    let lfsFetched = false;
    const failedRevoke = vi.fn(() => { throw new Error('private cleanup failure'); });
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-lfs-timeout-sibling-'));
    temporaryDirectories.push(root);
    const alpha = path.join(root, 'vendor', 'alpha');
    const pointer = `version https://git-lfs.github.com/spec/v1\noid sha256:${'d'.repeat(64)}\nsize 12\n`;
    const manifest = 'submodule.alpha.path\nvendor/alpha\0submodule.alpha.url\n../alpha.git\0'
      + 'submodule.beta.path\nvendor/beta\0submodule.beta.url\n../beta.git\0';
    vi.useFakeTimers({ toFake: ['Date'] });
    const setupValue = setup({
      timeoutMs: 1_000,
      validateGitAuxiliaryContext: vi.fn(async ({ rawEndpoint }) => ({
        endpoint: rawEndpoint, endpointFingerprint: fingerprintRemoteUrl(rawEndpoint),
        transportMode: 'managed', credentialId: 'child-credential', transportRevision: 'transport_one',
      })),
      spawnResponder: ({ args, options }) => {
        const command = args.join(' ');
        if (command.includes('config --blob HEAD:.gitmodules')) {
          return options.cwd === root ? { code: 0, stdout: manifest } : { code: 1 };
        }
        if (command.includes('ls-tree -rz')) return options.cwd === root ? {
          code: 0, stdout: `160000 commit ${'b'.repeat(40)}\tvendor/alpha\0` + `160000 commit ${'c'.repeat(40)}\tvendor/beta\0`,
        } : { code: 0 };
        if (command.includes('clone --no-checkout')) {
          fsSync.mkdirSync(path.join(args.at(-1), '.git'));
          return { code: 0 };
        }
        if (command.includes('rev-parse --verify HEAD')) {
          return { code: 0, stdout: options.cwd === alpha ? 'b'.repeat(40) : SHA };
        }
        if (args.includes('ls-files')) return options.cwd === alpha ? { code: 0, stdout: 'asset.bin\0' } : { code: 0 };
        if (args.includes('check-attr')) return { code: 0, stdout: 'asset.bin\0filter\0lfs\0' };
        if (args.includes('--batch-check')) return { code: 0, stdout: `${SHA} blob ${Buffer.byteLength(pointer)}\n` };
        if (args.includes('--batch')) return { code: 0, stdout: `${SHA} blob ${Buffer.byteLength(pointer)}\n${pointer}\n` };
        if (args.includes('lfs') && args.includes('fetch')) {
          lfsFetched = true;
          return { code: 0, onSpawn: () => vi.setSystemTime(Date.now() + 1_500) };
        }
        if (command.includes('config --includes')) {
          return options.cwd === alpha ? { code: 0, stdout: LFS_FILTER_CONFIG } : { code: 1 };
        }
        if (command.includes('HEAD:.lfsconfig')) return { code: 1 };
        if (command.includes('lfs version')) return options.cwd === alpha ? { code: 0, stdout: 'git-lfs/3.0' } : { code: 1 };
        return { code: 0 };
      },
    });
    setupValue.credentialBroker.issue.mockImplementation(() => ({
      gitConfigArgs: [], revoke: () => { if (cleanupFails && lfsFetched) failedRevoke(); },
    }));

    const result = await setupValue.service.hydrateBoundCheckout({
      directory: root, parentRemoteName: 'publish',
      repositoryAuthority: { repositoryId: 'repo_one', bindingRevision: 2, configRevision: 'config_one' },
    });

    expect(result).toMatchObject({
      status: 'cancelled',
      submodules: [{ path: 'vendor/alpha', status: 'succeeded' }],
      lfs: [{ path: 'vendor/alpha', status: 'cancelled', error: { code: 'TIMEOUT' } }],
    });
    expect(failedRevoke).toHaveBeenCalledTimes(cleanupFails ? 1 : 0);
    expect(setupValue.calls.filter((call) => call.args.includes('clone')).map((call) => call.args.at(-1)))
      .toEqual([alpha]);
  });

  it('fails a submodule whose checkout HEAD does not equal the gitlink', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-submodule-mismatch-'));
    temporaryDirectories.push(root);
    const manifest = 'submodule.alpha.path\nvendor/alpha\0submodule.alpha.url\n../alpha.git\0';
    const setupValue = setup({
      validateGitAuxiliaryContext: vi.fn(async ({ rawEndpoint }) => ({
        endpoint: rawEndpoint, endpointFingerprint: fingerprintRemoteUrl(rawEndpoint),
        transportMode: 'managed', credentialId: 'child-credential', transportRevision: 'transport_one',
      })),
      spawnResponder: ({ args, options }) => {
        const command = args.join(' ');
        if (command.includes('config --blob HEAD:.gitmodules')) return options.cwd === root ? { code: 0, stdout: manifest } : { code: 1 };
        if (command.includes('ls-tree -rz')) return options.cwd === root
          ? { code: 0, stdout: `160000 commit ${'b'.repeat(40)}\tvendor/alpha\0` }
          : { code: 0 };
        if (command.includes('rev-parse --verify HEAD')) return { code: 0, stdout: 'c'.repeat(40) };
        if (command.includes('ls-files -z')) return { code: 0 };
        if (command.includes('HEAD:.lfsconfig') || command.includes('config --includes')) return { code: 1 };
        if (command.includes('lfs version')) return { code: 1 };
        return { code: 0 };
      },
    });

    const result = await setupValue.service.hydrateBoundCheckout({
      directory: root, parentRemoteName: 'publish',
      repositoryAuthority: { repositoryId: 'repo_one', bindingRevision: 2, configRevision: 'config_one' },
    });

    expect(result).toMatchObject({
      status: 'invalid',
      submodules: [{ path: 'vendor/alpha', status: 'invalid', error: { code: 'INVALID_REQUEST' } }],
    });
  });

  const gitlinkCloneFixture = async (cloneHasGitlink, { fetchRefused = false, audit, emptyChild = false } = {}) => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-submodule-gitlink-fetch-'));
    temporaryDirectories.push(root);
    if (emptyChild) await fs.mkdir(path.join(root, 'vendor', 'alpha'), { recursive: true });
    const gitlink = 'b'.repeat(40);
    const manifest = 'submodule.alpha.path\nvendor/alpha\0submodule.alpha.url\n../alpha.git\0';
    let fetched = false;
    let checkedOut = false;
    let auditFails = audit === 'plan-fails' || audit === 'plan-fails-once';
    const events = [];
    const enumerateManagedConfigKeys = vi.fn(async () => []);
    const validateGitAuxiliaryContext = vi.fn(async ({ rawEndpoint }) => ({
      endpoint: rawEndpoint, endpointFingerprint: fingerprintRemoteUrl(rawEndpoint),
      transportMode: 'managed', credentialId: 'child-credential', transportRevision: 'transport_one',
    }));
    const auditStore = audit && {
      plan: vi.fn(async (record) => {
        if (!record.id.includes(':auxiliary:')) return { status: 'planned', record };
        events.push('audit-plan');
        if (auditFails) {
          if (audit === 'plan-fails-once') auditFails = false;
          throw new Error('audit write failed');
        }
        return { status: 'planned', record };
      }),
      start: vi.fn(async (id) => { if (id.includes(':auxiliary:')) events.push('audit-start'); }),
      finish: vi.fn(async () => {}),
    };
    const setupValue = setup({
      auditStore,
      enumerateManagedConfigKeys,
      validateGitAuxiliaryContext,
      spawnResponder: ({ args, options }) => {
        const command = args.join(' ');
        if (command.includes('config --blob HEAD:.gitmodules')) return options.cwd === root ? { code: 0, stdout: manifest } : { code: 1 };
        if (command.includes('ls-tree -rz')) return options.cwd === root
          ? { code: 0, stdout: `160000 commit ${gitlink}\tvendor/alpha\0` }
          : { code: 0 };
        if (args.includes('clone') && emptyChild) {
          fsSync.mkdirSync(path.join(root, 'vendor', 'alpha', '.git'));
          return { code: 0 };
        }
        if (command.includes('cat-file --batch-check')) {
          return { code: 0, stdout: cloneHasGitlink || fetched ? `${gitlink} commit 240\n` : `${gitlink} missing\n` };
        }
        if (args.includes('fetch')) {
          events.push('fetch');
          if (fetchRefused) return { code: 128, stderr: `fatal: remote error: upload-pack: not our ref ${gitlink}` };
          fetched = true;
          return { code: 0 };
        }
        if (command.includes('checkout --force --detach')) {
          if (!cloneHasGitlink && !fetched) return { code: 128, stderr: `fatal: unable to read tree (${gitlink})` };
          checkedOut = true;
          return { code: 0 };
        }
        // A clone that was never checked out sits on the remote's default branch, not on the gitlink.
        if (command.includes('rev-parse --verify HEAD')) return { code: 0, stdout: !emptyChild || checkedOut ? gitlink : 'c'.repeat(40) };
        if (command.includes('ls-files -z')) return { code: 0 };
        if (command.includes('HEAD:.lfsconfig') || command.includes('config --includes')) return { code: 1 };
        if (command.includes('lfs version')) return { code: 1 };
        return { code: 0 };
      },
    });
    const hydrate = () => setupValue.service.hydrateBoundCheckout({
      directory: root, parentRemoteName: 'publish',
      repositoryAuthority: { repositoryId: 'repo_one', bindingRevision: 2, configRevision: 'config_one' },
    });
    const result = await hydrate();
    const step = (name) => setupValue.calls.findIndex((call) => call.args.includes(name));
    return { root, gitlink, result, hydrate, setupValue, step, events, enumerateManagedConfigKeys, validateGitAuxiliaryContext, auditStore };
  };

  it('fetches a gitlink commit the fresh clone lacks, such as one only a tag reaches, before checking it out', async () => {
    const { root, gitlink, result, setupValue, step, enumerateManagedConfigKeys, validateGitAuxiliaryContext } = await gitlinkCloneFixture(false);

    expect(result).toMatchObject({ status: 'succeeded', submodules: [{ path: 'vendor/alpha', status: 'succeeded' }] });
    const fetch = setupValue.calls[step('fetch')];
    const childDirectory = path.join(root, 'vendor', 'alpha');
    expect(fetch.args.slice(-5)).toEqual(['--no-tags', '--no-recurse-submodules', '--', 'https://example.com/owner/alpha.git', gitlink]);
    expect(fetch.options.cwd).toBe(childDirectory);
    // The fetch's transport reads the effective config of the child it runs in, not the parent's.
    expect(enumerateManagedConfigKeys.mock.calls.map(([plan]) => plan.directory)).toEqual([root, childDirectory]);
    expect(validateGitAuxiliaryContext.mock.calls.every(([input]) => input.directory === root)).toBe(true);
    expect(step('clone')).toBeLessThan(step('fetch'));
    expect(step('fetch')).toBeLessThan(step('checkout'));
    const { issue } = setupValue.credentialBroker;
    expect(setupValue.credentialResolver.resolve).toHaveBeenCalledTimes(2);
    expect(issue).toHaveBeenCalledTimes(2);
    const [cloneLease, fetchLease] = issue.mock.results.map((outcome) => outcome.value);
    expect(cloneLease.revoke.mock.invocationCallOrder[0]).toBeLessThan(issue.mock.invocationCallOrder[1]);
    expect(fetchLease.revoke).toHaveBeenCalledTimes(1);
  });

  it('checks out a gitlink commit the fresh clone contains without another transfer', async () => {
    const { result, setupValue, step } = await gitlinkCloneFixture(true);

    expect(result).toMatchObject({ status: 'succeeded', submodules: [{ path: 'vendor/alpha', status: 'succeeded' }] });
    expect(step('clone')).not.toBe(-1);
    expect(step('fetch')).toBe(-1);
    expect(setupValue.credentialBroker.issue).toHaveBeenCalledTimes(1);
  });

  it('marks the submodule failed when the host refuses the gitlink fetch, and revokes both leases and removes the child', async () => {
    const { root, result, setupValue, step } = await gitlinkCloneFixture(false, { fetchRefused: true });

    expect(result).toMatchObject({
      status: 'failed',
      submodules: [{ path: 'vendor/alpha', status: 'failed', error: { code: 'TRANSPORT_FAILED' } }],
    });
    expect(step('checkout')).toBe(-1);
    const [cloneLease, fetchLease] = setupValue.credentialBroker.issue.mock.results.map((outcome) => outcome.value);
    expect(cloneLease.revoke).toHaveBeenCalledTimes(1);
    expect(fetchLease.revoke).toHaveBeenCalledTimes(1);
    await expect(fs.lstat(path.join(root, 'vendor', 'alpha'))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('gives the gitlink fetch of a submodule known at planning its own audit record before the fetch starts', async () => {
    const { result, events, auditStore } = await gitlinkCloneFixture(false, { audit: 'recorded' });

    expect(result).toMatchObject({ status: 'succeeded', submodules: [{ path: 'vendor/alpha', status: 'succeeded' }] });
    const auxiliaryRecords = auditStore.plan.mock.calls.map(([record]) => record).filter((record) => record.id.includes(':auxiliary:'));
    const endpointFingerprint = fingerprintRemoteUrl('https://example.com/owner/alpha.git');
    expect(auxiliaryRecords).toEqual([expect.objectContaining({
      repositoryId: 'repo_one', providerAccountId: null,
      target: { kind: 'git-network', operation: 'checkout-hydration', remotes: [], auxiliaries: [{ kind: 'submodule', endpointFingerprint }] },
      transportReference: { kind: 'auxiliary', entries: [{
        kind: 'submodule', endpointFingerprint, transport: { kind: 'managed', credentialId: 'child-credential' },
      }] },
    })]);
    expect(events).toEqual(['audit-plan', 'audit-start', 'fetch']);
    expect(auditStore.finish).toHaveBeenCalledWith(auxiliaryRecords[0].id, expect.objectContaining({ state: 'succeeded' }));
  });

  it('starts no gitlink fetch when its audit record cannot be written', async () => {
    const { root, result, events, step } = await gitlinkCloneFixture(false, { audit: 'plan-fails' });

    expect(result).toMatchObject({ status: 'failed', submodules: [{ path: 'vendor/alpha', status: 'failed' }] });
    expect(events).toEqual(['audit-plan']);
    expect(step('fetch')).toBe(-1);
    expect(step('checkout')).toBe(-1);
    await expect(fs.lstat(path.join(root, 'vendor', 'alpha'))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('takes back the clone it made in the empty directory a worktree left, so a retry fetches the gitlink again', async () => {
    const { root, gitlink, result, hydrate, setupValue } = await gitlinkCloneFixture(false, { audit: 'plan-fails-once', emptyChild: true });
    const childDirectory = path.join(root, 'vendor', 'alpha');

    expect(result).toMatchObject({ status: 'failed', submodules: [{ path: 'vendor/alpha', status: 'failed' }] });
    expect(await fs.readdir(childDirectory)).toEqual([]);

    const retry = await hydrate();
    expect(retry).toMatchObject({ status: 'succeeded', submodules: [{ path: 'vendor/alpha', status: 'succeeded' }] });
    const checkout = setupValue.calls.findLast((call) => call.args.includes('checkout'));
    expect(checkout.args.at(-1)).toBe(gitlink);
    expect(checkout.options.cwd).toBe(childDirectory);
  });

  const deepSubmoduleFixture = async (failCheckouts = 0) => {
    const { parent: temporaryParent, directory, env, git } = await createLocalRepository();
    const parent = await fs.realpath(temporaryParent);
    const source = await createLocalRepository();
    const deepPath = [...Array.from({ length: 4 }, () => 'd'.repeat(60)), 'file.txt'].join('/');
    const blob = await source.git('rev-parse', 'HEAD:README.md');
    await source.git('update-index', '--add', '--cacheinfo', `100644,${blob},${deepPath}`);
    await source.git('commit', '-m', 'deep path');
    const gitlink = await source.git('rev-parse', 'HEAD');
    const endpoint = 'https://example.com/owner/alpha.git';
    await fs.writeFile(path.join(directory, '.gitmodules'), `[submodule "alpha"]\n\tpath = vendor/alpha\n\turl = ${endpoint}\n`);
    await git('add', '.gitmodules');
    await git('update-index', '--add', '--cacheinfo', `160000,${gitlink},vendor/alpha`);
    await git('commit', '-m', 'pin submodule');
    const target = path.join(parent, 'target');
    await git('worktree', 'add', '--detach', target);
    const child = path.join(target, 'vendor', 'alpha');
    let checkouts = 0;
    const operations = createNetworkOperations({
      runtimeIdentity: { id: 'fixture', platform: 'web' },
      inheritedEnv: env,
      auditStore: { plan: vi.fn(async () => {}), start: vi.fn(async () => {}), finish: vi.fn(async () => {}) },
      validateGitTransportContext: vi.fn(),
      credentialResolver: { resolve: vi.fn() },
      validateGitAuxiliaryContext: async ({ rawEndpoint }) => ({
        endpoint: rawEndpoint, endpointFingerprint: fingerprintRemoteUrl(rawEndpoint),
        transportMode: 'anonymous', transportRevision: 'transport_one',
      }),
      // Only the network is replaced: the submodule comes from a local repository.
      spawnImpl: (binary, args, options) => {
        if (args.includes('checkout') && ++checkouts <= failCheckouts) {
          fsSync.writeFileSync(path.join(options.cwd, 'partial.txt'), 'left by a failed checkout');
          return createSpawn([{ code: 128, stderr: 'fatal: cannot create directory: Filename too long' }]).spawnImpl(binary, args, options);
        }
        if (!args.includes('clone')) return spawn(binary, args, options);
        return spawn(binary, args.map((arg) => arg === endpoint ? pathToFileURL(source.directory).href : arg), {
          ...options, env: { ...options.env, GIT_ALLOW_PROTOCOL: 'file' },
        });
      },
    });
    const hydrate = () => operations.hydrateBoundCheckout({
      directory: target, parentRemoteName: 'publish', parentEndpoint: ENDPOINT,
      repositoryAuthority: { repositoryId: 'repo_one', bindingRevision: 2, configRevision: 'config_one' },
    });
    return { child, deepPath, git, hydrate };
  };

  it('checks out a submodule whose paths exceed the Windows path limit (#9675)', async () => {
    const { child, deepPath, git, hydrate } = await deepSubmoduleFixture();

    const result = await hydrate();
    expect(result, JSON.stringify(result)).toMatchObject({
      status: 'succeeded', submodules: [{ path: 'vendor/alpha', status: 'succeeded' }],
    });
    await expect(fs.readFile(path.join(child, ...deepPath.split('/')), 'utf8')).resolves.toMatch(/ordinary content/);
    // Without the setting in the submodule itself, a later plain Git command there would report the deep file as deleted.
    await expect(git('-C', child, 'config', '--local', 'core.longpaths')).resolves.toBe('true');
    await expect(git('-C', child, 'status', '--porcelain')).resolves.toBe('');
  });

  it('empties the submodule directory after a failed checkout so a retry can clone again (#9675)', async () => {
    const { child, hydrate } = await deepSubmoduleFixture(1);

    expect(await hydrate()).toMatchObject({
      status: 'failed', submodules: [{ path: 'vendor/alpha', status: 'failed', error: { code: 'PATH_LENGTH_LIMIT' } }],
    });
    expect(await fs.readdir(child)).toEqual([]);

    const retry = await hydrate();
    expect(retry, JSON.stringify(retry)).toMatchObject({
      status: 'succeeded', submodules: [{ path: 'vendor/alpha', status: 'succeeded' }],
    });
    await expect(fs.stat(path.join(child, 'partial.txt'))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it.each(['shared', 'sibling', 'offline sibling', 'failed reference', 'timed-out reference'])('hydrates independently of a %s store', async (kind) => {
    const { parent: temporaryParent, directory, env, git } = await createLocalRepository();
    const parent = await fs.realpath(temporaryParent);
    const source = await createLocalRepository();
    const gitlink = await source.git('rev-parse', 'HEAD');
    await source.git('commit', '--allow-empty', '-m', 'newer remote tip');
    const modulePath = 'vendor/alpha';
    const endpoint = 'https://example.com/owner/alpha.git';
    await fs.writeFile(path.join(directory, '.gitmodules'), `[submodule "alpha"]\n\tpath = ${modulePath}\n\turl = ${endpoint}\n`);
    await git('add', '.gitmodules');
    await git('update-index', '--add', '--cacheinfo', `160000,${gitlink},${modulePath}`);
    await git('commit', '-m', 'pin older submodule commit');
    const target = path.join(parent, 'target');
    await git('worktree', 'add', '--detach', target);
    const sibling = path.join(parent, 'sibling');
    const shared = kind !== 'sibling' && kind !== 'offline sibling';
    const store = shared ? path.join(directory, '.git', 'modules', 'alpha') : path.join(sibling, modulePath);
    if (!shared) await git('worktree', 'add', '--detach', sibling);
    await fs.mkdir(path.dirname(store), { recursive: true });
    await git('clone', '--no-local', ...(shared ? ['--bare'] : []), source.directory, store);
    const packetTrace = path.join(parent, 'packets');
    let privateTip;
    let missingTip;
    if (kind === 'sibling') {
      await git('-C', store, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid',
        'commit', '--no-gpg-sign', '--allow-empty', '-m', 'private sibling commit');
      privateTip = await git('-C', store, 'rev-parse', 'HEAD');
      await source.git('commit', '--allow-empty', '-m', 'only on remote');
      missingTip = await source.git('rev-parse', 'HEAD');
    }

    const auditStore = { plan: vi.fn(async () => {}), start: vi.fn(async () => {}), finish: vi.fn(async () => {}) };
    const clones = [];
    const failedClone = createSpawn([{ code: 128, stderr: 'error: could not repack borrowed objects' }]);
    const stalledClone = createSpawn([{ manual: true }]);
    let stalledClosed = false;
    let staging;
    let timedOut;
    const operations = createNetworkOperations({
      runtimeIdentity: { id: 'fixture', platform: 'web' },
      platform: kind === 'timed-out reference' ? 'darwin' : process.platform,
      inheritedEnv: env,
      auditStore,
      validateGitTransportContext: vi.fn(),
      credentialResolver: { resolve: vi.fn() },
      validateGitAuxiliaryContext: async ({ rawEndpoint }) => ({
        endpoint: rawEndpoint, endpointFingerprint: fingerprintRemoteUrl(rawEndpoint),
        transportMode: 'anonymous', transportRevision: 'transport_one',
      }),
      spawnImpl: (binary, args, options) => {
        const cloning = args.includes('clone');
        const assisted = cloning && args.includes('--reference-if-able');
        if (!cloning && !args.includes('ls-remote')) return spawn(binary, args, options);
        if (cloning) clones.push({ args, auditStarts: auditStore.start.mock.calls.length });
        if (assisted && kind === 'failed reference') return failedClone.spawnImpl(binary, args, options);
        if (assisted && kind === 'timed-out reference') {
          staging = args.at(-1);
          fsSync.mkdirSync(path.join(staging, '.git'));
          const child = stalledClone.spawnImpl(binary, args, options);
          child.once('close', () => { stalledClosed = true; });
          timedOut = Promise.resolve().then(() => vi.advanceTimersByTimeAsync(30_001));
          return child;
        }
        if (cloning && kind === 'timed-out reference') {
          expect(stalledClosed).toBe(true);
          expect(fsSync.existsSync(staging)).toBe(false);
        }
        return spawn(binary, args.map((arg) => arg === endpoint ? pathToFileURL(source.directory).href : arg), {
          ...options, env: { ...options.env, GIT_ALLOW_PROTOCOL: 'file', GIT_TRACE_PACKET: packetTrace },
        });
      },
    });
    const check = directoryReachability.check.bind(directoryReachability);
    const reachability = vi.spyOn(directoryReachability, 'check').mockImplementation(
      (root) => kind === 'offline sibling' && root === sibling ? Promise.resolve('unreachable') : check(root),
    );
    let result;
    if (kind === 'timed-out reference') vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      result = await operations.hydrateBoundCheckout({
        directory: target, parentRemoteName: 'publish', parentEndpoint: ENDPOINT,
        repositoryAuthority: { repositoryId: 'repo_one', bindingRevision: 2, configRevision: 'config_one' },
      });
      await timedOut;
    } finally {
      vi.useRealTimers();
      reachability.mockRestore();
    }
    expect(result, JSON.stringify(result)).toMatchObject({
      status: 'succeeded', submodules: [{ path: modulePath, status: 'succeeded' }],
    });
    const retried = kind === 'failed reference' || kind === 'timed-out reference';
    expect(clones).toHaveLength(retried ? 2 : 1);
    if (kind === 'offline sibling') {
      expect(clones[0].args).not.toContain('--reference-if-able');
    } else {
      const reference = clones[0].args[clones[0].args.indexOf('--reference-if-able') + 1];
      expect(reference).toBeDefined();
      await expect(fs.realpath(reference)).resolves.toBe(await fs.realpath(store));
    }
    if (retried) {
      expect(clones[1].args).not.toContain('--reference-if-able');
      expect(clones[1].auditStarts).toBe(clones[0].auditStarts + 1);
    }
    if (kind === 'sibling') {
      const packets = await fs.readFile(packetTrace, 'utf8');
      expect(packets).toContain(`want ${missingTip}`);
      expect(packets).not.toContain(privateTip);
    }
    if (kind === 'shared') {
      const packets = await fs.readFile(packetTrace, 'utf8');
      expect(packets).not.toContain('> want ');
    }

    if (shared) {
      await git('-C', store, 'update-ref', '-d', 'refs/heads/published');
      await git('-C', store, 'gc', '--prune=now');
      await expect(git('-C', store, 'cat-file', '-e', gitlink)).rejects.toThrow();
    } else {
      await git('worktree', 'remove', '--force', sibling);
      await expect(fs.stat(store)).rejects.toMatchObject({ code: 'ENOENT' });
    }
    const child = path.join(target, modulePath);
    await expect(git('-C', child, 'rev-parse', 'HEAD')).resolves.toBe(gitlink);
    await expect(git('-C', child, 'fsck', '--full')).resolves.toBe('');
    await expect(fs.stat(path.join(child, '.git', 'objects', 'info', 'alternates'))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('quarantines and removes an operation-created child after clone failure', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-submodule-cleanup-'));
    temporaryDirectories.push(root);
    await fs.mkdir(path.join(root, 'vendor'));
    const manifest = 'submodule.alpha.path\nvendor/alpha\0submodule.alpha.url\n../alpha.git\0';
    const setupValue = setup({
      validateGitAuxiliaryContext: vi.fn(async ({ rawEndpoint }) => ({
        endpoint: rawEndpoint, endpointFingerprint: fingerprintRemoteUrl(rawEndpoint),
        transportMode: 'managed', credentialId: 'child-credential', transportRevision: 'transport_one',
      })),
      spawnResponder: ({ args, options }) => {
        const command = args.join(' ');
        if (command.includes('config --blob HEAD:.gitmodules')) return options.cwd === root ? { code: 0, stdout: manifest } : { code: 1 };
        if (command.includes('ls-tree -rz')) {
          return options.cwd === root ? { code: 0, stdout: `160000 commit ${'b'.repeat(40)}\tvendor/alpha\0` } : { code: 0 };
        }
        if (command.includes('ls-files -z')) return { code: 0 };
        if (command.includes('clone --no-checkout')) return { code: 1, stderr: 'clone failed' };
        return { code: 0 };
      },
    });

    const result = await setupValue.service.hydrateBoundCheckout({
      directory: root, parentRemoteName: 'publish',
      repositoryAuthority: { repositoryId: 'repo_one', bindingRevision: 2, configRevision: 'config_one' },
    });

    expect(result).toMatchObject({
      status: 'failed', submodules: [{ path: 'vendor/alpha', status: 'failed', error: { code: 'TRANSPORT_FAILED' } }],
    });
    await expect(fs.lstat(path.join(root, 'vendor', 'alpha'))).rejects.toMatchObject({ code: 'ENOENT' });
    expect((await fs.readdir(root)).some((name) => name.startsWith('.openchamber-quarantine-'))).toBe(false);
  });

  it('does not report a hydrated child when its credential cleanup fails', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-submodule-credential-cleanup-'));
    temporaryDirectories.push(root);
    const manifest = 'submodule.alpha.path\nvendor/alpha\0submodule.alpha.url\n../alpha.git\0';
    const setupValue = setup({
      validateGitAuxiliaryContext: vi.fn(async ({ rawEndpoint }) => ({
        endpoint: rawEndpoint, endpointFingerprint: fingerprintRemoteUrl(rawEndpoint),
        transportMode: 'managed', credentialId: 'child-credential', transportRevision: 'transport_one',
      })),
      spawnResponder: ({ args, options }) => {
        const command = args.join(' ');
        if (command.includes('config --blob HEAD:.gitmodules')) return options.cwd === root ? { code: 0, stdout: manifest } : { code: 1 };
        if (command.includes('ls-tree -rz')) return options.cwd === root
          ? { code: 0, stdout: `160000 commit ${'b'.repeat(40)}\tvendor/alpha\0` }
          : { code: 0 };
        if (command.includes('rev-parse --verify HEAD')) return { code: 0, stdout: 'b'.repeat(40) };
        if (command.includes('ls-files -z')) return { code: 0 };
        return { code: 0 };
      },
    });
    setupValue.credentialBroker.issue.mockReturnValue({
      gitConfigArgs: [], revoke: () => { throw new Error('private cleanup failure'); },
    });

    const result = await setupValue.service.hydrateBoundCheckout({
      directory: root, parentRemoteName: 'publish',
      repositoryAuthority: { repositoryId: 'repo_one', bindingRevision: 2, configRevision: 'config_one' },
    });

    expect(result).toMatchObject({
      status: 'failed', submodules: [{ path: 'vendor/alpha', status: 'failed', error: { code: 'TRANSPORT_FAILED' } }],
    });
    expect(result.submodules).toHaveLength(1);
    expect(JSON.stringify(result)).not.toContain('private cleanup failure');
  });

  it('clones into an empty uninitialized gitlink directory instead of reading the parent HEAD', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-submodule-empty-'));
    temporaryDirectories.push(root);
    const childDirectory = path.join(root, 'vendor', 'alpha');
    await fs.mkdir(childDirectory, { recursive: true });
    const manifest = 'submodule.alpha.path\nvendor/alpha\0submodule.alpha.url\n../alpha.git\0';
    const setupValue = setup({
      validateGitAuxiliaryContext: vi.fn(async ({ rawEndpoint }) => ({
        endpoint: rawEndpoint, endpointFingerprint: fingerprintRemoteUrl(rawEndpoint),
        transportMode: 'managed', credentialId: 'child-credential', transportRevision: 'transport_one',
      })),
      spawnResponder: ({ args, options }) => {
        const command = args.join(' ');
        if (command.includes('config --blob HEAD:.gitmodules')) return options.cwd === root ? { code: 0, stdout: manifest } : { code: 1 };
        if (command.includes('ls-tree -rz')) return options.cwd === root
          ? { code: 0, stdout: `160000 commit ${'b'.repeat(40)}\tvendor/alpha\0` }
          : { code: 0 };
        if (command.includes('clone --no-checkout')) {
          fsSync.mkdirSync(path.join(childDirectory, '.git'));
          return { code: 0 };
        }
        // Like Git, a directory without its own repository resolves the parent's HEAD.
        if (command.includes('rev-parse --verify HEAD')) {
          return { code: 0, stdout: fsSync.existsSync(path.join(options.cwd, '.git')) ? 'b'.repeat(40) : SHA };
        }
        if (command.includes('ls-files -z')) return { code: 0 };
        if (command.includes('HEAD:.lfsconfig') || command.includes('config --includes')) return { code: 1 };
        if (command.includes('lfs version')) return { code: 1 };
        return { code: 0 };
      },
    });

    const result = await setupValue.service.hydrateBoundCheckout({
      directory: root, parentRemoteName: 'publish',
      repositoryAuthority: { repositoryId: 'repo_one', bindingRevision: 2, configRevision: 'config_one' },
    });

    expect(result).toMatchObject({ status: 'succeeded', submodules: [{ path: 'vendor/alpha', status: 'succeeded' }] });
    expect(setupValue.calls.filter((call) => call.args.includes('clone'))).toHaveLength(1);
  });

  it('validates a nested submodule grant against the owning parent repository directory', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-submodule-nested-authority-'));
    temporaryDirectories.push(root);
    const alpha = path.join(root, 'vendor', 'alpha');
    await fs.mkdir(path.join(alpha, '.git'), { recursive: true });
    const rootManifest = 'submodule.alpha.path\nvendor/alpha\0submodule.alpha.url\n../alpha.git\0';
    const childManifest = 'submodule.nested.path\nnested\0submodule.nested.url\n../nested.git\0';
    const validateGitAuxiliaryContext = vi.fn(async ({ rawEndpoint }) => ({
      endpoint: rawEndpoint, endpointFingerprint: fingerprintRemoteUrl(rawEndpoint),
      transportMode: 'managed', credentialId: 'child-credential', transportRevision: 'transport_one',
    }));
    const setupValue = setup({
      validateGitAuxiliaryContext,
      spawnResponder: ({ args, options }) => {
        const command = args.join(' ');
        if (command.includes('config --blob HEAD:.gitmodules')) {
          if (options.cwd === root) return { code: 0, stdout: rootManifest };
          return options.cwd === alpha ? { code: 0, stdout: childManifest } : { code: 1 };
        }
        if (command.includes('ls-tree -rz')) {
          if (options.cwd === root) return { code: 0, stdout: `160000 commit ${'b'.repeat(40)}\tvendor/alpha\0` };
          return options.cwd === alpha ? { code: 0, stdout: `160000 commit ${'c'.repeat(40)}\tnested\0` } : { code: 0 };
        }
        if (command.includes('clone --no-checkout')) {
          fsSync.mkdirSync(path.join(alpha, 'nested', '.git'));
          return { code: 0 };
        }
        if (command.includes('rev-parse --verify HEAD')) {
          return { code: 0, stdout: options.cwd === alpha ? 'b'.repeat(40) : 'c'.repeat(40) };
        }
        if (command.includes('ls-files -z')) return { code: 0 };
        if (command.includes('HEAD:.lfsconfig') || command.includes('config --includes')) return { code: 1 };
        if (command.includes('lfs version')) return { code: 1 };
        return { code: 0 };
      },
    });

    const result = await setupValue.service.hydrateBoundCheckout({
      directory: root, parentRemoteName: 'publish',
      repositoryAuthority: { repositoryId: 'repo_one', bindingRevision: 2, configRevision: 'config_one' },
    });

    expect(result).toMatchObject({ status: 'succeeded' });
    expect(result.submodules.map((entry) => entry.path)).toEqual(['vendor/alpha', 'vendor/alpha/nested']);
    expect(validateGitAuxiliaryContext).toHaveBeenCalled();
    for (const [call] of validateGitAuxiliaryContext.mock.calls) {
      expect(call).toMatchObject({ directory: root, repositoryId: 'repo_one' });
    }
    expect(setupValue.calls.find((call) => call.args.includes('clone'))?.options.cwd).toBe(alpha);
  });

  it.each([
    ['submodule', 'system', true], ['lfs', 'system', true],
    ['submodule', 'anonymous', true], ['lfs', 'anonymous', true],
    ['submodule', 'managed', true], ['lfs', 'managed', true],
    ['submodule', 'system', false], ['lfs', 'system', false],
    ['submodule', 'system', true, 'plan'], ['lfs', 'system', true, 'plan'],
    ['submodule', 'system', true, 'start'], ['lfs', 'system', true, 'start'],
    ['submodule', 'system', true, 'cancel-start'], ['lfs', 'system', true, 'cancel-start'],
  ])('audits a nested %s with %s transport, granted=%s, auditFailure=%s', async (kind, mode, granted, auditFailure) => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-submodule-fresh-nested-'));
    temporaryDirectories.push(root);
    const alpha = path.join(root, 'vendor', 'alpha');
    const nested = path.join(alpha, 'nested');
    const pointer = `version https://git-lfs.github.com/spec/v1\noid sha256:${'d'.repeat(64)}\nsize 12\n`;
    const childEndpoint = kind === 'lfs'
      ? 'https://example.com/owner/alpha.git/info/lfs'
      : 'https://example.com/owner/nested.git';
    const rootManifest = 'submodule.alpha.path\nvendor/alpha\0submodule.alpha.url\n../alpha.git\0';
    const childManifest = 'submodule.nested.path\nnested\0submodule.nested.url\n../nested.git\0';
    const auditPath = path.join(root, 'audit.json');
    const auditStore = { ...createSourceControlAuditStore({ filePath: auditPath }) };
    const planAudit = auditStore.plan;
    const startAudit = auditStore.start;
    const nestedAudits = [];
    let operationId;
    let notifyStart;
    let releaseStart;
    const startEntered = new Promise((resolve) => { notifyStart = resolve; });
    const startReleased = new Promise((resolve) => { releaseStart = resolve; });
    auditStore.plan = vi.fn(async (record) => {
      if (!record.id.includes(':auxiliary:')) operationId = record.id.slice('git:'.length);
      if (record.target.auxiliaries?.some((entry) => entry.endpointFingerprint === fingerprintRemoteUrl(childEndpoint))) {
        nestedAudits.push(record);
        if (auditFailure === 'plan') throw new Error('Private audit failure');
      }
      return planAudit(record);
    });
    auditStore.start = vi.fn(async (id) => {
      if (auditFailure === 'start' && nestedAudits.some((record) => record.id === id)) throw new Error('Private audit failure');
      if (auditFailure === 'cancel-start' && nestedAudits.some((record) => record.id === id)) {
        notifyStart();
        await startReleased;
      }
      return startAudit(id);
    });
    const validateGitAuxiliaryContext = vi.fn(async ({ rawEndpoint }) => {
      if (!granted && rawEndpoint === childEndpoint) {
        throw Object.assign(new Error('Missing grant'), { code: 'GIT_AUXILIARY_AUTHORIZATION_REQUIRED' });
      }
      return {
        endpoint: rawEndpoint, endpointFingerprint: fingerprintRemoteUrl(rawEndpoint),
        transportMode: rawEndpoint === childEndpoint ? mode : 'system', transportRevision: 'transport_one',
        credentialId: rawEndpoint === childEndpoint && mode === 'managed' ? 'nested-credential' : undefined,
      };
    });
    const setupValue = setup({
      validateGitAuxiliaryContext,
      auditStore,
      spawnResponder: ({ args, options }) => {
        const command = args.join(' ');
        const inLfsChild = kind === 'lfs' && options.cwd === alpha;
        if (kind === 'submodule' && args.includes('clone') && args.at(-1) === nested
          || inLfsChild && args.includes('lfs') && args.includes('fetch')) {
          const persisted = Object.values(JSON.parse(fsSync.readFileSync(auditPath, 'utf8')).records);
          expect(persisted).toContainEqual(expect.objectContaining({
            id: nestedAudits[0]?.id, state: 'running',
            target: { kind: 'git-network', operation: 'checkout-hydration', remotes: [],
              auxiliaries: [{ kind, endpointFingerprint: fingerprintRemoteUrl(childEndpoint) }] },
            transportReference: { kind: 'auxiliary', entries: [{ kind, endpointFingerprint: fingerprintRemoteUrl(childEndpoint),
              transport: mode === 'managed' ? { kind: 'managed', credentialId: 'nested-credential' }
                : mode === 'anonymous' ? { kind: 'anonymous' } : { kind: 'system', marker: 'system-credentials' } }] },
          }));
        }
        if (command.includes('config --blob HEAD:.gitmodules')) {
          if (options.cwd === root) return { code: 0, stdout: rootManifest };
          return kind === 'submodule' && options.cwd === alpha ? { code: 0, stdout: childManifest } : { code: 1 };
        }
        if (command.includes('ls-tree -rz')) {
          if (options.cwd === root) return { code: 0, stdout: `160000 commit ${'b'.repeat(40)}\tvendor/alpha\0` };
          return kind === 'submodule' && options.cwd === alpha
            ? { code: 0, stdout: `160000 commit ${'c'.repeat(40)}\tnested\0` }
            : { code: 0 };
        }
        if (command.includes('clone --no-checkout')) {
          fsSync.mkdirSync(path.join(args.at(-1), '.git'));
          return { code: 0 };
        }
        if (command.includes('rev-parse --verify HEAD')) {
          if (options.cwd === alpha) return { code: 0, stdout: 'b'.repeat(40) };
          return { code: 0, stdout: options.cwd === nested ? 'c'.repeat(40) : SHA };
        }
        if (args.includes('ls-files')) return inLfsChild ? { code: 0, stdout: 'asset.bin\0' } : { code: 0 };
        if (inLfsChild && args.includes('check-attr')) return { code: 0, stdout: 'asset.bin\0filter\0lfs\0' };
        if (inLfsChild && args.includes('--batch-check')) return { code: 0, stdout: `${SHA} blob ${Buffer.byteLength(pointer)}\n` };
        if (inLfsChild && args.includes('--batch')) return { code: 0, stdout: `${SHA} blob ${Buffer.byteLength(pointer)}\n${pointer}\n` };
        if (inLfsChild && command.includes('config --includes')) return { code: 0, stdout: LFS_FILTER_CONFIG };
        if (command.includes('HEAD:.lfsconfig') || command.includes('config --includes')) return { code: 1 };
        if (command.includes('lfs version')) return inLfsChild ? { code: 0, stdout: 'git-lfs/3.0' } : { code: 1 };
        return { code: 0 };
      },
    });

    const hydration = setupValue.service.hydrateBoundCheckout({
      directory: root, parentRemoteName: 'publish',
      repositoryAuthority: { repositoryId: 'repo_one', bindingRevision: 2, configRevision: 'config_one' },
    });
    if (auditFailure === 'cancel-start') {
      await startEntered;
      await setupValue.service.cancel(operationId);
      releaseStart();
    }
    const result = await hydration;

    // Planning could not see this endpoint, so execution checks it against the binding revision planning pinned.
    expect(validateGitAuxiliaryContext).toHaveBeenCalledWith(expect.objectContaining({
      directory: root, repositoryId: 'repo_one', bindingRevision: 2, kind, rawEndpoint: childEndpoint,
    }));
    const clones = setupValue.calls.filter((call) => call.args.includes('clone')).map((call) => call.args.at(-1));
    if (!granted || auditFailure) {
      const entries = kind === 'submodule' ? result.submodules : result.lfs;
      expect(entries).toContainEqual(expect.objectContaining({
        path: kind === 'submodule' ? 'vendor/alpha/nested' : 'vendor/alpha',
        status: auditFailure === 'cancel-start' ? 'cancelled' : granted ? 'failed' : 'authorization-required',
      }));
      expect(clones).toEqual([alpha]);
      expect(setupValue.calls.some((call) => call.args.includes('lfs') && call.args.includes('fetch'))).toBe(false);
      expect(nestedAudits).toHaveLength(granted ? 1 : 0);
      if (auditFailure === 'cancel-start') {
        // Let the delayed write settle even if execution returned before it.
        await Promise.all(auditStore.start.mock.results.map(({ value }) => value));
        expect(await auditStore.read(nestedAudits[0].id)).toMatchObject({ state: 'cancelled', result: { errorCode: 'CANCELLED' } });
      }
      return;
    }
    expect(result.status).toBe('succeeded');
    expect(nestedAudits).toHaveLength(1);
    expect(await auditStore.read(nestedAudits[0].id)).toMatchObject({ state: 'succeeded', repositoryId: 'repo_one', providerAccountId: null });
    expect(JSON.stringify(nestedAudits)).not.toMatch(/https:\/\/|vendor\/|Private audit|top-secret/);
    if (kind === 'submodule') {
      expect(result.submodules).toMatchObject([
        { path: 'vendor/alpha', status: 'succeeded' },
        { path: 'vendor/alpha/nested', status: 'succeeded', endpoint: { displayUrl: childEndpoint } },
      ]);
      expect(clones).toEqual([alpha, nested]);
    } else {
      expect(result.lfs).toContainEqual(expect.objectContaining({
        path: 'vendor/alpha', status: 'succeeded', endpoint: expect.objectContaining({ displayUrl: childEndpoint }),
      }));
    }
  });

  it.each(['tree', 'URL'])('does not report a freshly cloned submodule as hydrated when %s discovery inside it fails', async (failure) => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-submodule-recursive-'));
    temporaryDirectories.push(root);
    const manifest = 'submodule.alpha.path\nvendor/alpha\0submodule.alpha.url\n../alpha.git\0';
    const setupValue = setup({
      validateGitAuxiliaryContext: vi.fn(async ({ rawEndpoint }) => ({
        endpoint: rawEndpoint, endpointFingerprint: fingerprintRemoteUrl(rawEndpoint),
        transportMode: 'managed', credentialId: 'child-credential', transportRevision: 'transport_one',
      })),
      spawnResponder: ({ args, options }) => {
        const command = args.join(' ');
        if (command.includes('config --blob HEAD:.gitmodules')) return options.cwd === root ? { code: 0, stdout: manifest }
          : failure === 'URL' ? { code: 0, stdout: 'submodule.broken.path\nbroken\0submodule.broken.url\nhttps://fixture-user:fixture-secret@example.invalid/child.git\0' } : { code: 1 };
        if (command.includes('ls-tree -rz')) return options.cwd === root
          ? { code: 0, stdout: `160000 commit ${'b'.repeat(40)}\tvendor/alpha\0` }
          : failure === 'URL' ? { code: 0, stdout: `160000 commit ${'c'.repeat(40)}\tbroken\0` } : { code: 128, stderr: 'fatal: not a tree object' };
        if (command.includes('rev-parse --verify HEAD')) return { code: 0, stdout: 'b'.repeat(40) };
        if (command.includes('ls-files -z')) return { code: 0 };
        if (command.includes('HEAD:.lfsconfig') || command.includes('config --includes')) return { code: 1 };
        if (command.includes('lfs version')) return { code: 1 };
        return { code: 0 };
      },
    });

    const result = await setupValue.service.hydrateBoundCheckout({
      directory: root, parentRemoteName: 'publish',
      repositoryAuthority: { repositoryId: 'repo_one', bindingRevision: 2, configRevision: 'config_one' },
    });

    expect(result.status).not.toBe('succeeded');
    expect(result.submodules).toHaveLength(failure === 'URL' ? 2 : 1);
    expect(result.submodules[0]).toMatchObject({ path: 'vendor/alpha', endpoint: { fingerprint: expect.any(String) } });
    expect(result.submodules[0].status).not.toBe('succeeded');
    if (failure === 'URL') {
      expect(result.submodules[1]).toMatchObject({ path: 'vendor/alpha/broken', status: 'invalid', error: { code: 'INVALID_REQUEST' } });
      expect(JSON.stringify(result)).not.toMatch(/fixture-user|fixture-secret|example\.invalid/);
    }
  });

  it('still hydrates the last of 256 submodules when a nested URL diagnostic was recorded first', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-submodule-bound-'));
    temporaryDirectories.push(root);
    const names = Array.from({ length: SUBMODULE_DISCOVERY_LIMITS.maxPublicRecords }, (_, index) => `m${String(index).padStart(3, '0')}`);
    const manifest = names.map((name) => `submodule.${name}.path\nvendor/${name}\0submodule.${name}.url\n../${name}.git\0`).join('');
    const gitlinks = names.map((name) => `160000 commit ${'b'.repeat(40)}\tvendor/${name}\0`).join('');
    const broken = path.join(root, 'vendor', names[0]);
    const setupValue = setup({
      validateGitAuxiliaryContext: vi.fn(async ({ rawEndpoint }) => ({
        endpoint: rawEndpoint, endpointFingerprint: fingerprintRemoteUrl(rawEndpoint),
        transportMode: 'managed', credentialId: 'child-credential', transportRevision: 'transport_one',
      })),
      spawnResponder: ({ args, options }) => {
        const command = args.join(' ');
        if (command.includes('config --blob HEAD:.gitmodules')) {
          if (options.cwd === root) return { code: 0, stdout: manifest };
          return options.cwd === broken
            ? { code: 0, stdout: 'submodule.broken.path\nbroken\0submodule.broken.url\nhttps://example.com/team//child.git\0' }
            : { code: 1 };
        }
        if (command.includes('ls-tree -rz')) {
          if (options.cwd === root) return { code: 0, stdout: gitlinks };
          return { code: 0, stdout: options.cwd === broken ? `160000 commit ${'c'.repeat(40)}\tbroken\0` : '' };
        }
        if (command.includes('rev-parse --verify HEAD')) return { code: 0, stdout: 'b'.repeat(40) };
        if (command.includes('ls-files -z')) return { code: 0 };
        if (command.includes('HEAD:.lfsconfig') || command.includes('config --includes')) return { code: 1 };
        if (command.includes('lfs version')) return { code: 1 };
        return { code: 0 };
      },
    });

    const result = await setupValue.service.hydrateBoundCheckout({
      directory: root, parentRemoteName: 'publish',
      repositoryAuthority: { repositoryId: 'repo_one', bindingRevision: 2, configRevision: 'config_one' },
    });

    expect(result.submodules).toHaveLength(names.length);
    expect(result.submodules[0]).toMatchObject({ path: `vendor/${names[0]}`, status: 'invalid' });
    expect(result.submodules.at(-1)).toMatchObject({ path: `vendor/${names.at(-1)}`, status: 'succeeded' });
  }, 60_000);

  it('reuses an existing exact submodule checkout during repair without another transfer', async () => {
    const childDirectory = '/repository/vendor/alpha';
    const manifest = 'submodule.alpha.path\nvendor/alpha\0submodule.alpha.url\n../alpha.git\0';
    const directoryStats = { isDirectory: () => true, isSymbolicLink: () => false };
    const validateGitAuxiliaryContext = vi.fn(async () => {
      throw new Error('An existing exact checkout must not require transfer authority');
    });
    const setupValue = setup({
      validateGitAuxiliaryContext,
      fsImpl: { ...fs, lstat: vi.fn(async (target) => ['/repository/vendor', childDirectory, `${childDirectory}/.git`].includes(target)
        ? directoryStats
        : fs.lstat(target)) },
      spawnResponder: ({ args, options }) => {
        const command = args.join(' ');
        if (command.includes('config --blob HEAD:.gitmodules')) {
          return options.cwd === '/repository' ? { code: 0, stdout: manifest } : { code: 1 };
        }
        if (command.includes('ls-tree -rz')) return options.cwd === '/repository'
          ? { code: 0, stdout: `160000 commit ${'b'.repeat(40)}\tvendor/alpha\0` }
          : { code: 0 };
        if (command.includes('rev-parse --verify HEAD') && options.cwd === childDirectory) {
          return { code: 0, stdout: 'b'.repeat(40) };
        }
        if (command.includes('ls-files -z')) return { code: 0 };
        if (command.includes('HEAD:.lfsconfig') || command.includes('config --includes')) return { code: 1 };
        if (command.includes('lfs version')) return { code: 1 };
        return { code: 0 };
      },
    });

    const result = await setupValue.service.hydrateBoundCheckout({
      directory: '/repository', parentRemoteName: 'publish',
      repositoryAuthority: { repositoryId: 'repo_one', bindingRevision: 2, configRevision: 'config_one' },
    });

    expect(result).toMatchObject({
      status: 'succeeded', submodules: [{ path: 'vendor/alpha', status: 'succeeded' }],
    });
    expect(setupValue.calls.some((call) => call.args.includes('clone'))).toBe(false);
    expect(validateGitAuxiliaryContext).not.toHaveBeenCalled();
  });

  it('inspects already-present nested checkouts without network activity', async () => {
    const childDirectory = '/repository/vendor/alpha';
    const rootManifest = 'submodule.alpha.path\nvendor/alpha\0submodule.alpha.url\n../alpha.git\0';
    const childManifest = 'submodule.nested.path\nnested\0submodule.nested.url\n../nested.git\0';
    const directoryStats = { isDirectory: () => true, isSymbolicLink: () => false };
    const setupValue = setup({
      fsImpl: { ...fs, lstat: vi.fn(async (target) => ['/repository/vendor', childDirectory, `${childDirectory}/.git`].includes(target)
        ? directoryStats
        : fs.lstat(target)) },
      spawnResponder: ({ args, options }) => {
        const command = args.join(' ');
        if (command.includes('rev-parse --verify HEAD')) {
          return { code: 0, stdout: options.cwd === childDirectory ? 'b'.repeat(40) : SHA };
        }
        if (command.includes('config --blob HEAD:.gitmodules')) {
          return { code: 0, stdout: options.cwd === childDirectory ? childManifest : rootManifest };
        }
        if (command.includes('ls-tree -rz')) return { code: 0, stdout: options.cwd === childDirectory
          ? `160000 commit ${'c'.repeat(40)}\tnested\0`
          : `160000 commit ${'b'.repeat(40)}\tvendor/alpha\0` };
        if (command.includes('ls-files -z')) return { code: 0 };
        return { code: 1 };
      },
    });

    const result = await setupValue.service.inspectCheckoutHydration({
      directory: '/repository', parentEndpoint: ENDPOINT, parentRemoteName: 'publish',
    });

    expect(result).toEqual({
      headSha: SHA,
      requirements: [
        { kind: 'submodule', path: 'vendor/alpha/nested', endpoint: {
          displayUrl: 'https://example.com/owner/nested.git',
          fingerprint: fingerprintRemoteUrl('https://example.com/owner/nested.git'),
        } },
      ],
    });
    expect(setupValue.calls.some((call) => call.args.includes('clone') || call.args.includes('fetch'))).toBe(false);
    expect(setupValue.credentialResolver.resolve).not.toHaveBeenCalled();
  });

  describe('LFS checkout with an SSH parent and no explicit endpoint', () => {
    const SSH_PARENT = 'git@example.com:owner/repository.git';
    const LFS_ENDPOINT = 'https://example.com/owner/repository.git/info/lfs';
    const LFS_PUBLIC_ENDPOINT = { displayUrl: LFS_ENDPOINT, fingerprint: fingerprintRemoteUrl(LFS_ENDPOINT) };
    const LFS_POINTER = `version https://git-lfs.github.com/spec/v1\noid sha256:${'d'.repeat(64)}\nsize 12\n`;
    const setupCheckout = (validateGitAuxiliaryContext) => setup({
      mode: 'system',
      transport: 'ssh',
      validateGitAuxiliaryContext,
      spawnResponder: ({ args }) => {
        const command = args.join(' ');
        if (args.includes('ls-files')) return { code: 0, stdout: 'asset.bin\0' };
        if (args.includes('check-attr')) return { code: 0, stdout: 'asset.bin\0filter\0lfs\0' };
        if (args.includes('--batch-check')) return { code: 0, stdout: `${SHA} blob ${Buffer.byteLength(LFS_POINTER)}\n` };
        if (args.includes('--batch')) return { code: 0, stdout: `${SHA} blob ${Buffer.byteLength(LFS_POINTER)}\n${LFS_POINTER}\n` };
        if (command.includes('lfs version')) return { code: 0, stdout: 'git-lfs/3.0' };
        if (command.includes('config --includes')) return { code: 0, stdout: LFS_FILTER_CONFIG };
        if (command.includes('HEAD:.lfsconfig') || command.includes('HEAD:.gitmodules')) return { code: 1 };
        return { code: 0 };
      },
    });
    const lfsTransfers = (calls) => calls.filter((call) => call.args.includes('lfs') && !call.args.includes('version'));
    const hydrate = ({ service }) => service.hydrateBoundCheckout({
      directory: '/repository', parentRemoteName: 'publish',
      repositoryAuthority: { repositoryId: 'repo_one', bindingRevision: 2, configRevision: 'config_one' },
    });

    it('inspects the derived HTTPS endpoint', async () => {
      const setupValue = setupCheckout();

      const result = await setupValue.service.inspectCheckoutHydration({
        directory: '/repository', parentEndpoint: SSH_PARENT, parentRemoteName: 'publish',
      });

      expect(result).toEqual({
        headSha: SHA,
        requirements: [{ kind: 'lfs', path: '.', endpoint: LFS_PUBLIC_ENDPOINT }],
      });
      expect(lfsTransfers(setupValue.calls)).toEqual([]);
    });

    it('transfers an authorized checkout through exactly that endpoint', async () => {
      const validateGitAuxiliaryContext = vi.fn(async ({ rawEndpoint }) => ({
        endpoint: rawEndpoint, endpointFingerprint: fingerprintRemoteUrl(rawEndpoint),
        transportMode: 'system', transportRevision: 'transport_one',
      }));
      const setupValue = setupCheckout(validateGitAuxiliaryContext);

      const result = await hydrate(setupValue);

      expect(result).toMatchObject({ status: 'succeeded', lfs: [{ path: '.', status: 'succeeded', endpoint: LFS_PUBLIC_ENDPOINT }] });
      expect(validateGitAuxiliaryContext).toHaveBeenCalledWith(expect.objectContaining({
        kind: 'lfs', rawEndpoint: LFS_ENDPOINT, parentRemote: 'publish',
      }));
      expect(lfsTransfers(setupValue.calls).map((call) => call.args.slice(call.args.indexOf(`lfs.url=${LFS_ENDPOINT}`) + 1)))
        .toEqual([['lfs', 'fetch', 'publish', 'HEAD'], ['-c', 'filter.lfs.clean=git-lfs clean -- %f', 'lfs', 'checkout']]);
    });

    it.each([
      ['asks the SSH server for credentials only after a cloned submodule\'s LFS audit has started', false, ['audit-plan', 'audit-start', 'ssh', 'lfs-fetch'], 'succeeded'],
      ['contacts neither the SSH server nor the LFS endpoint when a cloned submodule\'s LFS audit cannot be written', true, ['audit-plan'], 'failed'],
    ])('%s', async (_name, auditFails, expected, status) => {
      const root = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-submodule-ssh-lfs-'));
      temporaryDirectories.push(root);
      const gitlink = 'b'.repeat(40);
      const events = [];
      let listed = false;
      const { service } = setup({
        mode: 'system',
        transport: 'ssh',
        auditStore: {
          plan: vi.fn(async (record) => {
            if (!record.id.includes(':auxiliary:')) return { status: 'planned', record };
            events.push('audit-plan');
            if (auditFails) throw new Error('audit write failed');
            return { status: 'planned', record };
          }),
          start: vi.fn(async (id) => { if (id.includes(':auxiliary:')) events.push('audit-start'); }),
          finish: vi.fn(async () => {}),
        },
        validateGitAuxiliaryContext: vi.fn(async ({ rawEndpoint }) => ({
          endpoint: rawEndpoint, endpointFingerprint: fingerprintRemoteUrl(rawEndpoint),
          transportMode: 'system', transportRevision: 'transport_one',
        })),
        spawnResponder: ({ args, options }) => {
          const command = args.join(' ');
          const inRoot = options.cwd === root;
          if (command.includes('git-lfs-authenticate')) { events.push('ssh'); return { code: 0, stdout: '{}' }; }
          if (args.includes('lfs') && args.includes('fetch')) { events.push('lfs-fetch'); return { code: 0 }; }
          if (command.includes('HEAD:.gitmodules')) return inRoot
            ? { code: 0, stdout: 'submodule.alpha.path\nvendor/alpha\0submodule.alpha.url\n../alpha.git\0' } : { code: 1 };
          if (command.includes('ls-tree -rz')) return { code: 0, stdout: inRoot ? `160000 commit ${gitlink}\tvendor/alpha\0` : '' };
          if (command.includes('rev-parse --verify HEAD')) return { code: 0, stdout: gitlink };
          if (args.includes('ls-files')) {
            listed ||= !inRoot;
            return { code: 0, stdout: inRoot ? '' : 'asset.bin\0' };
          }
          if (args.includes('check-attr')) return { code: 0, stdout: 'asset.bin\0filter\0lfs\0' };
          if (args.includes('--batch-check')) return { code: 0, stdout: listed ? `${SHA} blob ${Buffer.byteLength(LFS_POINTER)}\n` : `${gitlink} commit 240\n` };
          if (args.includes('--batch')) return { code: 0, stdout: `${SHA} blob ${Buffer.byteLength(LFS_POINTER)}\n${LFS_POINTER}\n` };
          if (command.includes('lfs version')) return { code: 0, stdout: 'git-lfs/3.0' };
          if (command.includes('config --includes')) return { code: 0, stdout: LFS_FILTER_CONFIG };
          if (command.includes('HEAD:.lfsconfig')) return { code: 1 };
          return { code: 0 };
        },
      });

      const result = await service.hydrateBoundCheckout({
        directory: root, parentRemoteName: 'publish',
        repositoryAuthority: { repositoryId: 'repo_one', bindingRevision: 2, configRevision: 'config_one' },
      });

      expect(result, JSON.stringify(result)).toMatchObject({ status, lfs: expect.arrayContaining([expect.objectContaining({ path: 'vendor/alpha', status })]) });
      expect(events).toEqual(expected);
    });

    const AUTHORIZED_ENDPOINT = 'https://lfs.example.test/owner/repository.git/info/lfs';
    const hydrateOverSsh = async (skip, { href = AUTHORIZED_ENDPOINT, namedGrant = 'system', auditFails = false } = {}) => {
      const { parent, directory, env, git } = await createLocalRepository();
      try { await git('lfs', 'version'); } catch (error) {
        if (error.code === 1 && error.stderr.includes("'lfs' is not a git command")) skip('git-lfs is not installed');
        throw error;
      }
      const content = 'SSH authenticated LFS payload\n';
      const oid = crypto.createHash('sha256').update(content).digest('hex');
      const pointer = `version https://git-lfs.github.com/spec/v1\noid sha256:${oid}\nsize ${content.length}\n`;
      const sshParent = 'ssh://git@lfs.example.test:2222/owner/repository.git';
      const token = 'Bearer ssh-lfs-session-token';
      const key = path.join(parent, 'server.key');
      const cert = path.join(parent, 'server.crt');
      await execFileAsync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
        '-subj', '/CN=lfs.example.test', '-keyout', key, '-out', cert]);
      const requests = [];
      const audited = [];
      const server = https.createServer({ key: await fs.readFile(key), cert: await fs.readFile(cert) }, (req, res) => {
        const url = `https://${req.headers.host}${req.url}`;
        requests.push({ url, authorization: req.headers.authorization });
        if (req.headers.authorization !== token) {
          res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="Git LFS"' }).end();
        } else if (req.method === 'POST' && url.endsWith('/objects/batch')) {
          res.writeHead(200, { 'Content-Type': 'application/vnd.git-lfs+json' }).end(JSON.stringify({
            transfer: 'basic',
            objects: [{ oid, size: content.length, actions: { download: {
              href: `https://lfs.example.test/objects/${oid}`, header: { Authorization: token },
            } } }],
          }));
        } else if (req.url === `/objects/${oid}`) res.end(content);
        else res.writeHead(404).end();
      });
      // Every host reaches this server, so a request to another endpoint would be recorded too.
      const proxy = http.createServer((req, res) => {
        requests.push({ url: req.url, authorization: req.headers.authorization });
        res.writeHead(404).end();
      });
      proxy.on('connect', (_request, socket) => {
        socket.on('error', () => {});
        socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        server.emit('connection', socket);
      });
      await new Promise((resolve) => proxy.listen(0, '127.0.0.1', resolve));
      try {
        const sshLog = path.join(parent, 'ssh-args.json');
        const sshScript = path.join(parent, 'fake-ssh.mjs');
        await fs.writeFile(sshScript, [
          'import fs from "node:fs";',
          `fs.writeFileSync(${JSON.stringify(sshLog)}, JSON.stringify(process.argv.slice(2)));`,
          `process.stdout.write(${JSON.stringify(JSON.stringify({ href, header: { Authorization: token } }))});`,
        ].join('\n'));
        Object.assign(env, {
          GIT_CONFIG_GLOBAL: path.join(parent, 'global.gitconfig'), GIT_TERMINAL_PROMPT: '0', NO_PROXY: '', no_proxy: '',
          GIT_SSH_COMMAND: `${JSON.stringify(process.execPath)} ${JSON.stringify(sshScript)}`,
        });
        await fs.writeFile(env.GIT_CONFIG_GLOBAL, `[http]\n\tproxy = http://127.0.0.1:${proxy.address().port}\n\tsslVerify = false\n[filter "lfs"]\n\tclean = git-lfs clean -- %f\n\tsmudge = git-lfs smudge -- %f\n\tprocess = git-lfs filter-process\n\trequired = true\n`);
        await git('remote', 'add', 'publish', sshParent);
        await fs.writeFile(path.join(directory, '.gitattributes'), '*.bin filter=lfs diff=lfs merge=lfs -text\n');
        await fs.writeFile(path.join(directory, 'asset.bin'), pointer);
        await git('add', '.');
        await git('commit', '-m', 'LFS pointer');

        const systemAuthority = (endpoint) => ({
          endpoint, endpointFingerprint: fingerprintRemoteUrl(endpoint), transportMode: 'system', transportRevision: 'transport_one',
        });
        const result = await createNetworkOperations({
          validateGitTransportContext: async () => systemAuthority(sshParent),
          validateGitAuxiliaryContext: async ({ rawEndpoint }) => {
            if (rawEndpoint === AUTHORIZED_ENDPOINT || namedGrant === 'system') return systemAuthority(rawEndpoint);
            if (namedGrant) return { ...systemAuthority(rawEndpoint), transportMode: 'managed', credentialId: 'other-account' };
            throw Object.assign(new Error('Missing grant'), { code: 'GIT_AUXILIARY_AUTHORIZATION_REQUIRED' });
          },
          auditStore: {
            plan: async (record) => {
              if (auditFails && record.id.includes(':auxiliary:')) throw new Error('audit write failed');
              audited.push({ id: record.id, endpoints: record.target.auxiliaries.map((entry) => entry.endpointFingerprint) });
              return { status: 'planned', record };
            },
            start: async (id) => { Object.assign(audited.find((record) => record.id === id), { requestsBefore: requests.length }); },
            finish: async () => {},
          },
          credentialResolver: { resolve: vi.fn() },
          inheritedEnv: env,
          runtimeIdentity: { id: 'fixture', platform: 'web' },
        }).hydrateBoundCheckout({
          directory, parentRemoteName: 'publish',
          repositoryAuthority: { repositoryId: 'repo_one', bindingRevision: 1, configRevision: 'config_one' },
        });
        return {
          result, requests, audited, token, content, pointer, oid,
          sshArgs: JSON.parse(await fs.readFile(sshLog, 'utf8')),
          asset: await fs.readFile(path.join(directory, 'asset.bin'), 'utf8'),
        };
      } finally {
        server.closeAllConnections();
        await new Promise((resolve) => proxy.close(resolve));
      }
    };
    it('hydrates an uncached object at the authorized endpoint with the credential the SSH server issues', async ({ skip }) => {
      const { result, requests, token, content, oid, sshArgs, asset } = await hydrateOverSsh(skip);

      expect(result, JSON.stringify({ result, requests })).toMatchObject({
        status: 'succeeded', lfs: [{ path: '.', status: 'succeeded', endpoint: { displayUrl: AUTHORIZED_ENDPOINT } }],
      });
      expect(sshArgs).toEqual(['-p', '2222', 'git@lfs.example.test', 'git-lfs-authenticate /owner/repository.git download']);
      expect(requests).toEqual([
        { url: `${AUTHORIZED_ENDPOINT}/objects/batch`, authorization: token },
        { url: `https://lfs.example.test/objects/${oid}`, authorization: token },
      ]);
      expect(asset).toBe(content);
    });

    it.for([
      ['on another host, as github.com does', 'https://lfs.other.test/owner/repository', 'https://lfs.other.test/owner/repository'],
      ['at another path of its own host, as bitbucket.org does', 'https://lfs.example.test/{}/{5b1c}/info/lfs', 'https://lfs.example.test/%7B%7D/%7B5b1c%7D/info/lfs'],
    ])('authorizes and audits the endpoint the SSH server names %s before sending it the token', async ([, href, endpoint], { skip }) => {
      const { result, requests, audited, token, content, oid, asset } = await hydrateOverSsh(skip, { href });

      expect(result, JSON.stringify({ result, requests })).toMatchObject({ status: 'succeeded', lfs: [{ path: '.', status: 'succeeded' }] });
      expect(audited).toEqual([
        expect.objectContaining({ endpoints: [fingerprintRemoteUrl(AUTHORIZED_ENDPOINT)], requestsBefore: 0 }),
        expect.objectContaining({ endpoints: [fingerprintRemoteUrl(endpoint)], requestsBefore: 0 }),
      ]);
      expect(requests).toEqual([
        { url: `${endpoint}/objects/batch`, authorization: token },
        { url: `https://lfs.example.test/objects/${oid}`, authorization: token },
      ]);
      expect(asset).toBe(content);
    });

    it.for([
      ['that has no grant', { href: 'https://lfs.other.test/owner/repository', namedGrant: null }],
      ['whose saved grant is another account', { href: 'https://lfs.other.test/owner/repository', namedGrant: 'managed' }],
      ['over plain HTTP', { href: 'http://lfs.other.test/owner/repository' }],
      ['over plain HTTP on its own host', { href: 'http://lfs.example.test/owner/repository.git/info/lfs' }],
    ])('sends the token nowhere when the SSH server names an endpoint %s', async ([, options], { skip }) => {
      const { result, requests, audited, token, pointer, asset } = await hydrateOverSsh(skip, options);

      expect(result).toMatchObject({ status: 'failed', lfs: [{ path: '.', status: 'failed', endpoint: { displayUrl: AUTHORIZED_ENDPOINT } }] });
      expect(audited).toHaveLength(1);
      expect(requests.length).toBeGreaterThan(0);
      expect(requests.filter(({ url, authorization }) => !url.startsWith(`${AUTHORIZED_ENDPOINT}/`) || authorization === token)).toEqual([]);
      expect(asset).toBe(pointer);
    });

    it('sends nothing when the named endpoint cannot be audited', async ({ skip }) => {
      const { result, requests, asset, pointer } = await hydrateOverSsh(skip, { href: 'https://lfs.other.test/owner/repository', auditFails: true });

      expect(result).toMatchObject({ status: 'failed' });
      expect(requests).toEqual([]);
      expect(asset).toBe(pointer);
    });

    it('starts no transfer without an auxiliary grant', async () => {
      const setupValue = setupCheckout(vi.fn(async () => {
        throw Object.assign(new Error('Missing grant'), { code: 'GIT_AUXILIARY_AUTHORIZATION_REQUIRED' });
      }));

      const result = await hydrate(setupValue);

      expect(result).toMatchObject({
        status: 'authorization-required',
        lfs: [{ path: '.', status: 'authorization-required', endpoint: LFS_PUBLIC_ENDPOINT }],
      });
      expect(lfsTransfers(setupValue.calls)).toEqual([]);
    });
  });

  describe('LFS checkout on a grant whose transport leaves out the person\'s global Git configuration', () => {
    const content = 'LFS object content\n';
    const oid = crypto.createHash('sha256').update(content).digest('hex');
    const pointer = `version https://git-lfs.github.com/spec/v1\noid sha256:${oid}\nsize ${content.length}\n`;
    const hydrateAnonymously = async (skip, { lfsInstalled }) => {
      const { parent, directory, env, git } = await createLocalRepository();
      try { await git('lfs', 'version'); } catch (error) {
        if (error.code === 1 && error.stderr.includes("'lfs' is not a git command")) skip('git-lfs is not installed');
        throw error;
      }
      // `git lfs install` puts the filter in the global configuration.
      env.GIT_CONFIG_GLOBAL = path.join(parent, 'global.gitconfig');
      await fs.writeFile(env.GIT_CONFIG_GLOBAL, lfsInstalled
        ? '[filter "lfs"]\n\tclean = git-lfs clean -- %f\n\tsmudge = git-lfs smudge -- %f\n\tprocess = git-lfs filter-process\n\trequired = true\n'
        : '');
      await fs.writeFile(path.join(directory, '.gitattributes'), '*.bin filter=lfs diff=lfs merge=lfs -text\n');
      await fs.writeFile(path.join(directory, 'asset.bin'), pointer);
      await git('add', '.');
      await git('commit', '-m', 'LFS asset');
      let fetched = false;
      const storage = path.join(directory, '.git', 'lfs', 'objects', oid.slice(0, 2), oid.slice(2, 4));
      await fs.mkdir(storage, { recursive: true });
      await fs.writeFile(path.join(storage, oid), content);
      const operations = createNetworkOperations({
        validateGitTransportContext: async () => { throw new Error('The LFS endpoint has a grant of its own'); },
        validateGitAuxiliaryContext: async ({ rawEndpoint }) => ({
          endpoint: rawEndpoint, endpointFingerprint: fingerprintRemoteUrl(rawEndpoint),
          transportMode: 'anonymous', transportRevision: 'transport_one',
        }),
        credentialResolver: { resolve: vi.fn() },
        inheritedEnv: env,
        runtimeIdentity: { id: 'fixture', platform: 'web' },
        // The object is already in local storage, so only the download is left out.
        spawnImpl: (binary, args, options) => {
          if (!(args.includes('lfs') && args.includes('fetch'))) return spawn(binary, args, options);
          fetched = true;
          return createSpawn().spawnImpl(binary, args, options);
        },
      });
      const result = await operations.hydrateBoundCheckout({
        directory, parentRemoteName: 'origin', parentEndpoint: ENDPOINT,
        repositoryAuthority: { repositoryId: 'repo_one', bindingRevision: 1, configRevision: 'config_one' },
      });
      return { result, fetched, asset: await fs.readFile(path.join(directory, 'asset.bin'), 'utf8') };
    };

    it('checks the files out with the LFS filter the person\'s Git runs', async ({ skip }) => {
      const { result, asset } = await hydrateAnonymously(skip, { lfsInstalled: true });

      expect(result, JSON.stringify(result)).toMatchObject({ status: 'succeeded', lfs: [{ path: '.', status: 'succeeded' }] });
      expect(asset).toBe(content);
    });

    // #7854: without the filter, git-lfs leaves pointers and exits 0, so setup
    // reports the missing client before any download instead of a ready checkout.
    it('stops before downloading when the person\'s Git has no LFS filter', async ({ skip }) => {
      const { result, fetched, asset } = await hydrateAnonymously(skip, { lfsInstalled: false });

      expect(result, JSON.stringify(result)).toMatchObject({
        status: 'client-missing', lfs: [{ path: '.', status: 'client-missing', error: { code: 'GIT_LFS_CLIENT_MISSING' } }],
      });
      expect(fetched).toBe(false);
      expect(asset).toBe(pointer);
    });
  });

  it('rejects a symlinked submodule parent without starting auxiliary transport', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-submodule-symlink-'));
    temporaryDirectories.push(root);
    const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-submodule-outside-'));
    temporaryDirectories.push(outside);
    await fs.symlink(outside, path.join(root, 'vendor'));
    const validateGitAuxiliaryContext = vi.fn(async () => {
      throw new Error('Symlinked checkout paths must fail before authorization');
    });
    const manifest = 'submodule.alpha.path\nvendor/alpha\0submodule.alpha.url\n../alpha.git\0';
    const setupValue = setup({
      validateGitAuxiliaryContext,
      spawnResponder: ({ args }) => {
        const command = args.join(' ');
        if (command.includes('config --blob HEAD:.gitmodules')) return { code: 0, stdout: manifest };
        if (command.includes('ls-tree -rz')) {
          return { code: 0, stdout: `160000 commit ${'b'.repeat(40)}\tvendor/alpha\0` };
        }
        if (command.includes('ls-files -z')) return { code: 0 };
        if (command.includes('rev-parse --verify HEAD')) return { code: 0, stdout: SHA };
        return { code: 1 };
      },
    });

    const result = await setupValue.service.hydrateBoundCheckout({
      directory: root, parentRemoteName: 'publish',
      repositoryAuthority: { repositoryId: 'repo_one', bindingRevision: 2, configRevision: 'config_one' },
    });

    expect(result).toMatchObject({
      status: 'invalid', submodules: [{ path: 'vendor/alpha', status: 'invalid', error: { code: 'INVALID_REQUEST' } }],
    });
    expect(validateGitAuxiliaryContext).not.toHaveBeenCalled();
    expect(setupValue.calls.some((call) => call.args.includes('clone'))).toBe(false);
  });

  it('checks local content before requiring a parent fetch authority', async () => {
    const setupValue = setup();
    const result = await setupValue.service.hydrateBoundCheckout({
      directory: '/repository',
      repositoryAuthority: { repositoryId: 'repo_one', bindingRevision: 2, configRevision: 'config_one' },
    });
    expect(result).toMatchObject({ status: 'not-needed' });
    expect(setupValue.validateGitTransportContext).not.toHaveBeenCalled();
    expect(setupValue.calls).toHaveLength(13);
    expect(setupValue.credentialResolver.resolve).not.toHaveBeenCalled();
  });

  it('does not require LFS after its only pointer is staged for deletion', async () => {
    const { directory, env, git } = await createLocalRepository();
    await fs.writeFile(path.join(directory, '.gitattributes'), '*.bin filter=lfs\n');
    await fs.writeFile(path.join(directory, 'asset.bin'), `version https://git-lfs.github.com/spec/v1\noid sha256:${'d'.repeat(64)}\nsize 12\n`);
    await git('add', '.gitattributes', 'asset.bin');
    await git('commit', '-m', 'LFS pointer');
    await git('rm', '--cached', 'asset.bin');
    const operations = createNetworkOperations({
      validateGitTransportContext: async () => { throw new Error('No LFS source should be required'); },
      credentialResolver: { resolve: async () => { throw new Error('No LFS credential should be resolved'); } },
      inheritedEnv: env,
      runtimeIdentity: { id: 'fixture', platform: 'web' },
    });

    await expect(operations.hydrateBoundCheckout({
      directory,
      repositoryAuthority: { repositoryId: 'repo_one', bindingRevision: 2, configRevision: 'config_one' },
    })).resolves.toEqual({ status: 'not-needed', submodules: [], lfs: [{ path: '.', status: 'not-needed' }] });
  });

  it('does not scan unmerged index entries as checkout files', async () => {
    const setupValue = setup({
      spawnResponder: ({ args }) => {
        const command = args.join(' ');
        if (command.includes('rev-parse --verify HEAD')) return { code: 0, stdout: SHA };
        if (command.includes('config --blob HEAD:.gitmodules')) return { code: 1 };
        if (command.includes('ls-tree -rz')) return { code: 0 };
        if (command.includes('ls-files -z')) return { code: 0, stdout: `100644 ${SHA} 2\tasset.bin\0` };
        if (command.includes('check-attr')) throw new Error('Unmerged index entry must not reach LFS discovery');
        return { code: 1 };
      },
    });

    await expect(setupValue.service.hydrateBoundCheckout({
      directory: '/repository',
      repositoryAuthority: { repositoryId: 'repo_one', bindingRevision: 2, configRevision: 'config_one' },
    })).resolves.toEqual({ status: 'not-needed', submodules: [], lfs: [{ path: '.', status: 'not-needed' }] });
  });

  it('does not scan a staged submodule that is absent from the committed manifest', async () => {
    const setupValue = setup({
      spawnResponder: ({ args }) => {
        const command = args.join(' ');
        if (command.includes('rev-parse --verify HEAD')) return { code: 0, stdout: SHA };
        if (command.includes('config --blob HEAD:.gitmodules')) return { code: 1 };
        if (command.includes('ls-tree -rz')) return { code: 0 };
        if (command.includes('ls-files -z')) return { code: 0, stdout: `160000 ${SHA} 0\tvendor/new-child\0` };
        if (command.includes('check-attr')) throw new Error('Staged gitlink must not reach LFS discovery');
        return { code: 1 };
      },
    });

    await expect(setupValue.service.hydrateBoundCheckout({
      directory: '/repository',
      repositoryAuthority: { repositoryId: 'repo_one', bindingRevision: 2, configRevision: 'config_one' },
    })).resolves.toEqual({ status: 'not-needed', submodules: [], lfs: [{ path: '.', status: 'not-needed' }] });
  });

  const invalidIndexListings = [
    `100600 ${SHA} 0\tasset.bin\0`,
    [`100644 ${SHA} 0\tasset.bin`, `100644 ${SHA} 0\tasset.bin`].map((record) => `${record}\0`).join(''),
  ];
  it.each(invalidIndexListings)('rejects invalid stage-zero index output', async (listing) => {
    const setupValue = setup({
      spawnResponder: ({ args }) => {
        const command = args.join(' ');
        if (command.includes('rev-parse --verify HEAD')) return { code: 0, stdout: SHA };
        if (command.includes('config --blob HEAD:.gitmodules')) return { code: 1 };
        if (command.includes('ls-tree -rz')) return { code: 0 };
        if (command.includes('ls-files -z')) return { code: 0, stdout: listing };
        return { code: 1 };
      },
    });

    await expect(setupValue.service.hydrateBoundCheckout({
      directory: '/repository',
      repositoryAuthority: { repositoryId: 'repo_one', bindingRevision: 2, configRevision: 'config_one' },
    })).resolves.toMatchObject({
      status: 'invalid',
      lfs: [{ path: '.', status: 'invalid', error: { code: 'INVALID_REQUEST' } }],
    });
  });

  const malformedListings = [
    ['a tracked-file listing that is not UTF-8', 'ls-files -z', Buffer.concat([Buffer.from(`100644 ${SHA} 0\tasset-`), Buffer.from([0xff]), Buffer.from('.bin\0')])],
    ['an incomplete tracked-file listing', 'ls-files -z', `100644 ${SHA} 0\tasset.bin`],
    ['a tree listing that is not UTF-8', 'ls-tree -rz', Buffer.concat([Buffer.from(`100644 blob ${SHA}\tasset-`), Buffer.from([0xff]), Buffer.from('.bin\0')])],
    ['an incomplete tree listing', 'ls-tree -rz', `100644 blob ${SHA}\tasset.bin`],
  ];
  it.each(malformedListings)('reports %s as invalid and starts no transfer', async (_label, listingCommand, listing) => {
    const validateGitAuxiliaryContext = vi.fn();
    const setupValue = setup({
      validateGitAuxiliaryContext,
      spawnResponder: ({ args }) => {
        const command = args.join(' ');
        if (command.includes(listingCommand)) return { code: 0, stdout: listing };
        if (command.includes('rev-parse --verify HEAD')) return { code: 0, stdout: SHA };
        if (command.includes('config --blob HEAD:.gitmodules')) return { code: 1 };
        if (command.includes('ls-tree -rz') || command.includes('ls-files -z')) return { code: 0 };
        if (command.includes('check-attr')) throw new Error('A malformed listing must not reach LFS discovery');
        return { code: 1 };
      },
    });

    const result = await setupValue.service.hydrateBoundCheckout({
      directory: '/repository', parentRemoteName: 'publish',
      repositoryAuthority: { repositoryId: 'repo_one', bindingRevision: 2, configRevision: 'config_one' },
    });

    expect(result).toMatchObject({ status: 'invalid' });
    expect(JSON.stringify(result)).toContain('"code":"INVALID_REQUEST"');
    expect(JSON.stringify(result)).not.toContain('TRANSPORT_FAILED');
    expect(validateGitAuxiliaryContext).not.toHaveBeenCalled();
    expect(setupValue.calls.some((call) => call.args.includes('fetch') || call.args.includes('lfs'))).toBe(false);
  });

  it('does not treat a submodule matched by an LFS attribute as an LFS file', async () => {
    const submodulePath = 'vendor/child';
    const setupValue = setup({
      spawnResponder: ({ args }) => {
        const command = args.join(' ');
        if (command.includes('rev-parse --verify HEAD')) return { code: 0, stdout: SHA };
        if (command.includes('config --blob HEAD:.gitmodules')) {
          return { code: 0, stdout: `submodule.child.path\n${submodulePath}\0submodule.child.url\n../child.git\0` };
        }
        if (command.includes('ls-tree -rz')) return { code: 0, stdout: `160000 commit ${SHA}\t${submodulePath}\0` };
        if (command.includes('ls-files -z')) return { code: 0, stdout: `${submodulePath}\0` };
        if (command.includes('check-attr')) throw new Error('Gitlink must not reach LFS attribute discovery');
        return { code: 1 };
      },
    });
    const result = await setupValue.service.hydrateBoundCheckout({
      directory: '/repository',
      repositoryAuthority: { repositoryId: 'repo_one', bindingRevision: 2, configRevision: 'config_one' },
    });

    expect(result).toMatchObject({
      status: 'invalid',
      submodules: [{ path: submodulePath, status: 'invalid', error: { code: 'SUBMODULE_SOURCE_LOCAL' } }],
      lfs: [{ path: '.', status: 'not-needed' }],
    });
    expect(setupValue.calls.some((call) => call.args.includes('check-attr'))).toBe(false);
  });

  it.each(['ordinary', 'lfs', 'submodule'])('creates a bound local HEAD worktree with truthful $0 hydration', async (kind) => {
    const { createWorktree, getWorktreeBootstrapStatus } = await import('./service.js');
    const { parent, directory, env, git } = await createLocalRepository();
    if (kind === 'lfs') {
      await fs.writeFile(path.join(directory, 'asset.bin'), `version https://git-lfs.github.com/spec/v1\noid sha256:${'d'.repeat(64)}\nsize 12\n`);
      await git('add', 'asset.bin');
      await git('commit', '-m', 'LFS pointer without attributes');
    } else if (kind === 'submodule') {
      await fs.writeFile(path.join(directory, '.gitmodules'), '[submodule "child"]\npath = vendor/child\nurl = ../child.git\n');
      await git('add', '.gitmodules');
      await git('update-index', '--add', '--cacheinfo', `160000,${await git('rev-parse', 'HEAD')},vendor/child`);
      await git('commit', '-m', 'submodule');
    }
    const validateGitTransportContext = vi.fn(async () => { throw new Error('Must not infer a parent source from a binding'); });
    const credentialResolver = { resolve: vi.fn(async () => { throw new Error('No transfer authorized'); }) };
    const calls = [];
    const operations = createNetworkOperations({
      validateGitTransportContext, credentialResolver, inheritedEnv: env,
      runtimeIdentity: { id: 'fixture', platform: 'web' },
      spawnImpl: (binary, args, options) => {
        calls.push(args);
        expect(options.env.GIT_ALLOW_PROTOCOL).toBe('');
        expect(options.env.GIT_NO_LAZY_FETCH).toBe('1');
        return spawn(binary, args, options);
      },
    });
    vi.stubEnv('XDG_DATA_HOME', parent);
    const started = performance.now();
    try {
      const created = await createWorktree(directory, {
        mode: 'new', branchName: `local-${kind}`, worktreeName: `local-${kind}`, startRef: 'HEAD',
        returnAfterDirectoryCreated: true,
      }, {
        hydrateCheckout: (input) => operations.hydrateBoundCheckout({
          ...input, repositoryAuthority: { repositoryId: 'bound-local', bindingRevision: 1, configRevision: 'local' },
        }),
      });
      await expect.poll(async () => (await getWorktreeBootstrapStatus(created.path)).status, { timeout: 10_000 })
        .toBe(kind === 'ordinary' ? 'ready' : 'failed');
      const result = await getWorktreeBootstrapStatus(created.path);
      if (kind === 'ordinary') {
        expect(result.phase).toBe('setup-ready');
        expect(await fs.readFile(path.join(created.path, 'README.md'), 'utf8')).toBe('ordinary content\n');
      } else {
        // No network remote to fetch from is not an authentication problem: say what was skipped and how to get it.
        const code = kind === 'lfs' ? 'LFS_SOURCE_LOCAL' : 'SUBMODULE_SOURCE_LOCAL';
        expect(result).toMatchObject({ status: 'failed', phase: 'directory-created', errorCode: code, error: expect.stringContaining('start the worktree from a branch whose upstream is a network remote') });
        const entries = kind === 'lfs' ? result.hydration.lfs : result.hydration.submodules;
        expect(entries).toEqual([expect.objectContaining({
          path: kind === 'lfs' ? '.' : 'vendor/child', status: 'invalid',
          error: { code, message: expect.stringContaining('only through a network remote') },
        })]);
      }
      expect(validateGitTransportContext).not.toHaveBeenCalled();
      expect(credentialResolver.resolve).not.toHaveBeenCalled();
      expect(calls.some((args) => args.includes('fetch') || args.includes('clone') || args.includes('lfs'))).toBe(false);
      console.info(JSON.stringify({ scenario: 'local-worktree-hydration', kind, commands: calls.length,
        elapsedMs: Math.round(performance.now() - started), state: result.status, transfers: 0 }));
    } finally {
      vi.unstubAllEnvs();
    }
  }, 20_000);

  it.each([
    ['nothing new on either side', false, 'skipped'],
    ['only incoming commits', true, 'succeeded'],
  ])('skips the push when the fetched branch already holds the result: %s', async (_label, incoming, pullStatus) => {
    const { directory, env, git } = await createLocalRepository();
    let remoteHead = await git('rev-parse', 'HEAD');
    if (incoming) {
      await git('checkout', '-b', 'incoming');
      await fs.writeFile(path.join(directory, 'incoming.txt'), 'incoming\n');
      await git('add', '.');
      await git('commit', '-m', 'incoming');
      remoteHead = await git('rev-parse', 'HEAD');
      await git('checkout', 'published');
    }
    const calls = [];
    const operations = createNetworkOperations({
      validateGitTransportContext: async () => ({ endpoint: ENDPOINT, endpointFingerprint: fingerprintRemoteUrl(ENDPOINT),
        transportMode: 'system', transportRevision: 'one' }),
      credentialResolver: { resolve: async () => { throw new Error('system transport needs no credential'); } },
      credentialBroker: { start: vi.fn(async () => {}), issue: vi.fn(), revoke: vi.fn() },
      inheritedEnv: env,
      runtimeIdentity: { id: 'fixture', platform: 'web' },
      spawnImpl: (binary, args, options) => {
        calls.push(args);
        // The fetch writes what the remote holds; nothing else leaves the machine.
        const transfer = args.indexOf('fetch');
        if (transfer >= 0) return spawn(binary, [...args.slice(0, transfer), 'update-ref', args.at(-1).split(':')[1], remoteHead], options);
        return spawn(binary, args, options);
      },
    });
    const remote = { name: 'origin', endpoint: { displayUrl: ENDPOINT, fingerprint: fingerprintRemoteUrl(ENDPOINT) } };
    const plan = await operations.plan(syncRequest({
      directory,
      fetch: { remote, sourceRef: 'refs/heads/published', destinationRef: 'refs/remotes/origin/published', transportMode: 'system' },
      push: { remote, sourceRef: 'refs/heads/published', destinationRef: 'refs/heads/published', transportMode: 'system' },
    }));
    const result = await operations.execute(plan.operationId);

    expect(result, JSON.stringify(result)).toMatchObject({ state: 'succeeded', stepResults: [
      { step: 'fetch', status: 'succeeded' }, { step: 'pull', status: pullStatus }, { step: 'push', status: 'skipped' },
    ] });
    expect(await git('rev-parse', 'HEAD')).toBe(remoteHead);
    expect(calls.some((args) => args.includes('push'))).toBe(false);
  });

  it.each(['smudge', 'process'])('prevents managed sync %s filters and hooks from contacting a network listener', async (filter) => {
    const { parent, directory, env, git } = await createLocalRepository();
    await git('checkout', '-b', 'incoming');
    await fs.writeFile(path.join(directory, '.gitattributes'), '*.bin filter=custom\n');
    await fs.writeFile(path.join(directory, 'asset.bin'), 'incoming content\n');
    await git('add', '.');
    await git('commit', '-m', 'incoming');
    const incomingSha = await git('rev-parse', 'HEAD');
    await git('checkout', 'published');
    await fs.writeFile(path.join(directory, 'local.txt'), 'keep local commit\n');
    await git('add', '.');
    await git('commit', '-m', 'local');
    const oldHead = await git('rev-parse', 'HEAD');
    const requests = [];
    const server = http.createServer((req, res) => { requests.push(req.url); res.end('ok'); });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const executable = path.join(parent, 'network-filter.cjs');
    const marker = path.join(parent, 'executed');
    await fs.writeFile(executable, `require('node:fs').appendFileSync(${JSON.stringify(marker)}, 'executed'); require('node:http').get('http://127.0.0.1:${server.address().port}/attempt', r => r.resume());\n`);
    const command = `${JSON.stringify(process.execPath)} ${JSON.stringify(executable)}`;
    const include = path.join(parent, 'filters.config');
    await fs.writeFile(include, `[filter "custom"]\n${filter} = ${JSON.stringify(command)}\nclean = ${JSON.stringify(command)}\nrequired = true\n`);
    await git('config', 'include.path', include);
    await git('config', 'submodule.recurse', 'true');
    for (const hook of ['post-merge', 'pre-merge-commit', 'reference-transaction']) {
      await fs.writeFile(path.join(directory, '.git', 'hooks', hook), `#!/bin/sh\n${command}\n`, { mode: 0o700 });
    }
    const calls = [];
    const credentialBroker = {
      start: vi.fn(async () => {}), issue: vi.fn(() => ({ gitConfigArgs: [], revoke: vi.fn() })), revoke: vi.fn(),
    };
    const operations = createNetworkOperations({
      validateGitTransportContext: async () => ({ endpoint: ENDPOINT, endpointFingerprint: fingerprintRemoteUrl(ENDPOINT),
        transportMode: 'managed', transportRevision: 'one', credentialId: 'selected' }),
      credentialResolver: { resolve: async () => ({ transport: 'https', username: 'fixture', password: 'fixture' }) },
      credentialBroker, inheritedEnv: { ...env, GIT_ASKPASS: executable, SSH_AUTH_SOCK: '/ambient-agent' },
      runtimeIdentity: { id: 'fixture', platform: 'web' },
      spawnImpl: (binary, args, options) => {
        calls.push({ args, options });
        // Transfers use locally seeded objects; integration and discovery run real Git unchanged.
        const transfer = args.findIndex((arg) => arg === 'fetch' || arg === 'push');
        if (transfer >= 0) {
          const replacement = args[transfer] === 'fetch'
            ? ['update-ref', args.at(-1).split(':')[1], incomingSha] : ['rev-parse', 'HEAD'];
          return spawn(binary, [...args.slice(0, transfer), ...replacement], options);
        }
        return spawn(binary, args, options);
      },
    });
    try {
      const plan = await operations.plan(syncRequest({ directory }));
      const started = performance.now();
      const result = await operations.execute(plan.operationId);
      expect(result, JSON.stringify(result)).toMatchObject({ state: 'succeeded', stepResults: [
        { step: 'fetch', status: 'succeeded' }, { step: 'pull', status: 'succeeded' }, { step: 'push', status: 'succeeded' },
      ] });
      // Local work is replayed on the incoming commit: linear history, no merge commit.
      await git('merge-base', '--is-ancestor', incomingSha, 'HEAD');
      expect(await git('rev-list', '--merges', `${oldHead}..HEAD`)).toBe('');
      expect(await fs.readFile(path.join(directory, 'asset.bin'), 'utf8')).toBe('incoming content\n');
      const merge = calls.find((call) => call.args.includes('rebase'));
      expect(merge.options.env).toMatchObject({ GIT_ALLOW_PROTOCOL: '', GIT_NO_LAZY_FETCH: '1', GIT_NO_REPLACE_OBJECTS: '1' });
      expect(merge.options.env.GIT_ASKPASS).toBeUndefined();
      expect(merge.options.env.SSH_AUTH_SOCK).toBeUndefined();
      expect(merge.args).toEqual(expect.arrayContaining([`filter.custom.${filter}=`, 'filter.custom.clean=', 'filter.custom.required=false', 'submodule.recurse=false']));
      expect(calls.find((call) => call.args.includes('push')).args.at(-1)).toBe(`${await git('rev-parse', 'HEAD')}:refs/heads/published`);
      expect(requests).toEqual([]);
      await expect(fs.stat(marker)).rejects.toMatchObject({ code: 'ENOENT' });
      console.info(JSON.stringify({ scenario: 'managed-sync-local-boundary', filter, commands: calls.length,
        elapsedMs: Math.round(performance.now() - started), unauthorizedRequests: requests.length }));
      // Prove the configured executable can reach the listener when invoked without the boundary.
      await execFileAsync(process.execPath, [executable]);
      expect(requests).toEqual(['/attempt']);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  }, 20_000);

  it('preserves timeout separately from cancellation in hydration results', async () => {
    const setupValue = setup({ timeoutMs: 0 });
    const result = await setupValue.service.hydrateBoundCheckout({
      directory: '/repository', parentRemoteName: 'publish',
      repositoryAuthority: { repositoryId: 'repo_one', bindingRevision: 2, configRevision: 'config_one' },
    });
    expect(result).toMatchObject({
      status: 'cancelled',
      lfs: [{ status: 'cancelled', error: { code: 'TIMEOUT' } }],
    });
  });

  it('blocks hydration before fetching when git-lfs runs but its filter is not installed', async ({ skip }) => {
    const { parent, directory, env, git } = await createLocalRepository();
    env.GIT_CONFIG_GLOBAL = path.join(parent, 'global.gitconfig');
    env.LC_ALL = 'C';
    try {
      await git('lfs', 'version');
    } catch (error) {
      if (error.code === 1 && error.stderr.includes("'lfs' is not a git command")) skip('git-lfs is not installed');
      throw error;
    }
    const clean = execFileAsync('git', ['lfs', 'clean', '--', 'asset.bin'], { cwd: directory, env });
    clean.child.stdin.end('hydrated LFS content\n');
    await fs.writeFile(path.join(directory, 'asset.bin'), (await clean).stdout);
    const endpoint = 'https://localhost:9/lfs-fixture.git';
    await git('remote', 'add', 'origin', endpoint);
    await fs.writeFile(path.join(directory, '.gitattributes'), '*.bin filter=lfs diff=lfs merge=lfs -text\n');
    await git('add', '.');
    await git('commit', '-m', 'LFS asset');

    const systemAuthority = (remote) => ({
      endpoint: remote, endpointFingerprint: fingerprintRemoteUrl(remote), transportMode: 'system', transportRevision: 'one',
    });
    const spawnGit = vi.fn(spawn);
    const result = await createNetworkOperations({
      validateGitTransportContext: async () => systemAuthority(endpoint),
      validateGitAuxiliaryContext: async ({ rawEndpoint }) => systemAuthority(rawEndpoint),
      credentialResolver: { resolve: vi.fn() },
      inheritedEnv: env,
      runtimeIdentity: { id: 'fixture', platform: 'web' },
      spawnImpl: spawnGit,
    }).hydrateBoundCheckout({
      directory, parentRemoteName: 'origin',
      repositoryAuthority: { repositoryId: 'repo_one', bindingRevision: 2, configRevision: 'config_one' },
    });

    expect(result).toMatchObject({
      status: 'client-missing',
      lfs: [{ path: '.', status: 'client-missing', error: { code: 'GIT_LFS_CLIENT_MISSING' } }],
    });
    expect(spawnGit.mock.calls.some(([, args]) => args.includes('lfs') && args.includes('fetch'))).toBe(false);
  });

  // Past the old 256-record ceiling too: a repository of thousands of LFS
  // files reaches the same client check instead of a discovery failure.
  it.each([1, 3_000])('returns the stable missing git-lfs result for %i LFS files without starting an LFS transfer', async (count) => {
    const pointer = `version https://git-lfs.github.com/spec/v1\noid sha256:${'d'.repeat(64)}\nsize 12\n`;
    const files = Array.from({ length: count }, (_, index) => `assets/asset-${index}.bin`);
    const lfsUrl = `${ENDPOINT}/info/lfs`;
    const batch = (child, separator) => child.stdin.read().toString().slice(0, -1).split(separator);
    const setupValue = setup({
      spawnResponder: ({ args }) => {
        const command = args.join(' ');
        if (command.includes('rev-parse --verify HEAD')) return { code: 0, stdout: SHA };
        if (command.includes('config --blob HEAD:.gitmodules')) return { code: 1 };
        if (command.includes('ls-tree -rz')) return { code: 0 };
        if (command.includes('ls-files -z')) return { code: 0, stdout: `${files.join('\0')}\0` };
        if (command.includes('check-attr')) return { onSpawn: ({ child }) => {
          child.stdout.write(batch(child, '\0').map((file) => `${file}\0filter\0lfs\0`).join(''));
        } };
        if (command.includes('cat-file --batch-check')) return { onSpawn: ({ child }) => {
          child.stdout.write(batch(child, '\n').map(() => `${SHA} blob ${Buffer.byteLength(pointer)}\n`).join(''));
        } };
        if (command.includes('cat-file --batch')) return { onSpawn: ({ child }) => {
          child.stdout.write(batch(child, '\n').map(() => `${SHA} blob ${Buffer.byteLength(pointer)}\n${pointer}\n`).join(''));
        } };
        if (command.includes('HEAD:.lfsconfig')) return { code: 1 };
        if (command.includes('config --includes')) return { code: 0, stdout: LFS_FILTER_CONFIG };
        if (command.includes('lfs version')) return { code: 1, stderr: 'git-lfs is not installed at /private/bin' };
        return { code: 0 };
      },
    });

    const result = await setupValue.service.hydrateBoundCheckout({
      directory: '/repository', parentRemoteName: 'publish',
      repositoryAuthority: { repositoryId: 'repo_one', bindingRevision: 2, configRevision: 'config_one' },
    });

    expect(result).toEqual({
      status: 'client-missing',
      submodules: [],
      lfs: [{
        path: '.', status: 'client-missing',
        endpoint: { displayUrl: lfsUrl, fingerprint: fingerprintRemoteUrl(lfsUrl) },
        error: { code: 'GIT_LFS_CLIENT_MISSING', message: 'Install Git LFS on the server if needed, then run git lfs install and retry.' },
      }],
    });
    expect(setupValue.calls.some((call) => call.args.includes('fetch') && call.args.includes('lfs'))).toBe(false);
    expect(JSON.stringify(result)).not.toContain('/private/bin');
  });

  it('streams a tracked-file listing beyond the former discovery limit', async () => {
    const pathLength = 100_000;
    const files = Array.from({ length: 170 }, (_, index) => `assets/${String(index).padStart(3, '0')}-${'a'.repeat(pathLength - 11)}`);
    const listing = Buffer.from(files.map((file) => `100644 ${SHA} 0\t${file}\0`).join(''));
    expect(listing.length).toBeGreaterThan(LFS_DISCOVERY_LIMITS.maxFilesBytes);
    const batch = (child, separator) => child.stdin.read().toString().slice(0, -1).split(separator);
    const setupValue = setup({
      spawnResponder: ({ args }) => {
        const command = args.join(' ');
        if (command.includes('rev-parse --verify HEAD')) return { code: 0, stdout: SHA };
        if (command.includes('config --blob HEAD:.gitmodules')) return { code: 1 };
        if (command.includes('ls-files -z')) return { onSpawn: ({ child }) => {
          for (let offset = 0; offset < listing.length; offset += 64 * 1024) {
            child.stdout.write(listing.subarray(offset, offset + 64 * 1024));
          }
        } };
        if (command.includes('ls-tree -rz')) return { code: 0 };
        if (command.includes('check-attr')) return { onSpawn: ({ child }) => {
          child.stdout.write(batch(child, '\0').map((file) => `${file}\0filter\0unspecified\0`).join(''));
        } };
        if (command.includes('cat-file --batch-check')) return { onSpawn: ({ child }) => {
          child.stdout.write(batch(child, '\n').map(() => `${SHA} blob 8\n`).join(''));
        } };
        if (command.includes('cat-file --batch')) return { onSpawn: ({ child }) => {
          child.stdout.write(batch(child, '\n').map(() => `${SHA} blob 8\nordinary\n`).join(''));
        } };
        return { code: 1 };
      },
    });
    const result = await setupValue.service.hydrateBoundCheckout({
      directory: '/repository', parentRemoteName: 'publish',
      repositoryAuthority: { repositoryId: 'repo_one', bindingRevision: 2, configRevision: 'config_one' },
    });

    expect(result).toEqual({ status: 'not-needed', submodules: [], lfs: [{ path: '.', status: 'not-needed' }] });
    const filesPerBatch = Math.floor(LFS_DISCOVERY_LIMITS.maxBatchBytes / (pathLength + 32));
    expect(setupValue.calls.filter((call) => call.args.includes('check-attr')))
      .toHaveLength(3 * Math.ceil(files.length / filesPerBatch));
  }, 30_000);

  it('rejects an incomplete attribute response instead of reporting not-needed', async () => {
    const files = Array.from({ length: 257 }, (_, index) => `asset-${index}.bin`);
    const setupValue = setup({
      spawnResponder: ({ args }) => {
        const command = args.join(' ');
        if (command.includes('config --blob HEAD:.gitmodules')) return { code: 1 };
        if (command.includes('ls-tree -rz')) return { code: 0 };
        if (command.includes('ls-files -z')) return { code: 0, stdout: `${files.join('\0')}\0` };
        if (command.includes('check-attr')) {
          return { code: 0, stdout: files.map((file) => `${file}\0filter\0unspecified\0`).join('') };
        }
        if (command.includes('show HEAD:')) return { code: 0, stdout: 'ordinary content' };
        if (command.includes('HEAD:.lfsconfig') || command.includes('config --includes')) return { code: 1 };
        if (command.includes('lfs version')) return { code: 1 };
        return { code: 0 };
      },
    });

    const result = await setupValue.service.hydrateBoundCheckout({
      directory: '/repository', parentRemoteName: 'publish',
      repositoryAuthority: { repositoryId: 'repo_one', bindingRevision: 2, configRevision: 'config_one' },
    });
    expect(result).toMatchObject({
      status: 'invalid',
      lfs: [{ path: '.', status: 'invalid', error: { code: 'INVALID_REQUEST' } }],
    });
  });

  it.each([
    { count: 257 }, { count: 1_025 }, { count: 4_100, nameLength: 150 },
    { count: 1_026, mixed: true }, { count: 1_026, mixed: true, latePointer: true },
  ])('clones a regular repository at scale $count, mixed=$mixed, pointer=$latePointer', async ({ count, mixed, latePointer, nameLength = 0 }) => {
    const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-lfs-scale-'));
    temporaryDirectories.push(parent);
    const source = path.join(parent, 'source');
    const destination = path.join(parent, 'checkout');
    const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_LFS_SKIP_SMUDGE: '1' };
    await execFileAsync('git', ['init', source], { env });
    // A local clone copies loose objects directly. Keep automatic maintenance
    // from repacking the fixture concurrently after add or commit returns.
    await execFileAsync('git', ['config', 'maintenance.auto', 'false'], { cwd: source, env });
    for (let offset = 0; offset < count; offset += 128) {
      await Promise.all(Array.from({ length: Math.min(128, count - offset) }, (_, index) => {
        const number = offset + index;
        const content = latePointer && number === count - 1
          ? `version https://git-lfs.github.com/spec/v1\noid sha256:${'d'.repeat(64)}\nsize 12\n`
          : mixed && number % 3 === 0 ? Buffer.from([0, 255, 254, 10, 0])
            : mixed && number % 3 === 1 ? Buffer.alloc(32 * 1024, 120) : `ordinary ${number}\n`;
        return fs.writeFile(path.join(source, `file-${String(number).padStart(5, '0')}${'x'.repeat(nameLength)}.txt`), content);
      }));
    }
    await execFileAsync('git', ['add', '.'], { cwd: source, env });
    await execFileAsync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid',
      '-c', 'commit.gpgsign=false', '-c', 'gc.auto=0', 'commit', '-m', 'fixture'], { cwd: source, env });
    const calls = [];
    const service = createNetworkOperations({
      validateGitTransportContext: async () => { throw new Error('clone must not resolve a parent binding'); },
      credentialResolver: { resolve: async () => { throw new Error('regular clone must not resolve LFS credentials'); } },
      bindClonedRepository: async () => {},
      runtimeIdentity: { id: 'fixture', platform: 'web' },
      inheritedEnv: env,
      spawnImpl: (binary, args, options) => {
        calls.push(args);
        if (args.includes('cat-file')) {
          expect(options.shell).toBe(false);
          expect(options.env).toMatchObject({ GIT_NO_LAZY_FETCH: '1', GIT_NO_REPLACE_OBJECTS: '1' });
          expect(args).not.toContain('--filters');
          expect(args).not.toContain('--textconv');
        }
        // Only the fixture transport substitutes the disposable local source for HTTPS.
        return spawn(binary, args.map((arg) => arg === ENDPOINT ? source : arg), options);
      },
    });
    const plan = await service.plan({ operation: 'clone', remoteUrl: ENDPOINT, destinationPath: destination, transportMode: 'system', unverifiedConfirmed: true });
    const started = performance.now();
    const result = await service.execute(plan.operationId);
    console.info(JSON.stringify({ scenario: 'lfs-clone-scale', count, mixed, latePointer, state: result.state,
      elapsedMs: Math.round(performance.now() - started), commands: calls.length,
      shows: calls.filter((args) => args.includes('show')).length,
      batches: calls.filter((args) => args.includes('cat-file')).length }));
    if (latePointer) {
      expect(result.state).toBe('partial');
      expect(result.completedSteps).toContain('checked-out');
      expect(['client-missing', 'authorization-required']).toContain(result.hydration.status);
      await expect(fs.stat(destination)).resolves.toBeDefined();
    } else {
      expect(result.error).toBeUndefined();
      expect(result).toMatchObject({ state: 'succeeded', hydration: { status: 'not-needed' } });
      expect((await fs.readdir(destination)).filter((name) => name !== '.git')).toHaveLength(count);
    }
    expect(calls.filter((args) => args.includes('show'))).toHaveLength(0);
    expect(calls.length).toBeLessThanOrEqual(3 * Math.ceil(count / LFS_DISCOVERY_LIMITS.fileBatchSize) + 12);
  }, 90_000);

  it.each(['CANCELLED', 'CANCELLED_ACTIVE', 'TIMEOUT', 'overflow'])('stops LFS discovery across batches on %s without publication', async (interruption) => {
    const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-lfs-interruption-'));
    temporaryDirectories.push(parent);
    const destination = path.join(parent, 'checkout');
    // Enough files for three discovery batches, so the interruption lands between them.
    const files = Array.from({ length: 2 * LFS_DISCOVERY_LIMITS.fileBatchSize + 1 }, (_, index) => `file-${index}`);
    const content = 'ordinary';
    let metadataBatches = 0;
    let plan;
    if (interruption === 'TIMEOUT') vi.useFakeTimers();
    const operation = setup({
      timeoutMs: 10_000,
      spawnResponder: ({ args }) => {
        if (args.includes('ls-files')) return { stdout: `${files.join('\0')}\0` };
        if (args.includes('check-attr')) return { onSpawn: ({ child }) => {
          const batch = child.stdin.read().toString().slice(0, -1).split('\0');
          child.stdout.write(batch.map((file) => `${file}\0filter\0unspecified\0`).join(''));
        } };
        if (args.includes('--batch-check')) return { onSpawn: ({ child }) => {
          metadataBatches += 1;
          const batch = child.stdin.read().toString().trim().split('\n');
          child.stdout.write(batch.map(() => `${SHA} blob ${content.length}\n`).join(''));
        } };
        if (args.includes('--batch')) return { onSpawn: ({ child }) => {
          const batch = child.stdin.read().toString().trim().split('\n');
          child.stdout.write(batch.map(() => `${SHA} blob ${content.length}\n${content}\n`).join(''));
          if (metadataBatches !== 2) return;
          if (interruption === 'overflow') child.stdout.write(Buffer.alloc(256 * 1024));
          else if (interruption === 'TIMEOUT') vi.setSystemTime(Date.now() + 10_001);
          else if (interruption === 'CANCELLED_ACTIVE') operation.service.cancel(plan.operationId);
          else child.once('close', () => operation.service.cancel(plan.operationId));
        } };
        return { code: 0 };
      },
    });
    plan = await operation.service.plan({ operation: 'clone', remoteUrl: ENDPOINT, destinationPath: destination, transportMode: 'system', unverifiedConfirmed: true });
    const result = await operation.service.execute(plan.operationId);
    expect(result).toMatchObject(interruption === 'overflow'
      ? {
        state: 'partial', error: { code: 'CHECKOUT_TOO_LARGE' },
        hydration: { status: 'invalid', lfs: [{ status: 'invalid', error: { code: 'CHECKOUT_TOO_LARGE' } }] },
      }
      : { state: 'cancelled', error: { code: interruption.startsWith('CANCELLED') ? 'CANCELLED' : interruption }, hydration: { status: 'cancelled' } });
    expect(metadataBatches).toBe(2);
    expect(operation.calls.filter((call) => call.args.includes('cat-file'))).toHaveLength(4);
    expect(operation.calls.some((call) => call.args.includes('lfs'))).toBe(false);
    if (interruption === 'overflow' || interruption === 'CANCELLED_ACTIVE') {
      expect(operation.children.at(-1).kill).toHaveBeenCalled();
    }
    if (interruption === 'overflow') await expect(fs.stat(destination)).resolves.toBeDefined();
    else await expect(fs.stat(destination)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('uses a separate HTTPS grant for LFS when the Git parent uses SSH', async () => {
    const lfsEndpoint = 'https://media.example.net/owner/repository.git/info/lfs';
    const pointer = `version https://git-lfs.github.com/spec/v1\noid sha256:${'e'.repeat(64)}\nsize 12\n`;
    const validateGitAuxiliaryContext = vi.fn(async ({ kind, rawEndpoint }) => ({
      endpoint: rawEndpoint,
      endpointFingerprint: fingerprintRemoteUrl(rawEndpoint),
      transportMode: 'managed',
      credentialId: kind === 'lfs' ? 'lfs-https-credential' : 'unexpected-credential',
      transportRevision: 'transport_one',
    }));
    const setupValue = setup({
      transport: 'ssh',
      validateGitAuxiliaryContext,
      spawnResponder: ({ args }) => {
        const command = args.join(' ');
        if (command.includes('config --blob HEAD:.gitmodules')) return { code: 1 };
        if (command.includes('ls-tree -rz')) return { code: 0 };
        if (command.includes('ls-files -z')) return { code: 0, stdout: 'asset.bin\0' };
        if (command.includes('check-attr')) return { code: 0, stdout: 'asset.bin\0filter\0lfs\0' };
        if (command.includes('cat-file --batch-check')) return { code: 0, stdout: `${SHA} blob ${Buffer.byteLength(pointer)}\n` };
        if (command.includes('cat-file --batch')) return { code: 0, stdout: `${SHA} blob ${Buffer.byteLength(pointer)}\n${pointer}\n` };
        if (command.includes('HEAD:.lfsconfig')) return { code: 0, stdout: `lfs.url\n${lfsEndpoint}\0` };
        if (command.includes('config --includes')) return { code: 0, stdout: LFS_FILTER_CONFIG };
        if (command.includes('lfs version')) return { code: 0, stdout: 'git-lfs/3.0' };
        return { code: 0 };
      },
    });
    setupValue.credentialResolver.resolve.mockImplementation(async ({ mode: requestedMode, credentialId }) => {
      if (requestedMode === 'system') return { mode: 'system' };
      if (credentialId !== 'lfs-https-credential') throw new Error('parent credential must not be reused');
      return {
        mode: 'managed', transport: 'https', username: 'oauth2', password: 'lfs-secret',
        actor: { provider: 'gitlab', instance: 'https://media.example.net', accountId: 'lfs-account', login: null },
        allowedEndpoint: { protocol: 'https', host: 'media.example.net', port: 443, path: 'owner/repository.git/info/lfs' },
      };
    });

    const result = await setupValue.service.hydrateBoundCheckout({
      directory: '/repository', parentRemoteName: 'origin',
      repositoryAuthority: { repositoryId: 'repo_one', bindingRevision: 2, configRevision: 'config_one' },
    });

    expect(result).toMatchObject({
      status: 'succeeded',
      lfs: [{ path: '.', status: 'succeeded', endpoint: { displayUrl: lfsEndpoint } }],
    });
    expect(validateGitAuxiliaryContext).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'lfs', rawEndpoint: lfsEndpoint,
    }));
    expect(setupValue.credentialResolver.resolve).toHaveBeenCalledWith(expect.objectContaining({
      credentialId: 'lfs-https-credential',
      endpoint: { protocol: 'https', host: 'media.example.net', port: 443, path: 'owner/repository.git/info/lfs' },
    }));
    expect(setupValue.credentialBroker.issue).toHaveBeenCalledWith(expect.objectContaining({
      endpointAliases: [{ protocol: 'https', host: 'media.example.net', port: 443, path: 'owner/repository.git' }],
    }));
    const lfsFetch = setupValue.calls.find((call) => call.args.includes('lfs') && call.args.includes('fetch'));
    expect(lfsFetch.args).toEqual(expect.arrayContaining([`lfs.url=${lfsEndpoint}`, 'origin', 'HEAD']));
    expect(lfsFetch.options.env.OPENCHAMBER_GIT_SSH_KEY).toBeUndefined();
  });

  it.each([
    ['derived from the remote, also answers for the remote without .git', undefined, ['owner/repository.git', 'owner/repository']],
    ['configured in .lfsconfig, answers only for its own repository path', 'https://example.com/owner/repository.git/info/lfs', ['owner/repository.git']],
  ])('leases a private LFS endpoint of an HTTPS remote without .git that is %s', async (_name, configuredEndpoint, aliasPaths) => {
    const remote = 'https://example.com/owner/repository';
    const lfsEndpoint = 'https://example.com/owner/repository.git/info/lfs';
    const pointer = `version https://git-lfs.github.com/spec/v1\noid sha256:${'e'.repeat(64)}\nsize 12\n`;
    const validateGitAuxiliaryContext = vi.fn(async ({ rawEndpoint }) => ({
      endpoint: rawEndpoint, endpointFingerprint: fingerprintRemoteUrl(rawEndpoint),
      transportMode: 'managed', credentialId: 'lfs-https-credential', transportRevision: 'transport_one',
    }));
    const setupValue = setup({
      validateGitAuxiliaryContext,
      authorityFor: (_input, authority) => ({ ...authority, endpoint: remote, endpointFingerprint: fingerprintRemoteUrl(remote) }),
      spawnResponder: ({ args }) => {
        const command = args.join(' ');
        if (command.includes('config --blob HEAD:.gitmodules')) return { code: 1 };
        if (command.includes('ls-tree -rz')) return { code: 0 };
        if (command.includes('ls-files -z')) return { code: 0, stdout: 'asset.bin\0' };
        if (command.includes('check-attr')) return { code: 0, stdout: 'asset.bin\0filter\0lfs\0' };
        if (command.includes('cat-file --batch-check')) return { code: 0, stdout: `${SHA} blob ${Buffer.byteLength(pointer)}\n` };
        if (command.includes('cat-file --batch')) return { code: 0, stdout: `${SHA} blob ${Buffer.byteLength(pointer)}\n${pointer}\n` };
        if (command.includes('HEAD:.lfsconfig')) return configuredEndpoint ? { code: 0, stdout: `lfs.url\n${configuredEndpoint}\0` } : { code: 1 };
        if (command.includes('config --includes')) return { code: 0, stdout: LFS_FILTER_CONFIG };
        if (command.includes('lfs version')) return { code: 0, stdout: 'git-lfs/3.0' };
        return { code: 0 };
      },
    });
    setupValue.credentialResolver.resolve.mockImplementation(async ({ mode: requestedMode }) => requestedMode === 'system' ? { mode: 'system' } : {
      mode: 'managed', transport: 'https', username: 'oauth2', password: 'lfs-secret',
      actor: { provider: 'gitlab', instance: 'https://example.com', accountId: 'lfs-account', login: null },
      allowedEndpoint: { protocol: 'https', host: 'example.com', port: 443, path: 'owner/repository.git/info/lfs' },
    });

    const result = await setupValue.service.hydrateBoundCheckout({
      directory: '/repository', parentRemoteName: 'origin',
      repositoryAuthority: { repositoryId: 'repo_one', bindingRevision: 2, configRevision: 'config_one' },
    });

    expect(result).toMatchObject({ status: 'succeeded', lfs: [{ status: 'succeeded', endpoint: { displayUrl: lfsEndpoint } }] });
    expect(setupValue.credentialBroker.issue).toHaveBeenCalledWith(expect.objectContaining({
      endpointAliases: aliasPaths.map((path) => ({ protocol: 'https', host: 'example.com', port: 443, path })),
    }));
    // Planning and every execution check tell the grant lookup which remote, if any, the endpoint came from.
    expect(validateGitAuxiliaryContext.mock.calls.length).toBeGreaterThan(1);
    for (const [input] of validateGitAuxiliaryContext.mock.calls) expect(input.derivedFromRemote).toBe(configuredEndpoint ? undefined : remote);
    const editorTarget = await setupValue.service.inspectCheckoutAuxiliary({
      directory: '/repository', parentEndpoint: remote, parentRemoteName: 'origin', kind: 'lfs', path: '.',
    });
    expect(editorTarget).toEqual({
      kind: 'lfs', path: '.', endpoint: { displayUrl: lfsEndpoint, fingerprint: fingerprintRemoteUrl(lfsEndpoint) }, rawEndpoint: lfsEndpoint,
      derivedFromRemote: configuredEndpoint ? undefined : remote,
    });
  });

  it('rejects an effective transport config change between planning and execution before spawning', async () => {
    const setupValue = setup();
    const plan = await setupValue.service.plan(request('fetch'));
    setupValue.validateGitTransportContext.mockResolvedValueOnce({
      ...setupValue.authority,
      transportRevision: 'transport_changed',
    });

    const result = await setupValue.service.execute(plan.operationId);
    expect(result).toMatchObject({
      state: 'conflicted', error: { code: 'REMOTE_CHANGED', message: 'Git remote or transport binding changed' },
    });
    expect(JSON.stringify(result)).not.toContain('transport_changed');
    expect(setupValue.calls).toHaveLength(0);
  });

  it('joins duplicate execute calls and reports an interrupted push as outcome unknown', async () => {
    const setupValue = setup({ spawnResults: [{ manual: true }] });
    const plan = await setupValue.service.plan(request());
    const first = setupValue.service.execute(plan.operationId);
    const second = setupValue.service.execute(plan.operationId);
    expect(second).toBe(first);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(setupValue.calls).toHaveLength(2);
    expect(setupValue.service.cancel(plan.operationId).state).toBe('running');
    await expect(first).resolves.toMatchObject({ state: 'outcome-unknown', error: { code: 'OUTCOME_UNKNOWN' } });
    expect(setupValue.calls.find((call) => call.args.includes('push')).child.kill).toHaveBeenCalled();
    expect(setupValue.credentialBroker.revoke).toHaveBeenCalledWith(plan.operationId);
  });

  it('reports a push cancelled before child attachment as cancelled', async () => {
    const setupValue = setup({ spawnResults: [{ manual: true }] });
    const plan = await setupValue.service.plan(request());
    const running = setupValue.service.execute(plan.operationId);
    setupValue.service.cancel(plan.operationId);

    await expect(running).resolves.toMatchObject({ state: 'cancelled', error: { code: 'CANCELLED' } });
    expect(setupValue.calls).toHaveLength(0);
  });

  it('reports a confirmed fetch timeout as cancelled with TIMEOUT', async () => {
    const setupValue = setup({ spawnResults: [{ manual: true }], timeoutMs: 1 });
    const plan = await setupValue.service.plan(request('fetch'));
    await expect(setupValue.service.execute(plan.operationId)).resolves.toMatchObject({
      state: 'cancelled', error: { code: 'TIMEOUT' },
    });
  });

  it('applies the operation deadline while authority validation is pending', async () => {
    let releaseAuthority;
    const authorityPending = new Promise((resolve) => { releaseAuthority = resolve; });
    const setupValue = setup({ timeoutMs: 5 });
    const plan = await setupValue.service.plan(request('fetch'));
    setupValue.validateGitTransportContext.mockImplementationOnce(() => authorityPending);

    await expect(setupValue.service.execute(plan.operationId)).resolves.toMatchObject({
      state: 'cancelled', error: { code: 'TIMEOUT' },
    });
    releaseAuthority(setupValue.authority);
    await Promise.resolve();
    expect(setupValue.service.get(plan.operationId)).toMatchObject({ state: 'cancelled', error: { code: 'TIMEOUT' } });
    expect(setupValue.calls).toHaveLength(0);
  });

  it('preserves credential resolver timeout and cancellation markers', async () => {
    for (const marker of [
      { code: 'TIMEOUT', timedOut: true },
      { code: 'CANCELLED', cancelled: true },
    ]) {
      const setupValue = setup();
      const plan = await setupValue.service.plan(request('fetch'));
      setupValue.credentialResolver.resolve.mockRejectedValueOnce(Object.assign(new Error('private resolver failure'), marker));

      await expect(setupValue.service.execute(plan.operationId)).resolves.toMatchObject({
        state: 'cancelled', error: { code: marker.code },
      });
      expect(setupValue.calls).toHaveLength(0);
    }
  });

  it('cancels while credential resolution is pending without late registry mutation', async () => {
    let releaseCredential;
    const credentialPending = new Promise((resolve) => { releaseCredential = resolve; });
    const setupValue = setup();
    const plan = await setupValue.service.plan(request('fetch'));
    setupValue.credentialResolver.resolve.mockImplementationOnce(() => credentialPending);
    const running = setupValue.service.execute(plan.operationId);
    await vi.waitFor(() => expect(setupValue.credentialResolver.resolve).toHaveBeenCalled());
    setupValue.service.cancel(plan.operationId);

    await expect(running).resolves.toMatchObject({ state: 'cancelled', error: { code: 'CANCELLED' } });
    releaseCredential({ mode: 'managed', transport: 'https' });
    await Promise.resolve();
    expect(setupValue.service.get(plan.operationId)).toMatchObject({ state: 'cancelled' });
  });

  it('shares one deadline across pull fetch and merge', async () => {
    vi.useFakeTimers();
    try {
      const setupValue = setup({
        spawnResults: [
          { code: 0, onSpawn: () => new Promise((resolve) => setTimeout(resolve, 20)) },
          { code: 0 },
          { manual: true },
          { code: 0 },
        ],
        timeoutMs: 25,
        inspectMergeState: vi.fn(async () => false),
      });
      const plan = await setupValue.service.plan(request('pull'));
      const running = setupValue.service.execute(plan.operationId);
      await vi.advanceTimersByTimeAsync(20);
      expect(setupValue.calls.some((call) => call.args.includes('rebase'))).toBe(true);
      await vi.advanceTimersByTimeAsync(5);
      await expect(running).resolves.toMatchObject({ state: 'outcome-unknown' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('uses a fresh deadline to delete a pull ref after the operation deadline expires', async () => {
    vi.useFakeTimers();
    try {
      const setupValue = setup({
        spawnResults: [
          { code: 0, onSpawn: () => vi.setSystemTime(Date.now() + 25) },
          { code: 0 },
        ],
        timeoutMs: 25,
      });
      const plan = await setupValue.service.plan(request('pull'));

      await expect(setupValue.service.execute(plan.operationId)).resolves.toMatchObject({
        state: 'cancelled', error: { code: 'TIMEOUT' },
      });
      expect(setupValue.calls[1].args.slice(-3)).toEqual([
        'update-ref', '-d', 'refs/openchamber/network/git_operation_one',
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('fetches an exact pull refspec before non-interactive local integration', async () => {
    const setupValue = setup({ spawnResults: [{ code: 0 }, { code: 0 }, { code: 0 }] });
    const plan = await setupValue.service.plan(request('pull'));
    const result = await setupValue.service.execute(plan.operationId);
    expect(result).toMatchObject({
      state: 'succeeded',
      completedSteps: ['validated', 'authenticated', 'transferred', 'updated-local-repository'],
    });
    expect(setupValue.calls[0].args.slice(-6)).toEqual([
      'fetch', '--no-tags', '--no-recurse-submodules', '--', ENDPOINT, 'refs/heads/feature:refs/openchamber/network/git_operation_one',
    ]);
    // Only the commits made since the remote copy was last seen are replayed.
    expect(setupValue.calls.find((call) => call.args.includes('rebase')).args.slice(-7))
      .toEqual(['rebase', '--no-verify', '--no-autostash', '--fork-point', '--onto', SHA, 'refs/remotes/publish/feature']);
    // The managed credential is revoked before integration; the tracking ref
    // must still move with the credential-free context.
    expect(setupValue.calls.map((call) => call.args.slice(-3)))
      .toContainEqual(['update-ref', 'refs/remotes/publish/feature', SHA]);
    expect(setupValue.calls.at(-1).args.slice(-3)).toEqual(['update-ref', '-d', 'refs/openchamber/network/git_operation_one']);
  });

  it('pushes after a pull that changed what HEAD says about transport, and still refuses a remote that moved', async () => {
    // The merge lands a new .gitattributes: the transport revision moves once
    // the pull step has run, and only then.
    const syncWith = (afterMerge) => {
      let merged = false;
      const setupValue = setup({
        spawnResults: [{ code: 0 }, { code: 0 }, { code: 0 }],
        spawnResponder: ({ args }) => { if (args.includes('rebase')) merged = true; return undefined; },
      });
      setupValue.validateGitTransportContext.mockImplementation(async ({ endpointKind }) => ({
        ...setupValue.authority, ...(merged ? afterMerge(setupValue.authority, endpointKind) : {}),
      }));
      return setupValue;
    };
    const changed = syncWith(() => ({ transportRevision: 'transport_after_merge' }));
    const plan = await changed.service.plan(syncRequest());
    expect(await changed.service.execute(plan.operationId)).toMatchObject({ state: 'succeeded', stepResults: [
      // The fixture's branch never moves, so the pull brought nothing in.
      { step: 'fetch', status: 'succeeded' }, { step: 'pull', status: 'skipped' }, { step: 'push', status: 'succeeded' },
    ] });

    const moved = syncWith((_authority, endpointKind) => (endpointKind === 'push'
      ? { transportRevision: 'transport_after_merge', endpoint: 'https://example.com/elsewhere/repository.git' }
      : { transportRevision: 'transport_after_merge' }));
    const movedPlan = await moved.service.plan(syncRequest());
    const movedResult = await moved.service.execute(movedPlan.operationId);
    expect(movedResult.state).toBe('conflicted');
    expect(movedResult.stepResults.find((step) => step.step === 'push')).toMatchObject({ status: 'conflicted', error: { code: 'REMOTE_CHANGED' } });
  });

  it('syncs by fetching and pushing only the two exact targets', async () => {
    const setupValue = setup({ spawnResults: [{ code: 0 }, { code: 0 }, { code: 0 }] });
    const fetchEndpoint = 'https://example.com/upstream/repository.git';
    const pushEndpoint = 'https://example.com/origin/repository.git';
    setupValue.validateGitTransportContext.mockImplementation(async ({ endpointKind }) => ({
      ...setupValue.authority,
      endpoint: endpointKind === 'fetch' ? fetchEndpoint : pushEndpoint,
      endpointFingerprint: fingerprintRemoteUrl(endpointKind === 'fetch' ? fetchEndpoint : pushEndpoint),
    }));
    const input = syncRequest();
    input.fetch.remote.endpoint = {
      displayUrl: fetchEndpoint,
      fingerprint: fingerprintRemoteUrl(fetchEndpoint),
    };
    input.push.remote.endpoint = {
      displayUrl: pushEndpoint,
      fingerprint: fingerprintRemoteUrl(pushEndpoint),
    };
    const plan = await setupValue.service.plan(input);
    const result = await setupValue.service.execute(plan.operationId);

    expect(result).toMatchObject({
      state: 'succeeded',
      stepResults: [
        { step: 'fetch', status: 'succeeded' },
        // The fixture's branch never moves, so the pull brought nothing in.
        { step: 'pull', status: 'skipped' },
        { step: 'push', status: 'succeeded' },
      ],
    });
    expect(setupValue.validateGitTransportContext.mock.calls.map(([value]) => [value.remote, value.endpointKind]))
      .toEqual(expect.arrayContaining([['upstream', 'fetch'], ['origin', 'push']]));
    expect(setupValue.calls[0].args.slice(-6)).toEqual([
      'fetch', '--no-tags', '--no-recurse-submodules', '--', fetchEndpoint, '+refs/heads/main:refs/remotes/upstream/main',
    ]);
    expect(setupValue.calls.find((call) => call.args.includes('rebase')).args.slice(-7))
      .toEqual(['rebase', '--no-verify', '--no-autostash', '--fork-point', '--onto', SHA, 'refs/remotes/upstream/main']);
    expect(setupValue.calls.at(-2).args.slice(-4)).toEqual(['push', '--', pushEndpoint, `${SHA}:refs/heads/published`]);
    expect(setupValue.calls.at(-1).args.slice(-3)).toEqual(['update-ref', 'refs/remotes/origin/published', SHA]);
  });

  it('returns truthful partial steps when sync push fails', async () => {
    const setupValue = setup({
      spawnResults: [{ code: 0 }, { code: 0 }, { code: 1, stderr: 'remote rejected update' }],
    });
    const plan = await setupValue.service.plan(syncRequest());

    await expect(setupValue.service.execute(plan.operationId)).resolves.toMatchObject({
      state: 'partial',
      error: { code: 'TRANSPORT_FAILED' },
      stepResults: [
        { step: 'fetch', status: 'succeeded' },
        // The fixture's branch never moves, so the pull brought nothing in.
        { step: 'pull', status: 'skipped' },
        { step: 'push', status: 'failed' },
      ],
    });
  });

  it.each(['granted', 'missing', 'timeout'])('keeps sync LFS hydration behind its own grant: %s', async (grant) => {
    const pointer = `version https://git-lfs.github.com/spec/v1\noid sha256:${'d'.repeat(64)}\nsize 12\n`;
    const lfsEndpoint = `${ENDPOINT}/info/lfs`;
    if (grant === 'timeout') vi.useFakeTimers();
    const operation = setup({
      timeoutMs: 1_000,
      validateGitAuxiliaryContext: vi.fn(async ({ rawEndpoint }) => {
        expect(rawEndpoint).toBe(lfsEndpoint);
        if (grant !== 'granted') throw Object.assign(new Error('Missing grant'), { code: 'GIT_AUXILIARY_AUTHORIZATION_REQUIRED' });
        return { endpoint: rawEndpoint, endpointFingerprint: fingerprintRemoteUrl(rawEndpoint),
          transportMode: 'managed', credentialId: 'lfs-only', transportRevision: 'lfs' };
      }),
      spawnResponder: ({ args }) => {
        if (args.includes('ls-files')) return { stdout: 'asset.bin\0' };
        if (args.includes('check-attr')) return { stdout: 'asset.bin\0filter\0lfs\0' };
        if (args.includes('--batch-check')) return { stdout: `${SHA} blob ${Buffer.byteLength(pointer)}\n` };
        if (args.includes('--batch')) return { stdout: `${SHA} blob ${Buffer.byteLength(pointer)}\n${pointer}\n`,
          onSpawn: () => { if (grant === 'timeout') vi.setSystemTime(Date.now() + 1_001); } };
        if (args.includes('^(lfs\\.|filter\\.lfs\\.|remote\\..*\\.lfsurl$)')) return { stdout: LFS_FILTER_CONFIG };
        if (args.includes('lfs') && args.includes('version')) return { stdout: 'git-lfs/3.0' };
        return { code: 0 };
      },
    });
    const planned = await operation.service.plan(syncRequest());
    const result = await operation.service.execute(planned.operationId);
    expect(result.completedSteps).toContain('updated-local-repository');
    if (grant === 'granted') {
      expect(result).toMatchObject({ state: 'succeeded', hydration: { status: 'succeeded' } });
      expect(operation.credentialResolver.resolve.mock.calls.map(([input]) => input.credentialId))
        .toEqual(['opaque-credential', 'lfs-only', 'opaque-credential']);
      expect(operation.calls.filter((call) => call.args.includes('lfs') && call.args.includes('fetch'))).toHaveLength(1);
      expect(result.transport).not.toHaveProperty('actor');
      expect(result.transport.fetch).toHaveProperty('actor');
      expect(result.transport.push).toHaveProperty('actor');
    } else {
      expect(result).toMatchObject({ state: grant === 'timeout' ? 'cancelled' : 'partial',
        error: { code: grant === 'timeout' ? 'TIMEOUT' : 'AUTHENTICATION_REQUIRED' },
        stepResults: [{ step: 'fetch', status: 'succeeded' },
          { step: 'pull', status: grant === 'timeout' ? 'cancelled' : 'failed' }, { step: 'push', status: 'skipped' }],
      });
      expect(operation.credentialResolver.resolve).toHaveBeenCalledOnce();
      expect(operation.calls.some((call) => call.args.includes('push'))).toBe(false);
      expect(operation.calls.some((call) => call.args.includes('lfs') && call.args.includes('fetch'))).toBe(false);
    }
    expect(operation.credentialBroker.revoke).toHaveBeenCalledWith(planned.operationId);
  });

  it('keeps a window for the sync push after LFS hydration extends the deadline', async () => {
    // The fetch and the LFS fetch each take 600 of the 1000 ms window, so
    // the push starts past the original deadline and only the deadline
    // hydration extended leaves it time to run.
    const pointer = `version https://git-lfs.github.com/spec/v1\noid sha256:${'d'.repeat(64)}\nsize 12\n`;
    vi.useFakeTimers({ toFake: ['Date'] });
    const operation = setup({
      timeoutMs: 1_000,
      validateGitAuxiliaryContext: vi.fn(async ({ rawEndpoint }) => ({
        endpoint: rawEndpoint, endpointFingerprint: fingerprintRemoteUrl(rawEndpoint),
        transportMode: 'managed', credentialId: 'lfs-only', transportRevision: 'lfs',
      })),
      spawnResponder: ({ args }) => {
        if (args.includes('lfs') && args.includes('fetch')) {
          return { code: 0, onSpawn: () => vi.setSystemTime(Date.now() + 600) };
        }
        if (args.includes('fetch')) return { code: 0, onSpawn: () => vi.setSystemTime(Date.now() + 600) };
        if (args.includes('ls-files')) return { stdout: 'asset.bin\0' };
        if (args.includes('check-attr')) return { stdout: 'asset.bin\0filter\0lfs\0' };
        if (args.includes('--batch-check')) return { stdout: `${SHA} blob ${Buffer.byteLength(pointer)}\n` };
        if (args.includes('--batch')) return { stdout: `${SHA} blob ${Buffer.byteLength(pointer)}\n${pointer}\n` };
        if (args.includes('^(lfs\\.|filter\\.lfs\\.|remote\\..*\\.lfsurl$)')) return { stdout: LFS_FILTER_CONFIG };
        if (args.includes('lfs') && args.includes('version')) return { stdout: 'git-lfs/3.0' };
        return { code: 0 };
      },
    });
    const planned = await operation.service.plan(syncRequest());
    const result = await operation.service.execute(planned.operationId);

    expect(result).toMatchObject({
      state: 'succeeded',
      hydration: { status: 'succeeded' },
      stepResults: [
        { step: 'fetch', status: 'succeeded' },
        { step: 'pull', status: 'skipped' },
        { step: 'push', status: 'succeeded' },
      ],
    });
    expect(operation.calls.some((call) => call.args.includes('push'))).toBe(true);
  });

  it('keeps the original sync deadline when hydration only scanned local files', async () => {
    // The fetch and the local scan each take 600 of the 1000 ms window. The
    // scan passes on its renewed window, but no LFS transfer earned the push one.
    vi.useFakeTimers({ toFake: ['Date'] });
    const operation = setup({
      timeoutMs: 1_000,
      spawnResponder: ({ args }) => {
        if (args.includes('fetch') || args.includes('ls-files')) {
          return { code: 0, onSpawn: () => vi.setSystemTime(Date.now() + 600) };
        }
        return undefined;
      },
    });
    const planned = await operation.service.plan(syncRequest());
    const result = await operation.service.execute(planned.operationId);

    expect(result).toMatchObject({
      state: 'cancelled',
      error: { code: 'TIMEOUT' },
      hydration: { status: 'not-needed', lfs: [{ path: '.', status: 'not-needed' }] },
    });
    expect(operation.calls.some((call) => call.args.includes('push'))).toBe(false);
  });

  it.each([
    ['a tree their Git calls clean', false],
    ['a real unstaged edit', true],
  ])('sync pull reads line endings from the person\'s own Git configuration: %s', async (_name, edited) => {
    const { parent, directory, env, git } = await createLocalRepository();
    await git('checkout', '-b', 'incoming');
    await fs.writeFile(path.join(directory, 'incoming.txt'), 'incoming content\n');
    await git('add', '.');
    await git('commit', '-m', 'incoming');
    const incomingSha = await git('rev-parse', 'HEAD');
    await git('checkout', 'published');
    const oldHead = await git('rev-parse', 'HEAD');
    // Their global configuration converts line endings, as Git for Windows sets up by default.
    const globalConfig = path.join(parent, 'global.config');
    await fs.writeFile(globalConfig, '[core]\n\tautocrlf = true\n');
    const userEnv = { ...env, GIT_CONFIG_GLOBAL: globalConfig, GIT_OPTIONAL_LOCKS: '0' };
    const userGit = async (...args) => (await execFileAsync('git', args, { cwd: directory, env: userEnv })).stdout;
    const readme = path.join(directory, 'README.md');
    await fs.rm(readme);
    await userGit('checkout', '--', 'README.md');
    expect(await fs.readFile(readme, 'utf8')).toBe('ordinary content\r\n');
    // A save without changes: the index no longer vouches for the file, so Git compares content.
    const later = new Date(Date.now() + 5_000);
    await fs.utimes(readme, later, later);
    if (edited) await fs.appendFile(readme, 'local edit\r\n');
    expect(await userGit('status', '--porcelain')).toBe(edited ? ' M README.md\n' : '');
    const operations = createNetworkOperations({
      validateGitTransportContext: async () => ({ endpoint: ENDPOINT, endpointFingerprint: fingerprintRemoteUrl(ENDPOINT),
        transportMode: 'system', transportRevision: 'one' }),
      credentialResolver: { resolve: vi.fn() },
      inheritedEnv: userEnv,
      runtimeIdentity: { id: 'fixture', platform: 'web' },
      spawnImpl: (binary, args, options) => {
        // Transfers use locally seeded objects; integration runs real Git unchanged.
        const transfer = args.findIndex((arg) => arg === 'fetch' || arg === 'push');
        if (transfer >= 0) {
          const replacement = args[transfer] === 'fetch'
            ? ['update-ref', args.at(-1).split(':')[1], incomingSha] : ['rev-parse', 'HEAD'];
          return spawn(binary, [...args.slice(0, transfer), ...replacement], options);
        }
        return spawn(binary, args, options);
      },
    });
    const system = { transportMode: 'system' };
    const base = syncRequest();
    const plan = await operations.plan(syncRequest({
      directory, fetch: { ...base.fetch, ...system }, push: { ...base.push, ...system },
    }));
    const result = await operations.execute(plan.operationId);
    if (edited) {
      // Real changes still stop the pull, untouched: there is no autostash.
      expect(result).toMatchObject({ state: 'partial', stepResults: [
        { step: 'fetch', status: 'succeeded' },
        { step: 'pull', status: 'failed', error: { message: expect.stringContaining('You have unstaged changes') } },
        { step: 'push', status: 'skipped' },
      ] });
      expect(await git('rev-parse', 'HEAD')).toBe(oldHead);
      expect(await fs.readFile(readme, 'utf8')).toBe('ordinary content\r\nlocal edit\r\n');
    } else {
      expect(result, JSON.stringify(result)).toMatchObject({ state: 'succeeded', stepResults: [
        { step: 'fetch', status: 'succeeded' }, { step: 'pull', status: 'succeeded' }, { step: 'push', status: 'succeeded' },
      ] });
      await git('merge-base', '--is-ancestor', incomingSha, 'HEAD');
      // The rebase writes files with the line endings their own Git would.
      expect(await fs.readFile(path.join(directory, 'incoming.txt'), 'utf8')).toBe('incoming content\r\n');
      expect(await userGit('status', '--porcelain')).toBe('');
    }
  }, 20_000);

  it.each([
    ['the canonical LFS clean filter', '', 'filter.lfs.clean\ngit-lfs clean -- %f\0', true],
    ['an LFS extension git-lfs would run', '', 'filter.lfs.clean\ngit-lfs clean -- %f\0lfs.extension.custom.clean\nprogram %f\0', false],
    ['a process filter the repository sets', 'filter.lfs.process\0', 'filter.lfs.clean\ngit-lfs clean -- %f\0', false],
    ['another clean command', '', 'filter.lfs.clean\nprogram %f\0', false],
  ])('sync pull runs the LFS clean filter only for %s', async (_name, repositoryFilters, ownConfig, cleans) => {
    const operation = setup({ spawnResponder: ({ args }) => {
      if (args.includes('^filter\\..*\\.(process|smudge|clean|required)$')) return { code: 0, stdout: repositoryFilters };
      if (args.includes(OWN_CONFIG_PATTERN)) return { code: 0, stdout: `core.autocrlf\ntrue\0${ownConfig}` };
      return undefined;
    } });
    const planned = await operation.service.plan(syncRequest());
    await operation.service.execute(planned.operationId);
    const rebase = operation.calls.find((call) => call.args.includes('rebase')).args;
    expect(rebase).toContain('core.autocrlf=true');
    expect(rebase).toContain('filter.lfs.smudge=');
    expect(rebase.includes('filter.lfs.clean=git-lfs clean -- %f')).toBe(cleans);
    // An empty `process` would stop Git from running `clean` at all.
    expect(rebase.includes('filter.lfs.process=')).toBe(!cleans);
    expect(rebase.some((arg) => arg.startsWith('lfs.extension.'))).toBe(false);
  });

  it('fails closed when local filter discovery is truncated or fails, before merge', async () => {
    for (const response of [{ code: 128 }, { stdout: 'filter.custom.process' }, { stdout: 'filter.custom.process\0'.repeat(4_000) }]) {
      const operation = setup({ spawnResponder: ({ args }) => args.includes('--name-only') ? response : { code: 0 } });
      const planned = await operation.service.plan(syncRequest());
      const result = await operation.service.execute(planned.operationId);
      expect(['conflicted', 'partial']).toContain(result.state);
      expect(result.stepResults[0]).toEqual({ step: 'fetch', status: 'succeeded' });
      expect(result.stepResults[2]).toEqual({ step: 'push', status: 'skipped' });
      expect(operation.calls.some((call) => call.args.includes('rebase'))).toBe(false);
    }
  });

  it('stops sync after a pull conflict and skips push', async () => {
    const setupValue = setup({ spawnResults: [
      { code: 0 },
      { code: 1, stderr: 'CONFLICT (content): merge conflict' },
    ] });
    const plan = await setupValue.service.plan(syncRequest());

    await expect(setupValue.service.execute(plan.operationId)).resolves.toMatchObject({
      state: 'conflicted',
      stepResults: [
        { step: 'fetch', status: 'succeeded' },
        { step: 'pull', status: 'conflicted' },
        { step: 'push', status: 'skipped' },
      ],
    });
    // Fetch, the two local configuration reads, the rebase.
    expect(setupValue.calls).toHaveLength(4);
  });

  it('honors cancellation between sync steps without starting the next process', async () => {
    const setupValue = setup({ spawnResults: [{ code: 0 }] });
    setupValue.credentialBroker.issue.mockImplementationOnce(() => ({
      gitConfigArgs: ['-c', 'credential.helper=!broker nonce'],
      revoke: () => {
        setupValue.service.cancel('git_operation_one');
        return true;
      },
    }));
    const plan = await setupValue.service.plan(syncRequest());

    await expect(setupValue.service.execute(plan.operationId)).resolves.toMatchObject({
      state: 'cancelled',
      stepResults: [
        { step: 'fetch', status: 'succeeded' },
        { step: 'pull', status: 'cancelled' },
        { step: 'push', status: 'skipped' },
      ],
    });
    expect(setupValue.calls).toHaveLength(1);
  });

  it('rejects a changed pull HEAD before fetch', async () => {
    const setupValue = setup();
    const plan = await setupValue.service.plan(request('pull'));
    setupValue.resolveSymbolicRef.mockResolvedValueOnce('refs/heads/other');

    await expect(setupValue.service.execute(plan.operationId)).resolves.toMatchObject({
      state: 'conflicted', error: { code: 'STALE_CONFIG' },
    });
    expect(setupValue.calls).toHaveLength(0);
  });

  it('reports interrupted pull integration as conflicted when a rebase is in progress', async () => {
    const setupValue = setup({
      spawnResults: [{ code: 0 }, { code: 0 }, { manual: true }, { code: 0 }],
      inspectMergeState: vi.fn(async () => true),
    });
    const plan = await setupValue.service.plan(request('pull'));
    const running = setupValue.service.execute(plan.operationId);
    await vi.waitFor(() => expect(setupValue.calls.some((call) => call.args.includes('rebase'))).toBe(true));
    setupValue.service.cancel(plan.operationId);

    await expect(running).resolves.toMatchObject({ state: 'conflicted', error: { code: 'CONFLICT' } });
  });

  it('reports an interrupted pull integration without merge state as outcome unknown', async () => {
    const setupValue = setup({
      spawnResults: [{ code: 0 }, { code: 0 }, { manual: true }, { code: 0 }],
      inspectMergeState: vi.fn(async () => false),
    });
    const plan = await setupValue.service.plan(request('pull'));
    const running = setupValue.service.execute(plan.operationId);
    await vi.waitFor(() => expect(setupValue.calls.some((call) => call.args.includes('rebase'))).toBe(true));
    setupValue.service.cancel(plan.operationId);

    await expect(running).resolves.toMatchObject({ state: 'outcome-unknown', error: { code: 'OUTCOME_UNKNOWN' } });
  });

  it('maps a force-with-lease rejection to a deterministic conflict', async () => {
    const setupValue = setup({ spawnResults: [{ code: 1, stderr: 'rejected stale info force-with-lease' }] });
    const plan = await setupValue.service.plan(request('push', {
      forceWithLease: { expectedRemoteSha: 'b'.repeat(40) },
    }));
    await expect(setupValue.service.execute(plan.operationId)).resolves.toMatchObject({
      state: 'conflicted', error: { code: 'CONFLICT' },
    });
  });

  it('terminates the Unix process group when cancelling', async () => {
    const setupValue = setup({ spawnResults: [{ manual: true }] });
    const kill = vi.spyOn(process, 'kill').mockImplementation((pid, signal) => {
      const child = setupValue.children.find((candidate) => -candidate.pid === pid);
      if (child) queueMicrotask(() => {
        child.exitCode = null;
        child.emit('close', null, signal);
      });
      return true;
    });
    try {
      const plan = await setupValue.service.plan(request('fetch'));
      const running = setupValue.service.execute(plan.operationId);
      await new Promise((resolve) => setTimeout(resolve, 0));
      setupValue.service.cancel(plan.operationId);
      await expect(running).resolves.toMatchObject({ state: 'cancelled' });
      expect(kill).toHaveBeenCalledWith(-setupValue.children[0].pid, 'SIGTERM');
    } finally {
      kill.mockRestore();
    }
  });

  it('cleans only its clone temporary directory and never removes an existing destination', async () => {
    const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-network-clone-'));
    temporaryDirectories.push(parent);
    const destination = path.join(parent, 'repository');
    const failed = setup({ spawnResults: [{ code: 1, stderr: 'clone failed' }] });
    const plan = await failed.service.plan({
      operation: 'clone', remoteUrl: ENDPOINT, destinationPath: destination,
      transportMode: 'managed', credentialAccount: CLONE_ACCOUNT,
    });
    await expect(failed.service.execute(plan.operationId)).resolves.toMatchObject({
      state: 'failed', completedSteps: expect.arrayContaining(['cleaned-up']),
    });
    await expect(fs.stat(destination)).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(fs.stat(path.join(parent, '.repository.openchamber-git_operation_one.tmp'))).rejects.toMatchObject({ code: 'ENOENT' });

    await fs.mkdir(destination);
    await fs.writeFile(path.join(destination, 'user-data'), 'keep');
    const existing = setup();
    await expect(existing.service.plan({
      operation: 'clone', remoteUrl: ENDPOINT, destinationPath: destination, transportMode: 'system', unverifiedConfirmed: true,
    })).rejects.toThrow('already exists');
    await expect(fs.readFile(path.join(destination, 'user-data'), 'utf8')).resolves.toBe('keep');
    expect(existing.calls).toHaveLength(0);
  });

  it('applies optional commit identity before publishing a successful clone', async () => {
    const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-network-clone-success-'));
    temporaryDirectories.push(parent);
    const destination = path.join(parent, 'repository');
    const temporary = path.join(parent, '.repository.openchamber-git_operation_one.tmp');
    const applyGitIdentity = vi.fn(async () => {});
    const setupValue = setup({
      spawnResults: [{ code: 0, onSpawn: () => fs.writeFile(path.join(temporary, 'cloned'), 'yes') }],
      applyGitIdentity,
    });
    const plan = await setupValue.service.plan({
      operation: 'clone', remoteUrl: ENDPOINT, destinationPath: destination,
      transportMode: 'managed', credentialAccount: CLONE_ACCOUNT, gitIdentityId: 'identity_one',
    });
    await expect(setupValue.service.execute(plan.operationId)).resolves.toMatchObject({
      state: 'succeeded', completedSteps: expect.arrayContaining(['checked-out']),
    });
    await expect(fs.readFile(path.join(destination, 'cloned'), 'utf8')).resolves.toBe('yes');
    expect(applyGitIdentity).toHaveBeenCalledWith(temporary, 'identity_one');
  });

  it.each(['system', 'managed', 'anonymous'])('persists the exact %s clone transport at revision one without a provider binding', async (mode) => {
    const fixture = await createLocalRepository();
    await fixture.git('remote', 'add', 'origin', ENDPOINT);
    const destination = path.join(fixture.parent, 'checkout');
    const temporary = path.join(fixture.parent, '.checkout.openchamber-git_operation_one.tmp');
    const filePath = path.join(fixture.parent, 'bindings.json');
    const binding = createBindingService({ store: createBindingStore({ filePath }), resolveRepository: resolveRepositoryIdentity });
    const operation = setup({
      bindClonedRepository: binding.bindClonedRepository,
      spawnResults: [{ code: 0, onSpawn: () => fs.cp(fixture.directory, temporary, { recursive: true }) }],
    });
    const intent = { operation: 'clone', remoteUrl: ENDPOINT, destinationPath: destination, transportMode: mode };
    if (mode === 'system') intent.unverifiedConfirmed = true;
    if (mode === 'managed') intent.credentialAccount = CLONE_ACCOUNT;
    const plan = await operation.service.plan(intent);
    const result = await operation.service.execute(plan.operationId);
    expect(result).toMatchObject({ state: 'succeeded', completedSteps: expect.arrayContaining(['checked-out', 'updated-local-repository']) });
    const saved = await binding.get(destination);
    expect(saved).toMatchObject({ revision: 1, binding: { revision: 1, state: 'bound', providers: [], auxiliary: [],
      remotes: [{ name: 'origin', mode, readiness: 'ready', fetch: { fingerprint: fingerprintRemoteUrl(ENDPOINT) },
        push: { fingerprint: fingerprintRemoteUrl(ENDPOINT) } }],
    } });
    if (mode === 'managed') {
      const credentialId = createHttpsCredentialReference({
        provider: CLONE_ACCOUNT.provider,
        instance: CLONE_ACCOUNT.instance,
        credentialId: CLONE_CREDENTIAL.credentialId,
        credentialRevision: CLONE_CREDENTIAL.credentialRevision,
        providerUserId: CLONE_CREDENTIAL.providerUserId,
      });
      expect(saved.binding.remotes[0].credentialId).toBe(credentialId);
      expect(operation.credentialResolver.resolve).toHaveBeenCalledWith(expect.objectContaining({ credentialId }));
      expect(JSON.stringify(result)).not.toContain(credentialId);
    } else {
      expect(saved.binding.remotes[0]).not.toHaveProperty('credentialId');
      expect(operation.credentialResolver.resolve).not.toHaveBeenCalled();
    }
    expect(await fs.readFile(filePath, 'utf8')).not.toContain('top-secret');
    await expect(operation.service.plan(intent)).rejects.toThrow('already exists');
    expect(operation.calls.filter((call) => call.args.includes('clone'))).toHaveLength(1);
  });

  it.each(['success', 'fetch', 'push', 'write'])('preserves managed SSH clone binding and retained-checkout handling for %s', async (outcome) => {
    const fixture = await createLocalRepository();
    const remoteUrl = 'git@example.com:owner/repository.git';
    await fixture.git('remote', 'add', 'origin', outcome === 'fetch' ? 'git@example.com:other.git' : remoteUrl);
    if (outcome === 'push') await fixture.git('remote', 'set-url', '--push', 'origin', 'git@example.com:other.git');
    const destination = path.join(fixture.parent, 'checkout');
    const temporary = path.join(fixture.parent, '.checkout.openchamber-git_operation_one.tmp');
    const binding = createBindingService({ resolveRepository: resolveRepositoryIdentity,
      store: createBindingStore({ filePath: path.join(fixture.parent, 'ssh-bindings.json'), fsImpl: { ...fs,
        writeFile: async (...args) => {
          if (outcome === 'write') throw new Error('private-write-error');
          return fs.writeFile(...args);
        },
      } }),
    });
    const sshCredentialId = createSshCredentialReference('selected_host_key');
    const validateManagedSshCredential = vi.fn(async () => {});
    const operation = setup({ transport: 'ssh', validateManagedSshCredential,
      bindClonedRepository: binding.bindClonedRepository,
      spawnResults: [{ code: 0, onSpawn: () => fs.cp(fixture.directory, temporary, { recursive: true }) }],
    });
    const plan = await operation.service.plan({ operation: 'clone', remoteUrl, destinationPath: destination,
      transportMode: 'managed', sshCredentialId });
    expect(validateManagedSshCredential).toHaveBeenCalledExactlyOnceWith(sshCredentialId);
    const result = await operation.service.execute(plan.operationId);
    expect(result).toMatchObject({ state: outcome === 'success' ? 'succeeded' : 'partial',
      completedSteps: expect.arrayContaining(['checked-out', 'cleaned-up']) });
    expect(operation.credentialResolver.resolve).toHaveBeenCalledWith(expect.objectContaining({ credentialId: sshCredentialId }));
    expect(operation.credentialBroker.issue).not.toHaveBeenCalled();
    expect(result.transport.actor).toEqual({ kind: 'ssh-key', fingerprint: `SHA256:${'a'.repeat(43)}` });
    for (const privateValue of [sshCredentialId, '/keys/', fixture.parent, 'private-write-error']) expect(JSON.stringify(result)).not.toContain(privateValue);
    await expect(fs.readFile(path.join(destination, 'README.md'), 'utf8')).resolves.toBe('ordinary content\n');
    await expect(fs.stat(temporary)).rejects.toMatchObject({ code: 'ENOENT' });
    const saved = await binding.get(destination);
    if (outcome === 'success') expect(saved).toMatchObject({ revision: 1, binding: { providers: [], auxiliary: [],
      remotes: [{ mode: 'managed', credentialId: sshCredentialId, fetch: { fingerprint: fingerprintRemoteUrl(remoteUrl) },
        push: { fingerprint: fingerprintRemoteUrl(remoteUrl) } }],
    } });
    else expect(saved).toMatchObject({ revision: 0, binding: null });
  });

  it.each(['managed', 'anonymous'].flatMap((mode) => ['write', 'fetch', 'push'].map((failure) => [mode, failure])))('retains the completed %s clone when binding fails at %s', async (mode, failure) => {
    const fixture = await createLocalRepository();
    await fixture.git('remote', 'add', 'origin', failure === 'fetch' ? 'https://example.com/other.git' : ENDPOINT);
    if (failure === 'push') await fixture.git('remote', 'set-url', '--push', 'origin', 'https://example.com/other.git');
    const destination = path.join(fixture.parent, 'checkout');
    const temporary = path.join(fixture.parent, '.checkout.openchamber-git_operation_one.tmp');
    const filePath = path.join(fixture.parent, 'bindings.json');
    const writeFile = vi.fn(async (...args) => {
      if (failure === 'write') throw new Error('private token and path must never escape');
      return fs.writeFile(...args);
    });
    const store = createBindingStore({ filePath, fsImpl: { ...fs, writeFile } });
    const binding = createBindingService({ store, resolveRepository: resolveRepositoryIdentity });
    const operation = setup({
      bindClonedRepository: binding.bindClonedRepository,
      spawnResults: [{ code: 0, onSpawn: () => fs.cp(fixture.directory, temporary, { recursive: true }) }],
    });
    const intent = { operation: 'clone', remoteUrl: ENDPOINT, destinationPath: destination, transportMode: mode };
    if (mode === 'managed') intent.credentialAccount = CLONE_ACCOUNT;
    const plan = await operation.service.plan(intent);
    const result = await operation.service.execute(plan.operationId);
    expect(result).toMatchObject({ state: 'partial', completedSteps: expect.arrayContaining(['checked-out', 'cleaned-up']) });
    expect(result.completedSteps).not.toContain('updated-local-repository');
    expect(result.error.message).toContain('do not clone again');
    expect(JSON.stringify(result)).not.toContain('private token');
    expect(JSON.stringify(result)).not.toContain(fixture.parent);
    await expect(fs.readFile(path.join(destination, 'README.md'), 'utf8')).resolves.toBe('ordinary content\n');
    await expect(fs.stat(temporary)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await binding.get(destination)).toMatchObject({ revision: 0, binding: null });
    if (failure !== 'write') expect(writeFile).not.toHaveBeenCalled();
    await expect(operation.service.plan(intent)).rejects.toThrow('already exists');
    expect(operation.calls.filter((call) => call.args.includes('clone'))).toHaveLength(1);
  });

  it('waits for binding persistence after cancellation and retains the completed checkout on write failure', async () => {
    const fixture = await createLocalRepository();
    await fixture.git('remote', 'add', 'origin', ENDPOINT);
    const destination = path.join(fixture.parent, 'checkout');
    const temporary = path.join(fixture.parent, '.checkout.openchamber-git_operation_one.tmp');
    let failWrite;
    const writePending = new Promise((_resolve, reject) => { failWrite = reject; });
    const writeFile = vi.fn(() => writePending);
    const binding = createBindingService({
      store: createBindingStore({ filePath: path.join(fixture.parent, 'bindings.json'), fsImpl: { ...fs, writeFile } }),
      resolveRepository: resolveRepositoryIdentity,
    });
    const operation = setup({
      bindClonedRepository: binding.bindClonedRepository,
      spawnResults: [{ code: 0, onSpawn: () => fs.cp(fixture.directory, temporary, { recursive: true }) }],
    });
    const plan = await operation.service.plan({ operation: 'clone', remoteUrl: ENDPOINT, destinationPath: destination,
      transportMode: 'system', unverifiedConfirmed: true });
    const executing = operation.service.execute(plan.operationId);
    await vi.waitFor(() => expect(writeFile).toHaveBeenCalledOnce());
    operation.service.cancel(plan.operationId);
    expect(operation.service.get(plan.operationId)).toMatchObject({ state: 'running', completedSteps: expect.arrayContaining(['checked-out']) });
    failWrite(new Error('disk full'));
    expect(await executing).toMatchObject({ state: 'partial' });
    await expect(fs.readFile(path.join(destination, 'README.md'), 'utf8')).resolves.toBe('ordinary content\n');
    expect(await binding.get(destination)).toMatchObject({ revision: 0, binding: null });
  });

  it.each(['matching', 'overlong'])('retains a clone that needs Git LFS setup when its endpoint is %s', async (endpointKind) => {
    const { parent, directory, git } = await createLocalRepository();
    await git('remote', 'add', 'origin', ENDPOINT);
    const destination = path.join(parent, 'checkout');
    const temporary = path.join(parent, '.checkout.openchamber-git_operation_one.tmp');
    const pointer = `version https://git-lfs.github.com/spec/v1\noid sha256:${'e'.repeat(64)}\nsize 8\n`;
    await fs.writeFile(path.join(directory, 'asset.bin'), pointer);
    const endpoints = [`${ENDPOINT}/info/lfs`, 'https://example.net/unrelated.git/info/lfs']
      .map((displayUrl) => ({ displayUrl, fingerprint: fingerprintRemoteUrl(displayUrl) }));
    const overlongUrl = endpointKind === 'overlong' ? `https://example.net/${'x'.repeat(4096)}` : undefined;
    const binding = createBindingService({ store: createBindingStore({ filePath: path.join(parent, 'bindings.json') }), resolveRepository: resolveRepositoryIdentity });
    const setupValue = setup({
      bindClonedRepository: binding.bindClonedRepository,
      spawnResponder: ({ args }) => {
        const command = args.join(' ');
        if (args.includes('clone')) return { code: 0, onSpawn: () => fs.cp(directory, temporary, { recursive: true }) };
        if (command.includes('config --blob HEAD:.gitmodules')) return { code: 1 };
        if (command.includes('ls-tree -rz')) return { code: 0 };
        if (command.includes('ls-files -z')) return { code: 0, stdout: 'asset.bin\0' };
        if (command.includes('check-attr')) return { code: 0, stdout: 'asset.bin\0filter\0lfs\0' };
        if (command.includes('cat-file --batch-check')) return { code: 0, stdout: `${SHA} blob ${Buffer.byteLength(pointer)}\n` };
        if (command.includes('cat-file --batch')) return { code: 0, stdout: `${SHA} blob ${Buffer.byteLength(pointer)}\n${pointer}\n` };
        if (command.includes('HEAD:.lfsconfig') && overlongUrl) return { code: 0, stdout: `lfs.url\n${overlongUrl}\0` };
        if (command.includes('HEAD:.lfsconfig') || command.includes('config --includes')) return { code: 1 };
        if (command.includes('lfs version')) return { code: 0, stdout: 'git-lfs/3.0' };
        return { code: 0 };
      },
    });
    const plan = await setupValue.service.plan({
      operation: 'clone', remoteUrl: ENDPOINT, destinationPath: destination,
      transportMode: 'system', unverifiedConfirmed: true,
      auxiliaryGrants: endpoints.map((endpoint) => ({ kind: 'lfs', endpoint, transportMode: 'anonymous' })),
    });

    const result = await setupValue.service.execute(plan.operationId);

    expect(result).toMatchObject({
      state: 'partial', error: { code: 'GIT_LFS_CLIENT_MISSING' },
      hydration: { status: 'client-missing' },
      completedSteps: expect.arrayContaining(['checked-out', 'updated-local-repository']),
    });
    if (overlongUrl) expect(result.hydration.lfs[0].endpoint).toBeUndefined();
    await expect(binding.get(destination)).resolves.toMatchObject({
      revision: 1,
      binding: { auxiliary: overlongUrl ? [] : [{ kind: 'lfs', endpoint: endpoints[0], mode: 'anonymous', readiness: 'ready' }] },
    });
    await expect(fs.readFile(path.join(destination, 'asset.bin'), 'utf8')).resolves.toBe(pointer);
    await expect(fs.stat(temporary)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('stops before the next submodule when cancellation arrives between children', async () => {
    const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-network-clone-cancel-children-'));
    temporaryDirectories.push(parent);
    const destination = path.join(parent, 'repository');
    const temporary = path.join(parent, '.repository.openchamber-git_operation_one.tmp');
    const alphaEndpoint = 'https://example.com/owner/alpha.git';
    const betaEndpoint = 'https://example.com/owner/beta.git';
    const manifest = [
      'submodule.alpha.path\nvendor/alpha\0', 'submodule.alpha.url\n../alpha.git\0',
      'submodule.beta.path\nvendor/beta\0', 'submodule.beta.url\n../beta.git\0',
    ].join('');
    let plan;
    let setupValue;
    setupValue = setup({
      spawnResponder: ({ args, options }) => {
        const command = args.join(' ');
        if (args.includes('clone') && args.includes(ENDPOINT)) {
          return { code: 0, onSpawn: () => fs.writeFile(path.join(temporary, 'README.md'), 'checkout') };
        }
        if (command.includes('config --blob HEAD:.gitmodules')) {
          return options.cwd === temporary ? { code: 0, stdout: manifest } : { code: 1 };
        }
        if (command.includes('ls-files -z') && options.cwd.endsWith('vendor/alpha')) {
          return { code: 0, onSpawn: () => setupValue.service.cancel(plan.operationId) };
        }
        if (command.includes('ls-tree -rz')) return options.cwd === temporary ? {
          code: 0,
          stdout: `160000 commit ${'b'.repeat(40)}\tvendor/alpha\0` + `160000 commit ${'c'.repeat(40)}\tvendor/beta\0`,
        } : { code: 0 };
        if (command.includes('rev-parse --verify HEAD') && options.cwd.endsWith('vendor/alpha')) {
          return { code: 0, stdout: 'b'.repeat(40) };
        }
        if (command.includes('HEAD:.lfsconfig') || command.includes('config --includes')) return { code: 1 };
        if (command.includes('lfs version')) return { code: 1 };
        return { code: 0 };
      },
    });
    plan = await setupValue.service.plan({
      operation: 'clone', remoteUrl: ENDPOINT, destinationPath: destination,
      transportMode: 'managed', credentialAccount: CLONE_ACCOUNT,
      auxiliaryGrants: [alphaEndpoint, betaEndpoint].map((endpoint) => ({
        kind: 'submodule', transportMode: 'system', unverifiedConfirmed: true,
        endpoint: { displayUrl: endpoint, fingerprint: fingerprintRemoteUrl(endpoint) },
      })),
    });

    const result = await setupValue.service.execute(plan.operationId);

    expect(result).toMatchObject({
      state: 'cancelled',
      hydration: { submodules: [{ path: 'vendor/alpha', status: 'succeeded' }] },
    });
    const childCloneEndpoints = setupValue.calls
      .filter((call) => call.args.includes('clone') && !call.args.includes(ENDPOINT))
      .flatMap((call) => call.args.filter((arg) => arg.startsWith('https://')));
    expect(childCloneEndpoints).toEqual([alphaEndpoint]);
    await expect(fs.stat(destination)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('validates legacy clone identity before spawning and uses system transport', async () => {
    const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-network-legacy-clone-'));
    temporaryDirectories.push(parent);
    const destination = path.join(parent, 'repository');
    const validateGitIdentity = vi.fn(async () => {});
    const setupValue = setup({
      mode: 'system',
      validateGitIdentity,
      applyGitIdentity: vi.fn(async () => {}),
    });

    const result = await setupValue.service.cloneRepository({
      unverifiedConfirmed: true,
      remoteUrl: ENDPOINT,
      destinationPath: destination,
      gitIdentityId: 'identity_one',
    });

    expect(result).toMatchObject({ state: 'succeeded', output: '' });
    expect(validateGitIdentity).toHaveBeenCalledWith('identity_one');
    expect(setupValue.calls[0].args).toEqual([
      'clone', '--no-checkout', '-c', 'core.longpaths=true', '--', ENDPOINT, path.join(parent, '.repository.openchamber-git_operation_one.tmp'),
    ]);
    expect(setupValue.credentialBroker.start).not.toHaveBeenCalled();
  });

  it('rejects an invalid legacy clone identity before planning or spawning', async () => {
    const setupValue = setup({
      mode: 'system',
      validateGitIdentity: vi.fn(async () => { throw new Error('missing'); }),
    });

    await expect(setupValue.service.cloneRepository({
      unverifiedConfirmed: true,
      remoteUrl: ENDPOINT,
      destinationPath: '/new/repository',
      gitIdentityId: 'missing',
    })).rejects.toMatchObject({ code: 'INVALID_GIT_IDENTITY', status: 400 });
    expect(setupValue.calls).toHaveLength(0);
  });

  it('preserves the deadline marker when legacy identity validation hangs', async () => {
    const setupValue = setup({
      mode: 'system',
      timeoutMs: 5,
      validateGitIdentity: vi.fn(() => new Promise(() => {})),
    });

    await expect(setupValue.service.cloneRepository({
      remoteUrl: ENDPOINT,
      destinationPath: '/new/repository',
      gitIdentityId: 'identity_one',
      unverifiedConfirmed: true,
    })).rejects.toMatchObject({ code: 'TIMEOUT', timedOut: true });
    expect(setupValue.calls).toHaveLength(0);
  });

  it('applies the planning deadline to clone filesystem reads', async () => {
    const fsImpl = { ...fs, stat: vi.fn(() => new Promise(() => {})) };
    const setupValue = setup({ fsImpl, timeoutMs: 5 });

    await expect(setupValue.service.plan({
      operation: 'clone', remoteUrl: ENDPOINT, destinationPath: '/new/repository', transportMode: 'system', unverifiedConfirmed: true,
    })).rejects.toMatchObject({ code: 'TIMEOUT', timedOut: true });
    expect(setupValue.calls).toHaveLength(0);
  });

  it('removes only the temporary checkout when identity configuration fails', async () => {
    const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-network-clone-identity-'));
    temporaryDirectories.push(parent);
    const destination = path.join(parent, 'repository');
    const temporary = path.join(parent, '.repository.openchamber-git_operation_one.tmp');
    const setupValue = setup({
      spawnResults: [{ code: 0, onSpawn: () => fs.writeFile(path.join(temporary, 'cloned'), 'yes') }],
      applyGitIdentity: vi.fn(async () => { throw new Error('config failed'); }),
    });
    const plan = await setupValue.service.plan({
      operation: 'clone', remoteUrl: ENDPOINT, destinationPath: destination,
      transportMode: 'managed', credentialAccount: CLONE_ACCOUNT, gitIdentityId: 'identity_one',
    });

    await expect(setupValue.service.execute(plan.operationId)).resolves.toMatchObject({
      state: 'failed', completedSteps: expect.arrayContaining(['transferred', 'cleaned-up']),
    });
    await expect(fs.stat(destination)).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(fs.stat(temporary)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('does not publish a clone cancelled while identity configuration is pending', async () => {
    const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-network-clone-cancel-'));
    temporaryDirectories.push(parent);
    const destination = path.join(parent, 'repository');
    const temporary = path.join(parent, '.repository.openchamber-git_operation_one.tmp');
    let releaseIdentity;
    const identityPending = new Promise((resolve) => { releaseIdentity = resolve; });
    const applyGitIdentity = vi.fn(() => identityPending);
    const setupValue = setup({
      spawnResults: [{ code: 0, onSpawn: () => fs.writeFile(path.join(temporary, 'cloned'), 'yes') }],
      applyGitIdentity,
    });
    const plan = await setupValue.service.plan({
      operation: 'clone', remoteUrl: ENDPOINT, destinationPath: destination,
      transportMode: 'managed', credentialAccount: CLONE_ACCOUNT, gitIdentityId: 'identity_one',
    });

    const running = setupValue.service.execute(plan.operationId);
    await vi.waitFor(() => expect(applyGitIdentity).toHaveBeenCalledOnce());
    setupValue.service.cancel(plan.operationId);
    releaseIdentity();

    await expect(running).resolves.toMatchObject({
      state: 'cancelled', completedSteps: expect.arrayContaining(['transferred', 'cleaned-up']),
    });
    await expect(fs.stat(destination)).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(fs.stat(temporary)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('waits for a late filesystem mutation before recording timeout and cleaning it up', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-network-clone-fs-timeout-'));
    temporaryDirectories.push(parent);
    const destination = path.join(parent, 'repository');
    let releaseMkdir;
    let markMkdirStarted;
    let mutationSettled = false;
    const delayedMkdir = new Promise((resolve) => { releaseMkdir = resolve; });
    const mkdirStarted = new Promise((resolve) => { markMkdirStarted = resolve; });
    const fsImpl = {
      ...fs,
      mkdir: vi.fn(async (target, options) => {
        if (target === parent && options?.recursive) {
          markMkdirStarted();
          await delayedMkdir;
          mutationSettled = true;
        }
        return fs.mkdir(target, options);
      }),
    };
    const setupValue = setup({ fsImpl, timeoutMs: 5 });
    const plan = await setupValue.service.plan({
      operation: 'clone', remoteUrl: ENDPOINT, destinationPath: destination,
      transportMode: 'managed', credentialAccount: CLONE_ACCOUNT,
    });

    const running = setupValue.service.execute(plan.operationId);
    await mkdirStarted;
    vi.setSystemTime(Date.now() + 10);
    expect(setupValue.service.get(plan.operationId).state).toBe('running');
    releaseMkdir();
    await expect(running).resolves.toMatchObject({
      state: 'cancelled', error: { code: 'TIMEOUT' },
    });
    expect(mutationSettled).toBe(true);
    expect(setupValue.calls).toHaveLength(0);
  });

  it('waits for a late identity mutation before timing out and cleaning the temporary checkout', async () => {
    const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-network-clone-identity-timeout-'));
    temporaryDirectories.push(parent);
    const destination = path.join(parent, 'repository');
    const temporary = path.join(parent, '.repository.openchamber-git_operation_one.tmp');
    let releaseIdentity;
    const identityPending = new Promise((resolve) => { releaseIdentity = resolve; });
    const applyGitIdentity = vi.fn(() => identityPending);
    const setupValue = setup({
      timeoutMs: 100,
      spawnResults: [{ code: 0, onSpawn: () => fs.writeFile(path.join(temporary, 'cloned'), 'yes') }],
      applyGitIdentity,
    });
    const plan = await setupValue.service.plan({
      operation: 'clone', remoteUrl: ENDPOINT, destinationPath: destination,
      transportMode: 'managed', credentialAccount: CLONE_ACCOUNT, gitIdentityId: 'identity_one',
    });

    const running = setupValue.service.execute(plan.operationId);
    await vi.waitFor(() => expect(applyGitIdentity).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 110));
    expect(setupValue.service.get(plan.operationId).state).toBe('running');
    releaseIdentity();
    await expect(running).resolves.toMatchObject({
      state: 'cancelled', error: { code: 'TIMEOUT' },
    });
    await expect(fs.stat(temporary)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('does not replace a destination created while clone is running', async () => {
    const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-network-clone-destination-race-'));
    temporaryDirectories.push(parent);
    const destination = path.join(parent, 'repository');
    const setupValue = setup({
      spawnResults: [{
        code: 0,
        onSpawn: async () => {
          await fs.mkdir(destination);
          await fs.writeFile(path.join(destination, 'other-owner'), 'keep');
        },
      }],
    });
    const plan = await setupValue.service.plan({
      operation: 'clone', remoteUrl: ENDPOINT, destinationPath: destination,
      transportMode: 'managed', credentialAccount: CLONE_ACCOUNT,
    });

    await expect(setupValue.service.execute(plan.operationId)).resolves.toMatchObject({
      state: 'conflicted', error: { code: 'CONFLICT' },
    });
    await expect(fs.readFile(path.join(destination, 'other-owner'), 'utf8')).resolves.toBe('keep');
  });

  it('never cleans up a replaced temporary directory', async () => {
    const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-network-clone-temp-race-'));
    temporaryDirectories.push(parent);
    const destination = path.join(parent, 'repository');
    const temporary = path.join(parent, '.repository.openchamber-git_operation_one.tmp');
    const setupValue = setup({
      spawnResults: [{
        code: 0,
        onSpawn: async () => {
          // The replaced directory stays on disk under another name: a
          // filesystem without birth times may hand a freshly created
          // directory the inode just freed, and that reuse is not what
          // this test is about.
          await fs.rename(temporary, `${temporary}.replaced`);
          await fs.mkdir(temporary);
          await fs.writeFile(path.join(temporary, 'other-owner'), 'keep');
        },
      }],
    });
    const plan = await setupValue.service.plan({
      operation: 'clone', remoteUrl: ENDPOINT, destinationPath: destination,
      transportMode: 'managed', credentialAccount: CLONE_ACCOUNT,
    });

    await expect(setupValue.service.execute(plan.operationId)).resolves.toMatchObject({
      state: 'failed', error: { code: 'UNKNOWN', message: 'Clone cleanup failed' },
    });
    await expect(fs.readFile(path.join(temporary, 'other-owner'), 'utf8')).resolves.toBe('keep');
  });

  it('returns a safe failure when owned clone cleanup fails', async () => {
    const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-network-clone-cleanup-failure-'));
    temporaryDirectories.push(parent);
    const destination = path.join(parent, 'repository');
    const temporary = path.join(parent, '.repository.openchamber-git_operation_one.tmp');
    const fsImpl = {
      ...fs,
      rm: vi.fn(async (target, options) => {
        if (String(target).includes('.openchamber-quarantine-git_operation_one-')) throw new Error(`private cleanup ${target}`);
        return fs.rm(target, options);
      }),
    };
    const setupValue = setup({ spawnResults: [{ code: 1, stderr: 'clone failed' }], fsImpl });
    const plan = await setupValue.service.plan({
      operation: 'clone', remoteUrl: ENDPOINT, destinationPath: destination,
      transportMode: 'managed', credentialAccount: CLONE_ACCOUNT,
    });

    const result = await setupValue.service.execute(plan.operationId);
    expect(result).toMatchObject({ state: 'failed', error: { code: 'UNKNOWN', message: 'Clone cleanup failed' } });
    expect(JSON.stringify(result)).not.toContain(temporary);
  });

  it('never removes a destination pathname replaced during failed publication', async () => {
    const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-network-clone-publication-race-'));
    temporaryDirectories.push(parent);
    const destination = path.join(parent, 'repository');
    let replaced = false;
    const fsImpl = {
      ...fs,
      copyFile: vi.fn(async (source, target, mode) => {
        if (!replaced) {
          replaced = true;
          // The replaced directory stays on disk under another name: a
          // filesystem without birth times may hand a freshly created
          // directory the inode just freed, and that reuse is not what
          // this test is about.
          await fs.rename(destination, `${destination}.replaced`);
          await fs.mkdir(destination);
          await fs.writeFile(path.join(destination, 'other-owner'), 'keep');
        }
        return fs.copyFile(source, target, mode);
      }),
    };
    const temporary = path.join(parent, '.repository.openchamber-git_operation_one.tmp');
    const setupValue = setup({
      fsImpl,
      spawnResults: [{ code: 0, onSpawn: () => fs.writeFile(path.join(temporary, 'cloned'), 'yes') }],
    });
    const plan = await setupValue.service.plan({
      operation: 'clone', remoteUrl: ENDPOINT, destinationPath: destination,
      transportMode: 'managed', credentialAccount: CLONE_ACCOUNT,
    });

    await expect(setupValue.service.execute(plan.operationId)).resolves.toMatchObject({ state: 'conflicted' });
    await expect(fs.readFile(path.join(destination, 'other-owner'), 'utf8')).resolves.toBe('keep');
  });

  it('preserves concurrently added and replaced entries after a failed checkout copy', async () => {
    const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-network-clone-entry-race-'));
    temporaryDirectories.push(parent);
    const destination = path.join(parent, 'repository');
    const temporary = path.join(parent, '.repository.openchamber-git_operation_one.tmp');
    const fsImpl = {
      ...fs,
      copyFile: vi.fn(async (source, target, mode) => {
        if (path.basename(target) === 'b-fail') {
          await fs.rm(path.join(destination, 'a-owned'));
          await fs.writeFile(path.join(destination, 'a-owned'), 'user replacement');
          await fs.writeFile(path.join(destination, 'user-added'), 'keep');
          throw new Error('copy failed');
        }
        return fs.copyFile(source, target, mode);
      }),
    };
    const setupValue = setup({
      fsImpl,
      spawnResults: [{
        code: 0,
        onSpawn: async () => {
          await fs.writeFile(path.join(temporary, 'a-owned'), 'clone data');
          await fs.writeFile(path.join(temporary, 'b-fail'), 'clone data');
        },
      }],
    });
    const plan = await setupValue.service.plan({
      operation: 'clone', remoteUrl: ENDPOINT, destinationPath: destination,
      transportMode: 'managed', credentialAccount: CLONE_ACCOUNT,
    });

    await expect(setupValue.service.execute(plan.operationId)).resolves.toMatchObject({ state: 'failed' });
    await expect(fs.readFile(path.join(destination, 'a-owned'), 'utf8')).resolves.toBe('user replacement');
    await expect(fs.readFile(path.join(destination, 'user-added'), 'utf8')).resolves.toBe('keep');
  });

  it('preserves a copied top-level entry modified during a failed checkout copy', async () => {
    const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-network-clone-entry-modified-'));
    temporaryDirectories.push(parent);
    const destination = path.join(parent, 'repository');
    const temporary = path.join(parent, '.repository.openchamber-git_operation_one.tmp');
    const fsImpl = {
      ...fs,
      copyFile: vi.fn(async (source, target, mode) => {
        if (path.basename(target) === 'b-fail') {
          await fs.writeFile(path.join(destination, 'a-owned'), 'user modified this copied file');
          throw new Error('copy failed');
        }
        return fs.copyFile(source, target, mode);
      }),
    };
    const setupValue = setup({
      fsImpl,
      spawnResults: [{
        code: 0,
        onSpawn: async () => {
          await fs.writeFile(path.join(temporary, 'a-owned'), 'clone data');
          await fs.writeFile(path.join(temporary, 'b-fail'), 'clone data');
        },
      }],
    });
    const plan = await setupValue.service.plan({
      operation: 'clone', remoteUrl: ENDPOINT, destinationPath: destination,
      transportMode: 'managed', credentialAccount: CLONE_ACCOUNT,
    });

    await expect(setupValue.service.execute(plan.operationId)).resolves.toMatchObject({ state: 'failed' });
    await expect(fs.readFile(path.join(destination, 'a-owned'), 'utf8')).resolves.toBe('user modified this copied file');
  });

  it('preserves a nested copied file modified during failed publication', async () => {
    const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-network-clone-nested-modified-'));
    temporaryDirectories.push(parent);
    const destination = path.join(parent, 'repository');
    const temporary = path.join(parent, '.repository.openchamber-git_operation_one.tmp');
    const fsImpl = {
      ...fs,
      copyFile: vi.fn(async (source, target, mode) => {
        if (path.basename(target) === 'z-fail') {
          await fs.writeFile(path.join(destination, 'a-directory', 'owned'), 'user modified');
          throw new Error('copy failed');
        }
        return fs.copyFile(source, target, mode);
      }),
    };
    const setupValue = setup({
      fsImpl,
      spawnResults: [{ code: 0, onSpawn: async () => {
        await fs.mkdir(path.join(temporary, 'a-directory'));
        await fs.writeFile(path.join(temporary, 'a-directory', 'owned'), 'clone data');
        await fs.writeFile(path.join(temporary, 'z-fail'), 'clone data');
      } }],
    });
    const plan = await setupValue.service.plan({
      operation: 'clone', remoteUrl: ENDPOINT, destinationPath: destination,
      transportMode: 'managed', credentialAccount: CLONE_ACCOUNT,
    });
    await expect(setupValue.service.execute(plan.operationId)).resolves.toMatchObject({ state: 'failed' });
    await expect(fs.readFile(path.join(destination, 'a-directory', 'owned'), 'utf8')).resolves.toBe('user modified');
  });

  it('preserves a concurrently inserted nested file during failed publication', async () => {
    const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-network-clone-nested-inserted-'));
    temporaryDirectories.push(parent);
    const destination = path.join(parent, 'repository');
    const temporary = path.join(parent, '.repository.openchamber-git_operation_one.tmp');
    const fsImpl = {
      ...fs,
      copyFile: vi.fn(async (source, target, mode) => {
        if (path.basename(target) === 'z-fail') {
          await fs.writeFile(path.join(destination, 'a-directory', 'user-added'), 'keep');
          throw new Error('copy failed');
        }
        return fs.copyFile(source, target, mode);
      }),
    };
    const setupValue = setup({
      fsImpl,
      spawnResults: [{ code: 0, onSpawn: async () => {
        await fs.mkdir(path.join(temporary, 'a-directory'));
        await fs.writeFile(path.join(temporary, 'a-directory', 'owned'), 'clone data');
        await fs.writeFile(path.join(temporary, 'z-fail'), 'clone data');
      } }],
    });
    const plan = await setupValue.service.plan({
      operation: 'clone', remoteUrl: ENDPOINT, destinationPath: destination,
      transportMode: 'managed', credentialAccount: CLONE_ACCOUNT,
    });
    await expect(setupValue.service.execute(plan.operationId)).resolves.toMatchObject({ state: 'failed' });
    await expect(fs.readFile(path.join(destination, 'a-directory', 'user-added'), 'utf8')).resolves.toBe('keep');
    await expect(fs.readFile(path.join(destination, 'a-directory', 'owned'), 'utf8')).resolves.toBe('clone data');
  });

  it('preserves a replaced nested directory node during failed publication', async () => {
    const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-network-clone-nested-replaced-'));
    temporaryDirectories.push(parent);
    const destination = path.join(parent, 'repository');
    const temporary = path.join(parent, '.repository.openchamber-git_operation_one.tmp');
    const fsImpl = {
      ...fs,
      copyFile: vi.fn(async (source, target, mode) => {
        if (path.basename(target) === 'z-fail') {
          const nested = path.join(destination, 'a-directory');
          await fs.rm(nested, { recursive: true });
          await fs.mkdir(nested);
          await fs.writeFile(path.join(nested, 'replacement'), 'keep');
          throw new Error('copy failed');
        }
        return fs.copyFile(source, target, mode);
      }),
    };
    const setupValue = setup({
      fsImpl,
      spawnResults: [{ code: 0, onSpawn: async () => {
        await fs.mkdir(path.join(temporary, 'a-directory'));
        await fs.writeFile(path.join(temporary, 'a-directory', 'owned'), 'clone data');
        await fs.writeFile(path.join(temporary, 'z-fail'), 'clone data');
      } }],
    });
    const plan = await setupValue.service.plan({
      operation: 'clone', remoteUrl: ENDPOINT, destinationPath: destination,
      transportMode: 'managed', credentialAccount: CLONE_ACCOUNT,
    });
    await expect(setupValue.service.execute(plan.operationId)).resolves.toMatchObject({ state: 'failed' });
    await expect(fs.readFile(path.join(destination, 'a-directory', 'replacement'), 'utf8')).resolves.toBe('keep');
  });

  it('quarantines a destination replacement introduced immediately before cleanup', async () => {
    const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-network-clone-cleanup-rename-race-'));
    temporaryDirectories.push(parent);
    const destination = path.join(parent, 'repository');
    const temporary = path.join(parent, '.repository.openchamber-git_operation_one.tmp');
    let replaced = false;
    const fsImpl = {
      ...fs,
      copyFile: vi.fn(async (source, target, mode) => {
        if (path.basename(target) === 'z-fail') throw new Error('copy failed');
        return fs.copyFile(source, target, mode);
      }),
      rename: vi.fn(async (source, target) => {
        if (source === destination && !replaced) {
          replaced = true;
          await fs.rm(destination, { recursive: true });
          await fs.mkdir(destination);
          await fs.writeFile(path.join(destination, 'user-replacement'), 'keep');
        }
        return fs.rename(source, target);
      }),
    };
    const setupValue = setup({
      fsImpl,
      spawnResults: [{ code: 0, onSpawn: async () => {
        await fs.writeFile(path.join(temporary, 'a-owned'), 'clone data');
        await fs.writeFile(path.join(temporary, 'z-fail'), 'clone data');
      } }],
    });
    const plan = await setupValue.service.plan({
      operation: 'clone', remoteUrl: ENDPOINT, destinationPath: destination,
      transportMode: 'managed', credentialAccount: CLONE_ACCOUNT,
    });

    await expect(setupValue.service.execute(plan.operationId)).resolves.toMatchObject({ state: 'failed' });
    await expect(fs.readFile(path.join(destination, 'user-replacement'), 'utf8')).resolves.toBe('keep');
    expect((await fs.readdir(parent)).some((name) => name.includes('.openchamber-quarantine-'))).toBe(false);
  });

  it('leaves the complete changed destination in quarantine when atomic restore fails', async () => {
    const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-network-clone-cleanup-restore-conflict-'));
    temporaryDirectories.push(parent);
    const destination = path.join(parent, 'repository');
    const temporary = path.join(parent, '.repository.openchamber-git_operation_one.tmp');
    let replaced = false;
    const fsImpl = {
      ...fs,
      cp: vi.fn(async () => { throw new Error('recursive restore must not run'); }),
      copyFile: vi.fn(async (source, target, mode) => {
        if (path.basename(target) === 'z-fail') throw new Error('copy failed');
        return fs.copyFile(source, target, mode);
      }),
      rename: vi.fn(async (source, target) => {
        if (source === destination && !replaced) {
          replaced = true;
          await fs.rm(destination, { recursive: true });
          await fs.mkdir(destination);
          await fs.writeFile(path.join(destination, 'user-replacement'), 'keep');
        }
        if (path.basename(source) === 'object' && target === destination) {
          throw Object.assign(new Error('disk full'), { code: 'ENOSPC' });
        }
        return fs.rename(source, target);
      }),
    };
    const setupValue = setup({
      fsImpl,
      spawnResults: [{ code: 0, onSpawn: async () => {
        await fs.writeFile(path.join(temporary, 'a-owned'), 'clone data');
        await fs.writeFile(path.join(temporary, 'z-fail'), 'clone data');
      } }],
    });
    const plan = await setupValue.service.plan({
      operation: 'clone', remoteUrl: ENDPOINT, destinationPath: destination,
      transportMode: 'managed', credentialAccount: CLONE_ACCOUNT,
    });

    await expect(setupValue.service.execute(plan.operationId)).resolves.toMatchObject({
      state: 'failed', error: { code: 'UNKNOWN', message: 'Clone cleanup failed' },
    });
    await expect(fs.stat(destination)).rejects.toMatchObject({ code: 'ENOENT' });
    const quarantine = (await fs.readdir(parent)).find((name) => name.includes('.openchamber-quarantine-git_operation_one-'));
    expect(quarantine).toBeTruthy();
    await expect(fs.readFile(path.join(parent, quarantine, 'object', 'user-replacement'), 'utf8')).resolves.toBe('keep');
    expect(fsImpl.cp).not.toHaveBeenCalled();
  });
});

describe('createTrustedDirectoriesConfig', () => {
  // Git's own test switch makes it treat the checkout as owned by someone else.
  const foreignOwnerGit = (directory, globalConfig) => new Promise((resolve) => {
    execFile('git', ['status', '--porcelain'], {
      cwd: directory,
      env: { ...process.env, GIT_TEST_ASSUME_DIFFERENT_OWNER: '1', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: globalConfig },
    }, (error) => resolve(error ? error.code : 0));
  });

  it('copies only the trusted directories, and managed Git opens a foreign checkout with them', async () => {
    const fixture = await createLocalRepository();
    const globalConfig = path.join(fixture.parent, 'global-config');
    const unusual = 'C:\\odd "path"';
    for (const args of [['safe.directory', fixture.directory], ['safe.directory', unusual], ['credential.helper', 'store']]) {
      await execFileAsync('git', ['config', '--file', globalConfig, '--add', ...args]);
    }
    const trusted = createTrustedDirectoriesConfig({
      inheritedEnv: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: globalConfig },
      tmpdir: () => fixture.parent,
    });

    const file = await trusted();
    const copied = (await execFileAsync('git', ['config', '--file', file, '--get-all', 'safe.directory'])).stdout;
    expect(copied.split('\n').filter(Boolean)).toEqual([fixture.directory, unusual]);
    expect(await fs.readFile(file, 'utf8')).not.toContain('helper');
    expect(await foreignOwnerGit(fixture.directory, '/dev/null')).not.toBe(0);
    expect(await foreignOwnerGit(fixture.directory, file)).toBe(0);
  });

  it('answers null when the person trusts no directory', async () => {
    const fixture = await createLocalRepository();
    const trusted = createTrustedDirectoriesConfig({
      inheritedEnv: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' },
      tmpdir: () => fixture.parent,
    });

    await expect(trusted()).resolves.toBeNull();
  });
});
