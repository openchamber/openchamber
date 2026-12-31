import { areWebhooksBlocked, readEnterprisePolicy } from '../../enterprise-mode.js';
import { getOctokitOrNull } from '../../github/octokit.js';
import { resolveGitHubRepoFromDirectory } from '../../github/repo/index.js';
import { createRelayIdentityRuntime } from '../../relay/identity.js';
import { createRelayShareSigner, isRelayBaseAllowed, isSharingAvailable, resolveShareRelayBase } from '../../share-pages/relay-client.js';
import { createHookRelayClient } from './relay-client.js';
import type { createWebhookServerOptions as Factory } from '../../../../contracts/lib/workflows/webhooks/server-options.js';

export const createWebhookServerOptions: typeof Factory = ({ crypto, relayKeyStore, readSettings }) => {
  const keys = { crypto, relayKeyStore };
  const identity = createRelayIdentityRuntime(keys);
  const getSigner = createRelayShareSigner(keys);
  return {
    relay: createHookRelayClient({ getSigner }),
    relayBase: async () => {
      if (areWebhooksBlocked() || !isSharingAvailable()) return null;
      const base = resolveShareRelayBase(await readSettings().catch(() => null));
      return isRelayBaseAllowed(base) ? base : null;
    },
    isBlocked: () => areWebhooksBlocked(),
    forcesReadOnly: () => readEnterprisePolicy().workflows.webhooksReadOnly,
    identity: () => identity.getRelayIdentity(),
    async github(directory) {
      const { repo } = await resolveGitHubRepoFromDirectory(directory);
      if (!repo) throw new Error('This folder has no GitHub remote named origin');
      const { owner, repo: name, host } = repo;
      const client = await getOctokitOrNull(host);
      if (!client) throw new Error(`Connect a GitHub account for ${host} in Settings first`);
      return { request: (route, parameters) => client.request(route, parameters), owner, repo: name, host };
    },
  };
};
