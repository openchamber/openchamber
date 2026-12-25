import { randomUUID } from 'node:crypto';
import { configuredOutboundProxy } from '../outbound-proxy.js';
import { execGit } from '../git-process/index.js';
import { createGitCredentialBroker, GIT_CREDENTIAL_NONCE_ENV } from '../git/credential-broker.js';
import { normalizeGitRemoteEndpoint } from '../git/credential-resolver.js';
import { managedSshCommand } from '../git/managed-transport.js';
import { PATHSPEC_MODE_ENV_NAMES } from '../git/directory-entry.js';
import type { createGitCredentialResolver } from '../git/credential-resolver.js';

export interface CatalogGitIdentity {
  credentialId?: string | undefined;
  endpoint?: string;
  anonymous?: boolean;
  transport?: string;
}

export interface CatalogGitOptions {
  cwd?: string;
  timeoutMs?: number;
  maxBuffer?: number;
  identity?: CatalogGitIdentity | null | undefined;
  credentialResolver?: ReturnType<typeof createGitCredentialResolver> | undefined;
}

export interface GitResult {
  ok: boolean;
  stdout: string;
  stderr: string;
  message?: string;
  code?: number | null;
  signal?: string | null;
}

interface CatalogCloneOptions extends Pick<CatalogGitOptions, 'identity' | 'credentialResolver'> {
  cloneUrl: string;
  tempDir: string;
  timeoutMs: number;
  ref?: string | null;
}

export type CatalogCloneResult = { ok: true } | { ok: false; error: GitResult };

const isExitCode = (value: unknown): value is number => Number.isInteger(value);


const DEFAULT_TIMEOUT_MS = 60_000;
const DEFAULT_MAX_BUFFER = 4 * 1024 * 1024;

const isolatedGitEnvironment = (allowedProtocol: 'https' | 'ssh') => {
  const env = { ...process.env };
  for (const name of Object.keys(env)) {
    if (/^GIT_CONFIG(?:_|$)/i.test(name)
      || /^GIT_TRACE(?:2)?(?:_|$)/i.test(name)
      || /^(?:GIT_ASKPASS|SSH_ASKPASS|SSH_ASKPASS_REQUIRE|GIT_SSH|GIT_SSH_COMMAND|GIT_SSH_VARIANT|GIT_PROXY_COMMAND|SSH_AUTH_SOCK|HTTP_PROXY|HTTPS_PROXY|ALL_PROXY|NO_PROXY|http_proxy|https_proxy|all_proxy|no_proxy|NETRC|CURL_CA_BUNDLE|SSL_CERT_FILE|SSL_CERT_DIR)$/i.test(name)) {
      delete env[name];
    }
    if (/^(?:GIT_CURL_VERBOSE|GIT_REDIRECT_STDERR|GIT_SSL_CERT|GIT_SSL_KEY|GIT_SSL_CAINFO|GIT_SSL_CAPATH|GIT_SSL_CIPHER_LIST|GIT_SSL_VERSION|GIT_SSL_NO_VERIFY|GIT_SSL_CERT_PASSWORD_PROTECTED|SSLKEYLOGFILE)$/i.test(name)
      || /^CURL_/i.test(name)) {
      delete env[name];
    }
  }
  env.GIT_TERMINAL_PROMPT = '0';
  env.GIT_CONFIG_NOSYSTEM = '1';
  env.GIT_CONFIG_GLOBAL = process.platform === 'win32' ? 'NUL' : '/dev/null';
  env.GIT_ALLOW_PROTOCOL = allowedProtocol;
  if (allowedProtocol === 'https') {
    for (const name of Object.keys(env)) {
      if (['HOME', 'USERPROFILE', 'XDG_CONFIG_HOME', 'HOMEDRIVE', 'HOMEPATH'].includes(name.toUpperCase())) delete env[name];
    }
    env.HOME = env.USERPROFILE = env.XDG_CONFIG_HOME = process.platform === 'win32' ? 'NUL' : '/dev/null';
  }
  return env;
};

export function looksLikeAuthError(message: string) {
  const text = String(message || '');
  return (
    /permission denied/i.test(text) ||
    /publickey/i.test(text) ||
    /could not read from remote repository/i.test(text) ||
    /authentication failed/i.test(text) ||
    /selected git identity/i.test(text) ||
    /fatal: could not/i.test(text)
  );
}

