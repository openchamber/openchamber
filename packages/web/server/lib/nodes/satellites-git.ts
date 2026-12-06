import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import { directoryReachability } from '../directory-reachability/index.js';
import { REMOTE_MACHINES_BLOCKED_ERROR, areRemoteMachinesBlocked } from '../enterprise-mode.js';
import { GIT_LAUNCH_DIRECTORY, gitArgsIn } from '../git/git-launch.js';
import { redactGitText } from '../git/redaction.js';
import type { RemoteCredential } from '../git/remote-credential.js';
import { buildGitEnv, getGitBinary, getRemotes, resolveWorktreeTopLevel, runGitCommand } from '../git/service.js';
import type { SatelliteGit } from '../node-self/satellite.js';
import { parseSatelliteUrl, satelliteRemoteOf } from '../node-self/satellite-url.js';
import { repositoryIdentityOfRemotes } from '../projects/repository-identity.js';
import { runCommand } from '../spaces/run-command.js';

const GIT_TIMEOUT_MS = 60_000;
let leaseCredential: ((remoteUrl: string, cwd: string, base: NodeJS.ProcessEnv, timeoutMs: number) => Promise<RemoteCredential | null>) | null = null;

export const shareSatelliteCredentials = (lease: typeof leaseCredential) => { leaseCredential = lease; };

const noninteractiveGitEnv = async (cwd: string) => {
  const env = await buildGitEnv(cwd);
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
  fetch: async (directory, identity, signal, pinStart) => {
    const remote = satelliteRemoteOf(await getRemotes(directory));
    if (!remote || parseSatelliteUrl(remote.fetchUrl, remote.name === 'origin')?.identity !== identity) return { ok: false, message: 'The checkout no longer has the expected remote' };
    const { prefix } = await resolveWorktreeTopLevel(directory);
    if (prefix === undefined) return { ok: false, message: 'Could not locate the checkout in its repository' };
    const url = configValues(await runGitCommand(directory, ['config', '--get-all', `remote.${remote.name}.url`], { timeoutMs: 2_000 }))[0];
    if (!url) return { ok: false, message: 'The checkout no longer has the expected remote' };
    const refspecs = configValues(await runGitCommand(directory, ['config', '--get-all', `remote.${remote.name}.fetch`], { timeoutMs: 2_000 }));
    if (!pinStart) {
      const fetched = await runSatelliteGit(directory, ['fetch', '--prune', '--', url, ...refspecs], signal, url);
      return fetched.code === 0 ? { ok: true, prefix, start: null } : { ok: false, message: redactGitText(fetched.stderr).trim() || 'Git fetch failed' };
    }
    const remoteHead = await runSatelliteGit(directory, ['ls-remote', '--symref', '--', url, 'HEAD'], signal, url);
    if (remoteHead.code !== 0) return { ok: false, message: redactGitText(remoteHead.stderr).trim() || 'Could not read the remote default branch' };
    const branch = /^ref: refs\/heads\/([^\t\r\n]+)\tHEAD\r?$/m.exec(remoteHead.stdout)?.[1];
    if (!branch) return { ok: false, message: 'The remote has no default branch' };
    const ref = `refs/openchamber/satellite-base/${randomUUID()}`;
    try {
      const fetched = await runSatelliteGit(directory, ['fetch', '--no-write-fetch-head', ...refspecs.map((refspec) => `--refmap=${refspec}`), '--', url, `+refs/heads/${branch}:${ref}`], signal, url);
      if (fetched.code !== 0) return { ok: false, message: redactGitText(fetched.stderr).trim() || 'Git fetch failed' };
      const verified = await runGitCommand(directory, ['rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`], { timeoutMs: 2_000 });
      if (!verified.success) return { ok: false, message: 'The remote default branch was not fetched' };
      return { ok: true, prefix, start: { commit: verified.stdout.trim(), ref: `refs/remotes/${remote.name}/${branch}` } };
    } finally {
      await runGitCommand(directory, ['update-ref', '-d', ref], { timeoutMs: 2_000 });
    }
  },
  identityOf: async (directory) => repositoryIdentityOfRemotes(await getRemotes(directory)),
  topLevel: async (directory) => {
    const result = await runGitCommand(directory, ['rev-parse', '--show-toplevel']);
    return result.success ? result.stdout.trim() || null : null;
  },
};
