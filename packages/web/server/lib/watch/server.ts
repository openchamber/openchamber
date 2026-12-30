import type { TranslatedEvent } from '../event-stream/translate-v2.js';
import { createUsageReadAction, type UsageReadDependencies } from '../openchamber-control/usage-read.js';
import type { SessionClient } from '../openchamber-sessions/opencode-client-contract.js';
import { isString } from '../shared/guards.js';
import { createWatchRuntime } from './runtime.js';
import { PUBLISH_REMINDER_SOURCE } from '../session-lead/publish-reminder.js';

const wakingSources = new Set(['shell', 'image', 'video', 'codemode', 'openchamber-watch', 'openchamber-strategy', PUBLISH_REMINDER_SOURCE]);

type Options = Pick<Parameters<typeof createWatchRuntime>[0], 'dataDir' | 'archiveState' | 'recordReport' | 'lead' | 'readWork'> & {
  readSettings: UsageReadDependencies['readSettings'];
  client: () => SessionClient;
  broadcast: (event: { type: 'openchamber:watch-changed'; properties: { sessionId: string } }) => void;
};

export const createWatchServer = ({ readSettings, client, broadcast, ...options }: Options) => {
  const usage = createUsageReadAction({ readSettings, loadQuota: () => import('../quota/index.js') });
  const runtime = createWatchRuntime({
    ...options,
    onDeferred: (sessionId) => broadcast({ type: 'openchamber:watch-changed', properties: { sessionId } }),
    asleep: async (sessionID, stoppedAt) => {
      const { session } = client();
      const signal = AbortSignal.timeout(10_000);
      const [active, inbox, info] = await Promise.all([
        session.active({ signal }),
        session.inbox.list({ sessionID }, { signal }),
        session.get({ sessionID }, { signal }),
      ]);
      const waking = inbox.some(item => {
        if (item.type !== 'synthetic') return item.type === 'user';
        const source = item.payload.metadata?.source;
        return isString(source) && wakingSources.has(source);
      });
      return !active[sessionID] && !waking && (info.time.idle ?? 0) < stoppedAt;
    },
    send: async ({ sessionID, id, text, description, metadata }) => {
      const queued = metadata.kind === 'alarm' || (metadata.kind === 'quota' && await options.lead.check(sessionID));
      const delivery = queued ? 'queue' : 'steer';
      await client().session.synthetic({ sessionID, id, text, description, metadata, delivery, resume: true }, { signal: AbortSignal.timeout(15_000) });
    },
    readUsage: async (providerId) => (await usage({ providerId })).providers[0],
  });
  const processPayload = (event: TranslatedEvent) => {
    if (event.type === 'session.idle' && isString(event.properties?.sessionID)) runtime.idle(event.properties.sessionID);
    if ((event.type === 'session.deleted' || event.type === 'session.archived') && isString(event.properties?.sessionID)) {
      runtime.remove(event.properties.sessionID, event.type === 'session.deleted');
    }
  };
  return { ...runtime, processPayload };
};
