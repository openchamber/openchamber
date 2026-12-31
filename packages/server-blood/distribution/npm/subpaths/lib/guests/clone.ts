import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import os from 'node:os';
import { join } from 'node:path';
import { binding } from '../../native.js';
import { spawnGit, type GitProcess } from '../git-process/index.js';
import { leaseAccountHttpsCredential } from '../git/remote-credential.js';
import { managedEnvironment } from '../git/managed-transport.js';
import { isString } from './input-guards.js';
import type * as API from '../../../contracts/lib/guests/clone.js';
export type { AddressLookup, CloneResult, GuestGitAccounts, GuestGitNetwork, ResolvedAddress } from '../../../contracts/lib/guests/clone.js';

const allowed = binding<(host: string, version: typeof isIP) => boolean>('spaces.hostAllowed');
export const isAllowedInstallHost = (hostname: string) => allowed(hostname, isIP);
const source = binding<{
  (mode: 'https' | 'ssh' | 'zip', url: string, version: typeof isIP, check: typeof allowedHost): boolean;
  (mode: 'install', url: string, version: typeof isIP, check: typeof allowedHost): ReturnType<typeof API.parseGitInstallUrl>;
}>('spaces.gitSource');
const allowedHost = isAllowedInstallHost;
export const isGitRef = binding<typeof API.isGitRef>('spaces.gitRef');
export const isHttpsZipUrl = (value: string) => source('zip', value, isIP, allowedHost);
export const parseGitInstallUrl = (value: string) => source('install', value, isIP, allowedHost);
const addressOf = (address: string): API.ResolvedAddress => ({ address, family: isIP(address) === 6 ? 6 : 4 });
export const resolveInstallAddresses: typeof API.resolveInstallAddresses = async (hostname, lookup = dnsLookup) => {
  const host = hostname.replace(/^\[|\]$/g, '');
  if (!allowedHost(host)) return null;
  if (isIP(host)) return [addressOf(host)];
  try {
    const entries = await lookup(host, { all: true });
    if (!entries.length || entries.some(entry => !allowedHost(entry.address))) return null;
    return entries.map(entry => addressOf(entry.address));
  } catch { return null; }
};

