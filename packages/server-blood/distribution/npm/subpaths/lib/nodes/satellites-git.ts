import { createHash } from 'node:crypto';
import { mkdtemp, rename, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { binding } from '../../native.js';
import { directoryReachability } from '../directory-reachability/index.js';
import { areRemoteMachinesBlocked, REMOTE_MACHINES_BLOCKED_ERROR } from '../enterprise-mode.js';
import { GIT_LAUNCH_DIRECTORY, gitArgsIn } from '../git/git-launch.js';
import { withoutNoglob } from '../git/network-env.js';
import { normalizeGitOutputPath } from '../git/output-path.js';
import { redactGitText } from '../git/redaction.js';
import { createRemoteCredentials } from '../git/remote-credential.js';
import { buildGitEnv, getGitBinary, getRemotes, resolveWorktreeTopLevel, runGitCommand } from '../git/service.js';
import { parseSatelliteUrl, satelliteRemoteOf } from '../node-self/satellite-url.js';
import { repositoryIdentityOfRemotes } from '../projects/repository-identity.js';
import { isString } from '../shared/object-guards.js';
import { runCommand } from '../spaces/run-command.js';
import type * as API from '../../../contracts/lib/nodes/satellites-git.js';

const plan = binding<(configured: string[], base: string | null) => string[][]>('spaces.satelliteFetches');
const timeoutMs = 60000;
const quick = { timeoutMs: 2000 };
let lease: Parameters<typeof API.shareSatelliteCredentials>[0] = null;
export const shareSatelliteCredentials: typeof API.shareSatelliteCredentials = value => { lease = value; };
export const configureSatelliteCredentials: typeof API.configureSatelliteCredentials = (accounts, readSettings) =>
  shareSatelliteCredentials(createRemoteCredentials({
    accounts,
    async readDefaultIdentityId() {
      const { defaultGitIdentityId: id } = await readSettings();
      return isString(id) && id || null;
    },
  }));

const failed = (message: string) => ({ ok: false as const, message });
const moved = () => failed('The checkout no longer has the expected remote');
const startRef = (identity: string) => `refs/openchamber/satellite-start/${createHash('sha256').update(identity).digest('hex')}`;
async function lines(directory: string, key: string) {
  const { success, stdout } = await runGitCommand(directory, ['config', '--get-all', key], quick);
  return success ? stdout.split(/\r?\n/).filter(Boolean) : [];
}
async function commitOf(directory: string, ref: string) {
  const { success, stdout } = await runGitCommand(directory, ['rev-parse', '--verify', '--quiet', '--end-of-options', `${ref}^{commit}`], quick);
  return success ? stdout.trim() : null;
}
async function environment(cwd: string) {
  const env = withoutNoglob(await buildGitEnv(cwd));
  let ssh = env.GIT_SSH_COMMAND;
  ssh ||= (await runGitCommand(cwd, ['config', '--get', 'core.sshCommand'], { env, ...quick })).stdout.trim();
  ssh ||= env.GIT_SSH ? `'${env.GIT_SSH.replaceAll("'", "'\\''")}'` : 'ssh';
  return Object.assign(env, {
    GIT_TERMINAL_PROMPT: '0', GIT_ASKPASS: 'false', SSH_ASKPASS: 'false', SSH_ASKPASS_REQUIRE: 'never', GCM_INTERACTIVE: 'never',
    GIT_ALLOW_PROTOCOL: 'https:http:ssh', GIT_SSH_COMMAND: `${ssh} -oBatchMode=yes -oConnectTimeout=15`,
  });
}
async function run(cwd: string, args: string[], signal: AbortSignal, fallback: string, url?: string) {
  await directoryReachability.assertReachable(cwd);
  const env = await environment(cwd);
  if (areRemoteMachinesBlocked()) throw new Error(REMOTE_MACHINES_BLOCKED_ERROR);
  const target = url && (await runGitCommand(cwd, ['ls-remote', '--get-url', '--', url], { env, ...quick })).stdout.trim();
  const credential = url && target === url ? await lease?.(url, cwd, env, timeoutMs).catch(() => null) : null;
  try {
    const result = await runCommand(getGitBinary(), gitArgsIn(cwd, [...credential?.args ?? [], ...args]), {
      cwd: GIT_LAUNCH_DIRECTORY, env: credential?.env ?? env, signal, timeoutMs, killTree: true, keepTail: true,
    });
    const message = redactGitText(redactGitText(result.stderr, { secrets: credential?.secrets ?? [] })).trim();
    return { ok: result.code === 0, stdout: result.stdout, message: message || fallback };
  } finally { await credential?.release().catch(() => undefined); }
}

export const satelliteGit: typeof API.satelliteGit = {
  async clone(url, directory, signal) {
    if (!parseSatelliteUrl(url)) return failed('Invalid satellite clone address');
    const parent = dirname(directory);
    const staging = await mkdtemp(join(parent, '.openchamber-clone-'));
    try {
      const cloned = await run(parent, ['clone', '--no-checkout', '--origin', 'origin', '--', url, staging], signal, 'Git clone failed', url);
      if (!cloned.ok) return failed(cloned.message);
      signal.throwIfAborted();
      const refs = await runGitCommand(staging, ['for-each-ref', '--count=1', '--format=x'], quick);
      if (refs.stdout.trim()) {
        const checkout = await run(staging, ['checkout', '--force'], signal, 'Git checkout failed');
        if (!checkout.ok) return failed(checkout.message);
      }
      signal.throwIfAborted();
      await rename(staging, directory);
      return { ok: true };
    } finally { await rm(staging, { recursive: true, force: true }); }
  },
  async fetch(directory, identity, signal) {
    const remote = satelliteRemoteOf(await getRemotes(directory));
    if (!remote || parseSatelliteUrl(remote.fetchUrl, remote.name === 'origin')?.identity !== identity) return moved();
    const { prefix } = await resolveWorktreeTopLevel(directory);
    if (prefix === undefined) return failed('Could not locate the checkout in its repository');
    const [url] = await lines(directory, `remote.${remote.name}.url`);
    if (!url) return moved();
    const configured = await lines(directory, `remote.${remote.name}.fetch`);
    const head = await run(directory, ['ls-remote', '--symref', '--', url, 'HEAD'], signal, 'Could not read the remote default branch', url);
    if (!head.ok) return failed(head.message);
    const branch = /^ref: refs\/heads\/([^\t\r\n]+)\tHEAD\r?$/m.exec(head.stdout)?.[1];
    const ref = startRef(identity);
    for (const refspecs of plan(configured, branch ? `+refs/heads/${branch}:${ref}` : null)) {
      if (!refspecs.length) continue;
      const options = ['--prune', '--no-write-fetch-head', '--no-recurse-submodules', '--refmap='];
      const fetched = await run(directory, ['fetch', ...options, '--', url, ...refspecs], signal, 'Git fetch failed', url);
      if (!fetched.ok) return failed(fetched.message);
    }
    if (!branch) return { ok: true, prefix, start: null };
    const commit = await commitOf(directory, ref);
    if (!commit) return failed('The remote default branch was not fetched');
    return { ok: true, prefix, start: { commit, ref: `refs/remotes/${remote.name}/${branch}` } };
  },
  async localStart(directory, identity, requested) {
    const ref = requested ?? 'HEAD';
    const commit = (requested ? null : await commitOf(directory, startRef(identity))) ?? await commitOf(directory, ref);
    return commit ? { commit, ref } : null;
  },
  identityOf: async directory => repositoryIdentityOfRemotes(await getRemotes(directory)),
  async topLevel(directory) {
    const { success, stdout } = await runGitCommand(directory, ['rev-parse', '--show-toplevel']);
    return success && normalizeGitOutputPath(stdout.trim()) || null;
  },
};
