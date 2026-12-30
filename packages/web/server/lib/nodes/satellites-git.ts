import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import { directoryReachability } from '../directory-reachability/index.js';
import { REMOTE_MACHINES_BLOCKED_ERROR, areRemoteMachinesBlocked } from '../enterprise-mode.js';
import { GIT_LAUNCH_DIRECTORY, gitArgsIn } from '../git/git-launch.js';
import { withoutNoglob } from '../git/network-env.js';
import { normalizeGitOutputPath } from '../git/output-path.js';
import { redactGitText } from '../git/redaction.js';
import { createRemoteCredentials, type ManagedGitAccounts, type RemoteCredential } from '../git/remote-credential.js';
import { buildGitEnv, getGitBinary, getRemotes, resolveWorktreeTopLevel, runGitCommand } from '../git/service.js';
import type { SatelliteGit } from '../node-self/satellite.js';
import { parseSatelliteUrl, satelliteRemoteOf } from '../node-self/satellite-url.js';
import { repositoryIdentityOfRemotes } from '../projects/repository-identity.js';
import { isString } from '../shared/object-guards.js';
import { runCommand } from '../spaces/run-command.js';

const GIT_TIMEOUT_MS = 60_000;
let leaseCredential: ((remoteUrl: string, cwd: string, base: NodeJS.ProcessEnv, timeoutMs: number) => Promise<RemoteCredential | null>) | null = null;

export const shareSatelliteCredentials = (lease: typeof leaseCredential) => { leaseCredential = lease; };

export const configureSatelliteCredentials = (accounts: ManagedGitAccounts, readSettings: () => Promise<{ defaultGitIdentityId?: unknown }>) => {
  shareSatelliteCredentials(createRemoteCredentials({
    accounts,
    readDefaultIdentityId: async () => {
      const { defaultGitIdentityId } = await readSettings();
      return isString(defaultGitIdentityId) && defaultGitIdentityId ? defaultGitIdentityId : null;
    },
  }));
};

const noninteractiveGitEnv = async (cwd: string) => {
  const env = withoutNoglob(await buildGitEnv(cwd));
  const configured = env.GIT_SSH_COMMAND || (await runGitCommand(cwd, ['config', '--get', 'core.sshCommand'], { env, timeoutMs: 2_000 })).stdout.trim();
  const ssh = configured || (env.GIT_SSH ? `'${env.GIT_SSH.replace(/'/g, "'\\''")}'` : 'ssh');
  return Object.assign(env, {
    GIT_TERMINAL_PROMPT: '0',
    GIT_ASKPASS: 'false',
    SSH_ASKPASS: 'false',
    SSH_ASKPASS_REQUIRE: 'never',
    GCM_INTERACTIVE: 'never',
    GIT_SSH_COMMAND: `${ssh} -oBatchMode=yes -oConnectTimeout=15`,
    GIT_ALLOW_PROTOCOL: 'https:http:ssh',
  });
};

const configValues = (result: { success: boolean; stdout: string }) => (result.success ? result.stdout.split(/\r?\n/).filter(Boolean) : []);

const baseRef = (identity: string) => `refs/openchamber/satellite-start/${createHash('sha256').update(identity).digest('hex')}`;

const localCommit = async (directory: string, ref: string) => {
  const result = await runGitCommand(directory, ['rev-parse', '--verify', '--quiet', '--end-of-options', `${ref}^{commit}`], { timeoutMs: 2_000 });
  return result.success ? result.stdout.trim() : null;
};

async function runSatelliteGit(cwd: string, args: string[], signal: AbortSignal, remoteUrl: string | null) {
  await directoryReachability.assertReachable(cwd);
  const env = await noninteractiveGitEnv(cwd);
  if (areRemoteMachinesBlocked()) throw new Error(REMOTE_MACHINES_BLOCKED_ERROR);
  const rewritten = remoteUrl !== null && (await runGitCommand(cwd, ['ls-remote', '--get-url', '--', remoteUrl], { env, timeoutMs: 2_000 })).stdout.trim() !== remoteUrl;
  const credential = remoteUrl && !rewritten ? await leaseCredential?.(remoteUrl, cwd, env, GIT_TIMEOUT_MS).catch(() => null) ?? null : null;
  try {
    const result = await runCommand(getGitBinary(), gitArgsIn(cwd, [...credential?.args ?? [], ...args]), { cwd: GIT_LAUNCH_DIRECTORY, env: credential?.env ?? env, signal, timeoutMs: GIT_TIMEOUT_MS, killTree: true, keepTail: true });
    return { ...result, stderr: redactGitText(result.stderr, { secrets: credential?.secrets ?? [] }) };
  } finally {
    await credential?.release().catch(() => undefined);
  }
}

