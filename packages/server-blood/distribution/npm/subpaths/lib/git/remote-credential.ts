import { randomUUID } from 'node:crypto';
import { binding } from '../../native.js';
import { createGitCredentialBroker } from './credential-broker.js';
import { createHttpsCredentialReference, createSshCredentialReference, normalizeGitRemoteEndpoint } from './credential-resolver.js';
import { getProfiles, toPublicGitIdentityProfile } from './identity-storage.js';
import { applyManagedSshKey, isolateManagedHome, isUrlRewriteKey, managedBaseConfigArgs, managedConfigKeysArgs,
  managedEnvironment, managedHttpsConfigEnv } from './managed-transport.js';
import { runGitCommand } from './service.js';
export type { ManagedGitAccounts, RemoteCredential } from '../../../contracts/lib/git/remote-credential.js';

type API = typeof import('../../../contracts/lib/git/remote-credential.js');
type Propose = API['proposeRemoteIdentity'];
function hostname(value: string) {
  const scp = /^(?:[^/@]+@)?([^/:]+):(?!\/\/)/.exec(value);
  if (scp?.[1]) return scp[1].toLowerCase();
  try { return new URL(value).hostname.toLowerCase() || null; }
  catch { return null; }
}
const choose = binding<(...args: [...Parameters<Propose>, typeof hostname]) => ReturnType<Propose>>('git.remoteIdentity');
export const proposeRemoteIdentity: Propose = (profiles, url, preferred) => choose(profiles, url, preferred, hostname);

export const leaseAccountHttpsCredential: API['leaseAccountHttpsCredential'] = async (url, account, accounts, timeoutMs, keys = []) => {
  const stored = await accounts.readAccount(account);
  if (!stored || stored.credentialId !== account.accountId) return null;
  const operationId = randomUUID();
  const credential = await accounts.credentialResolver.resolve({
    mode: 'managed', operationId,
    credentialId: createHttpsCredentialReference({ provider: account.provider, instance: account.instance,
      credentialId: stored.credentialId, credentialRevision: stored.credentialRevision, providerUserId: stored.providerUserId }),
    endpoint: normalizeGitRemoteEndpoint(url), deadline: Date.now() + timeoutMs,
  });
  if (!('transport' in credential) || credential.transport !== 'https') return null;
  const broker = createGitCredentialBroker({ ttlMs: timeoutMs, capacity: 1 });
  await broker.start();
  try {
    const lease = broker.issue({ operationId, credential });
    return {
      args: [...lease.gitConfigArgs],
      env: { ...lease.env, ...managedHttpsConfigEnv(url, keys), GIT_ALLOW_PROTOCOL: 'https' },
      secrets: [credential.password, ...lease.redactionSecrets ?? []],
      async release() {
        lease.revoke();
        await broker.close().catch(() => undefined);
      },
    };
  } catch (error) {
    await broker.close();
    throw error;
  }
};

export const createRemoteCredentials: API['createRemoteCredentials'] = ({ accounts, readDefaultIdentityId, platform = process.platform }) =>
  async (url, cwd, base, timeoutMs) => {
    const profile = proposeRemoteIdentity(getProfiles().map(toPublicGitIdentityProfile), url, await readDefaultIdentityId());
    const ssh = profile?.transport === 'ssh' && profile.sshCredentialId;
    const account = profile?.transport === 'account' && profile.account;
    if (!ssh && !account) return null;
    const env = managedEnvironment(base, platform);
    env.GIT_ALLOW_PROTOCOL = ssh ? 'ssh' : 'https';
    if (!ssh) isolateManagedHome(env, platform);
    const config = await runGitCommand(cwd, managedConfigKeysArgs(), { env, timeoutMs: 5000 });
    if (!config.success && config.exitCode !== 1) throw new Error('Git transport configuration is unavailable');
    const keys = config.stdout.split(/\r?\n/).filter(Boolean);
    if (keys.some(isUrlRewriteKey)) return null;
    const args = managedBaseConfigArgs(platform);
    if (ssh) {
      const credential = await accounts.credentialResolver.resolve({
        mode: 'managed', credentialId: createSshCredentialReference(ssh), endpoint: normalizeGitRemoteEndpoint(url),
        operationId: randomUUID(), deadline: Date.now() + timeoutMs,
      });
      if (!('transport' in credential) || credential.transport !== 'ssh') return null;
      const { key } = credential;
      return {
        args: [...args, '-c', 'submodule.recurse=false', '-c', 'fetch.recurseSubmodules=false'], env,
        secrets: applyManagedSshKey(env, key).filter((value): value is string => Boolean(value)),
        async release() { await key.cleanup?.(); },
      };
    }
    if (!account) return null;
    const lease = await leaseAccountHttpsCredential(url, account, accounts, timeoutMs, keys);
    return lease && { ...lease, args: [...args, ...lease.args], env: Object.assign(env, lease.env) };
  };