const timeout = 60_000;
type Result = Awaited<ReturnType<typeof API.runGit>>;
export const runGit: typeof API.runGit = (args, {
  gitBinary = 'git', cwd, timeoutMs = timeout, capture = false, env, baseEnv = process.env, spawnImpl = spawnGit,
} = {}) => new Promise<Result>(resolve => {
  let processHandle: GitProcess;
  try {
    processHandle = spawnImpl(gitBinary, args, {
      windowsHide: true, cwd, stdio: ['ignore', capture ? 'pipe' : 'ignore', 'pipe'],
      env: { ...baseEnv, ...env, GIT_TERMINAL_PROMPT: '0', GIT_ASKPASS: 'echo' },
    });
  } catch { resolve({ ok: false }); return; }
  const output: Buffer[] = [];
  let tail = Buffer.alloc(0);
  if (capture) processHandle.stdout?.on('data', data => output.push(data));
  processHandle.stderr?.on('data', data => { tail = Buffer.concat([tail, data]).subarray(-4096); });
  let force: NodeJS.Timeout | undefined;
  const deadline = setTimeout(() => {
    processHandle.kill('SIGTERM');
    force = setTimeout(() => {
      processHandle.kill('SIGKILL');
      resolve({ ok: false });
    }, 3000);
  }, timeoutMs);
  const done = (result: Result) => {
    clearTimeout(deadline);
    clearTimeout(force);
    resolve(result);
  };
  processHandle.on('error', () => done({ ok: false }));
  processHandle.on('close', status => done(status === 0
    ? { ok: true, stdout: Buffer.concat(output).toString() } : { ok: false, stderr: tail.toString() }));
});
function quote(value: string) {
  const file = value.startsWith('~/') ? join(os.homedir(), value.slice(2)) : value;
  const path = process.platform === 'win32' ? file.replaceAll('\\', '/') : file;
  return `'${path.replaceAll("'", "'\\''")}'`;
}
export const prepareGuestGitNetwork: typeof API.prepareGuestGitNetwork = async (url, {
  gitIdentityId, gitAccounts, timeoutMs = timeout,
} = {}) => {
  let command = process.env.GIT_SSH_COMMAND?.trim();
  let account;
  if (gitIdentityId && gitIdentityId !== 'global') {
    const identities = await import('../git/identity-storage.js');
    const stored = identities.getProfile(gitIdentityId);
    if (!stored) return null;
    if (isString(stored.sshKey) && stored.sshKey) command = `ssh -i ${quote(stored.sshKey)} -o IdentitiesOnly=yes`;
    const profile = identities.toPublicGitIdentityProfile(stored);
    if (profile.transport === 'account') account = profile.account;
  }
  if (source('ssh', url, isIP, allowedHost)) {
    if (!command) {
      const { getGlobalIdentity } = await import('../git/index.js');
      command = (await getGlobalIdentity()).sshCommand || (process.env.GIT_SSH ? quote(process.env.GIT_SSH) : 'ssh');
    }
    return { args: [], env: { GIT_SSH_VARIANT: 'ssh', GIT_SSH_COMMAND: `${command} -o BatchMode=yes -o StrictHostKeyChecking=accept-new` } };
  }
  const https = source('https', url, isIP, allowedHost);
  const args = https ? ['-c', 'http.followRedirects=false'] : [];
  if (!account) return command ? { args, env: { GIT_SSH_COMMAND: command } } : { args };
  if (!https || !gitAccounts) return null;
  const lease = await leaseAccountHttpsCredential(url, account, gitAccounts, timeoutMs);
  return lease && { args: lease.args.concat(args), env: lease.env,
    baseEnv: managedEnvironment(process.env, process.platform), release: lease.release };
};
export const runGitNetwork: typeof API.runGitNetwork = async (args, options) => {
  const initial = await runGit(args, options);
  if (initial.ok) return initial;
  const backend = /Unsupported SSL backend[\s\S]*?Supported SSL backends:\s*([\w-]+)/i.exec(initial.stderr ?? '')?.[1];
  const result = backend ? await runGit(['-c', `http.sslBackend=${backend}`, ...args], options) : initial;
  if (!result.ok) console.warn('[guests] git network command failed:', result.stderr?.trim() || 'no output');
  return result;
};
export const isGitAuthFailure = (stderr?: string) =>
  /Authentication failed|could not read (?:Username|Password)|Invalid username or (?:password|token)|HTTP Basic: Access denied|Permission denied \(publickey/i.test(stderr ?? '');
const failed = (stderr?: string): API.CloneResult => ({ ok: false, code: isGitAuthFailure(stderr) ? 'clone-auth-failed' : 'clone-failed' });
export const cloneGitRepository: typeof API.cloneGitRepository = async (url, dest, {
  gitBinary = 'git', timeoutMs = timeout, ref, commit, gitAccounts, gitIdentityId,
} = {}) => {
  if (ref !== undefined && !isGitRef(ref)) return failed();
  const network = await prepareGuestGitNetwork(url, { gitIdentityId, gitAccounts, timeoutMs }).catch(() => null);
  if (!network) return failed();
  const local = { gitBinary, timeoutMs };
  const remote = { ...local, env: network.env, baseEnv: network.baseEnv };
  try {
    if (commit === undefined) {
      const args = [...network.args, 'clone', '--depth', '1', ...(ref ? ['--branch', ref] : []), '--', url, dest];
      const result = await runGitNetwork(args, remote);
      return result.ok ? { ok: true } : failed(result.stderr);
    }
    if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(commit)) return failed();
    const format = commit.length === 64 ? ['--object-format=sha256'] : [];
    if (!(await runGit(['init', '--quiet', '--template=', ...format, dest], local)).ok) return failed();
    const git = ['-C', dest];
    const fetch = (target: string, ...options: string[]) =>
      runGit([...network.args, ...git, 'fetch', ...options, '--no-tags', '--', url, target], remote);
    const pinned = await fetch(commit, '--depth=1');
    if (!pinned.ok) return failed(pinned.stderr);
    const head = await runGit([...git, 'rev-parse', 'FETCH_HEAD'], { ...local, capture: true });
    if (!head.ok || head.stdout.trim() !== commit) return failed();
    const tip = await fetch(ref ?? 'HEAD');
    if (!tip.ok) return failed(tip.stderr);
    if (!(await runGit([...git, 'merge-base', '--is-ancestor', commit, 'FETCH_HEAD'], local)).ok) return failed();
    return (await runGit([...git, 'checkout', '--quiet', '--detach', commit], local)).ok ? { ok: true } : failed();
  } finally { await network.release?.(); }
};
