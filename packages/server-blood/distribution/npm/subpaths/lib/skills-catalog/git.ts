import { randomUUID } from 'node:crypto';
import { binding } from '../../native.js';
import { configuredOutboundProxy } from '../outbound-proxy.js';
import { execGit } from '../git-process/index.js';
import { createGitCredentialBroker, GIT_CREDENTIAL_NONCE_ENV } from '../git/credential-broker.js';
import { normalizeGitRemoteEndpoint } from '../git/credential-resolver.js';
import { isolateManagedHome, managedSshCommand } from '../git/managed-transport.js';
import { PATHSPEC_MODE_ENV_NAMES } from '../git/directory-entry.js';
import type { CatalogGitOptions, CatalogCloneResult, GitResult, cloneRepo as Clone } from '../../../contracts/lib/skills-catalog/git.js';
export type { CatalogGitOptions, CatalogCloneResult, GitResult } from '../../../contracts/lib/skills-catalog/git.js';

type Broker = ReturnType<typeof createGitCredentialBroker>;
type Credential = Awaited<ReturnType<NonNullable<CatalogGitOptions['credentialResolver']>['resolve']>>;
const authError = binding<(message: string) => boolean>('catalog.authError');
const blocked = binding<(key: string) => boolean>('catalog.gitBlocked');
const config = binding<(managed: boolean) => string[]>('catalog.gitConfig');
const cloneArgs = binding<(url: string, dir: string, ref: string | null | undefined, filter: boolean) => string[]>('catalog.cloneArgs');

export const looksLikeAuthError = (message: string) => authError(String(message || ''));

function environment(protocol?: 'https' | 'ssh') {
  const env: NodeJS.ProcessEnv = { ...process.env, GIT_TERMINAL_PROMPT: '0' };
  for (const key of Object.keys(env)) {
    const name = key.toUpperCase();
    if (PATHSPEC_MODE_ENV_NAMES.has(name) || (protocol && blocked(name))) delete env[key];
  }
  if (protocol) {
    env.GIT_ALLOW_PROTOCOL = protocol;
    env.GIT_CONFIG_NOSYSTEM = '1';
    env.GIT_CONFIG_GLOBAL = process.platform === 'win32' ? 'NUL' : '/dev/null';
    if (protocol === 'https') isolateManagedHome(env, process.platform);
  }
  return env;
}

export async function runGit(args: string[], options: CatalogGitOptions = {}): Promise<GitResult> {
  const { identity, cwd, credentialResolver } = options;
  const timeout = options.timeoutMs !== undefined && Number.isFinite(options.timeoutMs) ? options.timeoutMs : 60_000;
  const maxBuffer = options.maxBuffer !== undefined && Number.isFinite(options.maxBuffer) ? options.maxBuffer : 4194304;
  const command = Array.isArray(args) ? [...args] : [];
  const failure = (message = 'Selected Git identity is unavailable') => ({ ok: false, stdout: '', stderr: '', message });
  let credential: Credential | undefined;
  let broker: Broker | undefined;
  let lease: ReturnType<Broker['issue']> | undefined;
  let env: NodeJS.ProcessEnv;
  try {
    if (!identity) {
      env = environment();
      const proxy = configuredOutboundProxy();
      if (proxy) command.unshift('-c', `http.proxy=${proxy}`, '-c', `remote.origin.proxy=${proxy}`);
    } else if (identity.credentialId) {
      if (!credentialResolver || !identity.endpoint) return failure();
      const operationId = randomUUID();
      try {
        credential = await credentialResolver.resolve({
          operationId, mode: 'managed', credentialId: identity.credentialId,
          endpoint: normalizeGitRemoteEndpoint(identity.endpoint), deadline: Date.now() + timeout,
        });
      } catch {
        return failure('Authentication failed for the selected Git identity');
      }
      if (!('transport' in credential)) return failure('Selected Git identity cannot authenticate this repository');
      env = environment(credential.transport);
      if (credential.transport === 'https') {
        broker = createGitCredentialBroker({ ttlMs: timeout, capacity: 1 });
        await broker.start();
        lease = broker.issue({ operationId, credential });
        env[GIT_CREDENTIAL_NONCE_ENV] = lease.env[GIT_CREDENTIAL_NONCE_ENV];
        command.unshift(...config(true), ...lease.gitConfigArgs);
      } else if (credential.transport === 'ssh') {
        command.unshift('-c', `core.sshCommand=${managedSshCommand(credential.key.privateKeyPath)}`);
      } else {
        return failure('Selected Git identity cannot authenticate this repository');
      }
    } else if (identity.anonymous) {
      env = environment('https');
      command.unshift(...config(false));
    } else {
      return failure();
    }
    const { stdout, stderr } = await execGit('git', command, { cwd, env, windowsHide: true, timeout, maxBuffer });
    return { ok: true, stdout: stdout || '', stderr: stderr || '' };
  } catch (cause) {
    const err = cause instanceof Error ? cause : new Error(String(cause));
    return {
      ok: false, message: err.message, stdout: String('stdout' in err ? err.stdout ?? '' : ''),
      stderr: String('stderr' in err ? err.stderr ?? '' : ''),
      code: 'code' in err && typeof err.code === 'number' && Number.isInteger(err.code) ? err.code : null,
      signal: 'signal' in err && err.signal != null ? String(err.signal) : null,
    };
  } finally {
    lease?.revoke();
    if (credential && 'transport' in credential && credential.transport === 'ssh') await credential.key.cleanup();
    await broker?.close();
  }
}

export async function assertGitAvailable() {
  const git = await runGit(['--version'], { timeoutMs: 5000 });
  return git.ok ? { ok: true } as const
    : { ok: false, error: { kind: 'gitUnavailable', message: 'Git is not available in PATH' } } as const;
}

export async function cloneRepo({ cloneUrl, tempDir, ref, timeoutMs, identity, credentialResolver }: Parameters<typeof Clone>[0]): Promise<CatalogCloneResult> {
  const clone = (filtered: boolean) => runGit(cloneArgs(cloneUrl, tempDir, ref, filtered), { timeoutMs, identity, credentialResolver });
  let result = await clone(true);
  if (!result.ok && !looksLikeAuthError(`${result.stderr}\n${result.message || ''}`)) result = await clone(false);
  return result.ok ? { ok: true } : { ok: false, error: result };
}