export async function runGit(args: string[], options: CatalogGitOptions = {}): Promise<GitResult> {
  const cwd = options.cwd;
  const timeoutMs = options.timeoutMs !== undefined && Number.isFinite(options.timeoutMs) ? options.timeoutMs : DEFAULT_TIMEOUT_MS;
  const maxBuffer = options.maxBuffer !== undefined && Number.isFinite(options.maxBuffer) ? options.maxBuffer : DEFAULT_MAX_BUFFER;

  const identity = options.identity || null;
  const normalizedArgs = Array.isArray(args) ? args.slice() : [];

  let env: NodeJS.ProcessEnv = { ...process.env, GIT_TERMINAL_PROMPT: '0' };
  let credential: Awaited<ReturnType<ReturnType<typeof createGitCredentialResolver>['resolve']>> | undefined;
  let broker: ReturnType<typeof createGitCredentialBroker> | undefined;
  let lease: ReturnType<ReturnType<typeof createGitCredentialBroker>['issue']> | undefined;

  try {
    if (identity?.credentialId) {
      if (!options.credentialResolver || !identity.endpoint) {
        return { ok: false, stdout: '', stderr: '', message: 'Selected Git identity is unavailable' };
      }

      const operationId = randomUUID();
      try {
        credential = await options.credentialResolver.resolve({
          mode: 'managed',
          credentialId: identity.credentialId,
          endpoint: normalizeGitRemoteEndpoint(identity.endpoint),
          operationId,
          deadline: Date.now() + timeoutMs,
        });
      } catch {
        return { ok: false, stdout: '', stderr: '', message: 'Authentication failed for the selected Git identity' };
      }

      if ('transport' in credential && credential.transport === 'https') {
        broker = createGitCredentialBroker({ capacity: 1, ttlMs: timeoutMs });
        await broker.start();
        lease = broker.issue({ operationId, credential });
        env = isolatedGitEnvironment('https');
        env[GIT_CREDENTIAL_NONCE_ENV] = lease.env[GIT_CREDENTIAL_NONCE_ENV];
        normalizedArgs.unshift(
          '-c', 'credential.helper=',
          '-c', 'credential.useHttpPath=true',
          '-c', 'http.proxy=',
          '-c', 'http.sslVerify=true',
          '-c', 'http.followRedirects=false',
          '-c', 'http.extraHeader=',
          '-c', 'http.cookieFile=',
          '-c', 'credential.interactive=false',
          '-c', 'submodule.recurse=false',
          '-c', 'fetch.recurseSubmodules=false',
          ...lease.gitConfigArgs,
        );
      } else if ('transport' in credential && credential.transport === 'ssh') {
        env = isolatedGitEnvironment('ssh');
        normalizedArgs.unshift('-c', `core.sshCommand=${managedSshCommand(credential.key.privateKeyPath)}`);
      } else {
        return { ok: false, stdout: '', stderr: '', message: 'Selected Git identity cannot authenticate this repository' };
      }
    } else if (identity?.anonymous) {
      env = isolatedGitEnvironment('https');
      normalizedArgs.unshift(
        '-c', 'credential.helper=',
        '-c', 'http.proxy=',
        '-c', 'http.followRedirects=false',
        '-c', 'http.extraHeader=',
        '-c', 'http.cookieFile=',
        '-c', 'credential.interactive=false',
        '-c', 'submodule.recurse=false',
        '-c', 'fetch.recurseSubmodules=false',
      );
    } else if (identity) {
      return { ok: false, stdout: '', stderr: '', message: 'Selected Git identity is unavailable' };
    } else {
      const proxy = configuredOutboundProxy();
      if (proxy) normalizedArgs.unshift('-c', `http.proxy=${proxy}`, '-c', `remote.origin.proxy=${proxy}`);
    }
    for (const name of Object.keys(env)) if (PATHSPEC_MODE_ENV_NAMES.has(name.toUpperCase())) delete env[name];

    const { stdout, stderr } = await execGit('git', normalizedArgs, {
      cwd,
      env,
      windowsHide: true,
      timeout: timeoutMs,
      maxBuffer,
    });

    return { ok: true, stdout: stdout || '', stderr: stderr || '' };
  } catch (error) {
    const err = error instanceof Error ? error : new Error(String(error));
    const stdout = String(('stdout' in err ? err.stdout : undefined) ?? '');
    const stderr = String(('stderr' in err ? err.stderr : undefined) ?? '');
    const message = err.message;

    return {
      ok: false,
      stdout,
      stderr,
      message,
      code: 'code' in err && isExitCode(err.code) ? err.code : null,
      signal: !('signal' in err) || err.signal == null ? null : String(err.signal),
    };
  } finally {
    lease?.revoke();
    if (credential && 'transport' in credential && credential.transport === 'ssh') await credential.key.cleanup();
    if (broker) await broker.close();
  }
}

export async function assertGitAvailable(): Promise<{ ok: true } | { ok: false; error: { kind: 'gitUnavailable'; message: string } }> {
  const result = await runGit(['--version'], { timeoutMs: 5_000 });
  if (!result.ok) {
    return { ok: false, error: { kind: 'gitUnavailable', message: 'Git is not available in PATH' } };
  }
  return { ok: true };
}

export async function cloneRepo({ cloneUrl, identity, credentialResolver, tempDir, timeoutMs, ref = null }: CatalogCloneOptions): Promise<CatalogCloneResult> {
  const branch = ref ? ['--branch', ref] : [];
  const preferred = ['clone', '--depth', '1', '--filter=blob:none', '--no-checkout', ...branch, cloneUrl, tempDir];
  const fallback = ['clone', '--depth', '1', '--no-checkout', ...branch, cloneUrl, tempDir];

  const options = { identity, credentialResolver, timeoutMs };
  const result = await runGit(preferred, options);
  if (result.ok) return { ok: true };
  if (looksLikeAuthError(`${result.stderr || ''}\n${result.message || ''}`)) {
    return { ok: false, error: result };
  }

  const fallbackResult = await runGit(fallback, options);
  if (fallbackResult.ok) return { ok: true };

  return {
    ok: false,
    error: fallbackResult,
  };
}