export const satelliteGit: SatelliteGit = {
  clone: async (cloneUrl, directory, signal) => {
    if (!parseSatelliteUrl(cloneUrl)) return { ok: false, message: 'Invalid satellite clone address' };
    const parent = path.dirname(directory);
    const staging = await fs.mkdtemp(path.join(parent, '.openchamber-clone-'));
    try {
      const result = await runSatelliteGit(parent, ['clone', '--no-checkout', '--origin', 'origin', '--', cloneUrl, staging], signal, cloneUrl);
      if (result.code !== 0) return { ok: false, message: redactGitText(result.stderr).trim() || 'Git clone failed' };
      signal.throwIfAborted();
      const empty = !(await runGitCommand(staging, ['for-each-ref', '--count=1', '--format=x'], { timeoutMs: 2_000 })).stdout.trim();
      const checkout = empty ? null : await runSatelliteGit(staging, ['checkout', '--force'], signal, null);
      if (checkout && checkout.code !== 0) return { ok: false, message: redactGitText(checkout.stderr).trim() || 'Git checkout failed' };
      signal.throwIfAborted();
      await fs.rename(staging, directory);
      return { ok: true };
    } finally {
      await fs.rm(staging, { recursive: true, force: true });
    }
  },
  fetch: async (directory, identity, signal) => {
    const remote = satelliteRemoteOf(await getRemotes(directory));
    if (!remote || parseSatelliteUrl(remote.fetchUrl, remote.name === 'origin')?.identity !== identity) return { ok: false, message: 'The checkout no longer has the expected remote' };
    const { prefix } = await resolveWorktreeTopLevel(directory);
    if (prefix === undefined) return { ok: false, message: 'Could not locate the checkout in its repository' };
    const url = configValues(await runGitCommand(directory, ['config', '--get-all', `remote.${remote.name}.url`], { timeoutMs: 2_000 }))[0];
    if (!url) return { ok: false, message: 'The checkout no longer has the expected remote' };
    const configured = configValues(await runGitCommand(directory, ['config', '--get-all', `remote.${remote.name}.fetch`], { timeoutMs: 2_000 }));
    const tracking = configured.filter((refspec) => refspec.split(':')[1]?.startsWith('refs/remotes/'));
    const exclusions = configured.filter((refspec) => refspec.startsWith('^'));
    const remoteHead = await runSatelliteGit(directory, ['ls-remote', '--symref', '--', url, 'HEAD'], signal, url);
    if (remoteHead.code !== 0) return { ok: false, message: redactGitText(remoteHead.stderr).trim() || 'Could not read the remote default branch' };
    const branch = /^ref: refs\/heads\/([^\t\r\n]+)\tHEAD\r?$/m.exec(remoteHead.stdout)?.[1];
    const ref = baseRef(identity);
    const defaultRefspec = branch ? [`+refs/heads/${branch}:${ref}`] : [];
    const fetch = (refspecs: string[]) => runSatelliteGit(directory, ['fetch', '--prune', '--no-write-fetch-head', '--no-recurse-submodules', '--refmap=', '--', url, ...refspecs], signal, url);
    const separateDefault = tracking.length > 0 && exclusions.length > 0;
    const refspecs = separateDefault ? [...tracking, ...exclusions] : [...tracking, ...defaultRefspec];
    if (refspecs.length > 0) {
      const fetched = await fetch(refspecs);
      if (fetched.code !== 0) return { ok: false, message: redactGitText(fetched.stderr).trim() || 'Git fetch failed' };
    }
    if (!branch) return { ok: true, prefix, start: null };
    if (separateDefault) {
      const fetched = await fetch(defaultRefspec);
      if (fetched.code !== 0) return { ok: false, message: redactGitText(fetched.stderr).trim() || 'Git fetch failed' };
    }
    const commit = await localCommit(directory, ref);
    return commit ? { ok: true, prefix, start: { commit, ref: `refs/remotes/${remote.name}/${branch}` } } : { ok: false, message: 'The remote default branch was not fetched' };
  },
  localStart: async (directory, identity, startRef) => {
    const ref = startRef ?? 'HEAD';
    const base = startRef ? null : await localCommit(directory, baseRef(identity));
    const commit = base ?? await localCommit(directory, ref);
    return commit ? { commit, ref } : null;
  },
  identityOf: async (directory) => repositoryIdentityOfRemotes(await getRemotes(directory)),
  topLevel: async (directory) => {
    const result = await runGitCommand(directory, ['rev-parse', '--show-toplevel']);
    return result.success ? normalizeGitOutputPath(result.stdout.trim()) || null : null;
  },
};
