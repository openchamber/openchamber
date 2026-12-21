import type nodeCrypto from 'node:crypto';

import { areWebhooksBlocked, readEnterprisePolicy } from '../../enterprise-mode.js';
import { getOctokitOrNull } from '../../github/octokit.js';
import { resolveGitHubRepoFromDirectory } from '../../github/repo/index.js';
import { createRelayIdentityRuntime } from '../../relay/identity.js';
import type { RelayKeyStore } from '../../relay/key-store.js';
import type { ShareRelaySettings } from '../../share-pages/contracts.js';
import { createRelayShareSigner, isRelayBaseAllowed, isSharingAvailable, resolveShareRelayBase } from '../../share-pages/relay-client.js';
import { createHookRelayClient } from './relay-client.js';
import type { GitHubHooksClient } from './runtime.js';

export const createWebhookServerOptions = ({ crypto, relayKeyStore, readSettings }: {
  crypto: typeof nodeCrypto;
  relayKeyStore: RelayKeyStore;
  readSettings: () => Promise<ShareRelaySettings | null>;
}) => {
  const identity = createRelayIdentityRuntime({ crypto, relayKeyStore });
  return {
    relay: createHookRelayClient({ getSigner: createRelayShareSigner({ crypto, relayKeyStore }) }),
    relayBase: async () => {
      if (areWebhooksBlocked() || !isSharingAvailable()) return null;
      const base = resolveShareRelayBase(await readSettings().catch(() => null));
      return isRelayBaseAllowed(base) ? base : null;
    },
    isBlocked: () => areWebhooksBlocked(),
    forcesReadOnly: () => readEnterprisePolicy().workflows.webhooksReadOnly,
    identity: () => identity.getRelayIdentity(),
    github: async (directory: string): Promise<GitHubHooksClient> => {
      const { repo } = await resolveGitHubRepoFromDirectory(directory);
      if (!repo) throw new Error('This folder has no GitHub remote named origin');
      const octokit = await getOctokitOrNull(repo.host);
      if (!octokit) throw new Error(`Connect a GitHub account for ${repo.host} in Settings first`);
      return { request: (route, parameters) => octokit.request(route, parameters), owner: repo.owner, repo: repo.repo, host: repo.host };
    },
  };
};
