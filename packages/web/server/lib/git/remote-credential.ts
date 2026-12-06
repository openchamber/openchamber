import { randomUUID } from 'node:crypto';
import { createGitCredentialBroker } from './credential-broker.js';
import { createHttpsCredentialReference, createSshCredentialReference, normalizeGitRemoteEndpoint } from './credential-resolver.js';
import type { createGitCredentialResolver } from './credential-resolver.js';
import { getProfiles, toPublicGitIdentityProfile } from './identity-storage.js';
import type { GitIdentityAccount, PublicGitIdentityProfile } from './identity-storage.js';
import { managedSshCommand } from './network-operations.js';

export type ManagedGitAccounts = {
  readAccount: (account: GitIdentityAccount) => Promise<{ credentialId: string; credentialRevision: number; providerUserId: string } | null>;
  credentialResolver: Pick<ReturnType<typeof createGitCredentialResolver>, 'resolve'>;
};

export type RemoteCredential = { args: string[]; env: NodeJS.ProcessEnv; sshCommand?: string; release: () => Promise<void> };

export const leaseAccountHttpsCredential = async (remoteUrl: string, account: GitIdentityAccount, accounts: ManagedGitAccounts, timeoutMs: number): Promise<RemoteCredential | null> => {
  const stored = await accounts.readAccount(account);
  if (!stored || stored.credentialId !== account.accountId) return null;
  const operationId = randomUUID();
  const credential = await accounts.credentialResolver.resolve({
    mode: 'managed',
    credentialId: createHttpsCredentialReference({
      provider: account.provider,
      instance: account.instance,
      credentialId: stored.credentialId,
      credentialRevision: stored.credentialRevision,
      providerUserId: stored.providerUserId,
    }),
    endpoint: normalizeGitRemoteEndpoint(remoteUrl),
    operationId,
    deadline: Date.now() + timeoutMs,
  });
  if (!('transport' in credential) || credential.transport !== 'https') return null;
  const broker = createGitCredentialBroker({ capacity: 1, ttlMs: timeoutMs });
  await broker.start();
  let lease;
  try {
    lease = broker.issue({ operationId, credential });
  } catch (error) {
    await broker.close();
    throw error;
  }
  return {
    args: [
      '-c', 'http.proxy=',
      '-c', 'http.sslVerify=true',
      '-c', 'http.extraHeader=',
      '-c', 'http.cookieFile=',
      '-c', 'credential.interactive=false',
      ...lease.gitConfigArgs,
    ],
    env: lease.env,
    release: async () => {
      lease.revoke();
      await broker.close().catch(() => {});
    },
  };
};

const leaseSshKeyCredential = async (remoteUrl: string, keyId: string, accounts: ManagedGitAccounts, timeoutMs: number): Promise<RemoteCredential | null> => {
  const credential = await accounts.credentialResolver.resolve({
    mode: 'managed',
    credentialId: createSshCredentialReference(keyId),
    endpoint: normalizeGitRemoteEndpoint(remoteUrl),
    operationId: randomUUID(),
    deadline: Date.now() + timeoutMs,
  });
  if (!('transport' in credential) || credential.transport !== 'ssh') return null;
  const { key } = credential;
  return {
    args: [],
    env: { ...key.askpassEnv },
    sshCommand: managedSshCommand(key.privateKeyPath),
    release: async () => { await key.cleanup?.(); },
  };
};

const hostOf = (url: string) => {
  const scp = /^(?:[^/@]+@)?([^/:]+):(?!\/\/)/.exec(url);
  if (scp?.[1]) return scp[1].toLowerCase();
  try { return new URL(url).hostname.toLowerCase() || null; } catch { return null; }
};

export const proposeRemoteIdentity = (profiles: PublicGitIdentityProfile[], remoteUrl: string, defaultIdentityId: string | null) => {
  const host = hostOf(remoteUrl);
  const https = /^https:\/\//i.test(remoteUrl);
  const ssh = !/^https?:\/\//i.test(remoteUrl);
  const applicable = profiles.filter((profile) => (!profile.account || hostOf(profile.account.instance.includes('://') ? profile.account.instance : `https://${profile.account.instance}`) === host)
    && (profile.transport === 'ssh' ? ssh : profile.transport === 'system' || https));
  return applicable.find((profile) => profile.account) ?? applicable.find((profile) => profile.id === defaultIdentityId) ?? null;
};

export const createRemoteCredentials = ({ accounts, readDefaultIdentityId }: { accounts: ManagedGitAccounts; readDefaultIdentityId: () => Promise<string | null> }) => async (remoteUrl: string, timeoutMs: number) => {
  const identity = proposeRemoteIdentity(getProfiles().map(toPublicGitIdentityProfile), remoteUrl, await readDefaultIdentityId());
  if (identity?.transport === 'ssh' && identity.sshCredentialId) return leaseSshKeyCredential(remoteUrl, identity.sshCredentialId, accounts, timeoutMs);
  if (identity?.transport === 'account' && identity.account) return leaseAccountHttpsCredential(remoteUrl, identity.account, accounts, timeoutMs);
  return null;
};
