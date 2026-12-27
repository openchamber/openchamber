import type { TranslatedEvent } from '../event-stream/translate-v2.js';
import { createUsageReadAction, type UsageReadDependencies } from '../openchamber-control/usage-read.js';
import type { SessionClient } from '../openchamber-sessions/opencode-client-contract.js';
import { isString } from '../shared/guards.js';
import { createWatchRuntime } from './runtime.js';

type Options = Pick<Parameters<typeof createWatchRuntime>[0], 'dataDir' | 'archiveState' | 'recordReport' | 'lead' | 'readSummary'> & {
  readSettings: UsageReadDependencies['readSettings'];
  client: () => SessionClient;
  broadcast: (event: { type: 'openchamber:watch-changed'; properties: { sessionId: string } }) => void;
};

export const createWatchServer = ({ readSettings, client, broadcast, ...options }: Options) => {
  const usage = createUsageReadAction({ readSettings, loadQuota: () => import('../quota/index.js') });
  const runtime = createWatchRuntime({
    ...options,
    onDeferred: (sessionId) => broadcast({ type: 'openchamber:watch-changed', properties: { sessionId } }),
    send: async (batch) => {
      await client().session.synthetic({ ...batch, delivery: 'steer', resume: true }, { signal: AbortSignal.timeout(15_000) });
    },
    readUsage: async (providerId) => (await usage({ providerId })).providers[0],
  });
  const processPayload = (event: TranslatedEvent) => {
    if ((event.type === 'session.deleted' || event.type === 'session.archived') && isString(event.properties?.sessionID)) {
      runtime.remove(event.properties.sessionID, event.type === 'session.deleted');
    }
  };
  return { ...runtime, processPayload };
};
