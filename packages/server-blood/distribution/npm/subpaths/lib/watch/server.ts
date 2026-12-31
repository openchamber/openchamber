import { binding } from '../../native.js';
import { createUsageReadAction } from '../openchamber-control/usage-read.js';
import { isString } from '../shared/guards.js';
import { PUBLISH_REMINDER_SOURCE } from '../session-lead/publish-reminder.js';
import { createWatchRuntime } from './runtime.js';
import type { createWatchServer as Create } from '../../../contracts/lib/watch/server.js';

type Session = ReturnType<Parameters<typeof Create>[0]['client']>['session'];
type Inbox = Awaited<ReturnType<Session['inbox']['list']>>;
const waking = new Set(['shell', 'image', 'video', 'codemode', 'openchamber-watch', 'openchamber-strategy', PUBLISH_REMINDER_SOURCE]);
const asleep = binding<(inbox: Inbox, sources: Set<string>, active: boolean, idle: number, at: number) => boolean>('watch.asleep');
export const createWatchServer: typeof Create = ({ readSettings, client, broadcast, ...options }) => {
  const usage = createUsageReadAction({ readSettings, loadQuota: () => import('../quota/index.js') });
  const runtime = createWatchRuntime({
    ...options,
    onDeferred: sessionId => broadcast({ type: 'openchamber:watch-changed', properties: { sessionId } }),
    async asleep(sessionID, stoppedAt) {
      const { session } = client();
      const signal = AbortSignal.timeout(10000);
      const [active, inbox, info] = await Promise.all([
        session.active({ signal }), session.inbox.list({ sessionID }, { signal }), session.get({ sessionID }, { signal }),
      ]);
      return asleep(inbox, waking, !!active[sessionID], info.time.idle ?? 0, stoppedAt);
    },
    async send({ sessionID, id, text, description, metadata }) {
      const queue = metadata.kind === 'alarm' || (metadata.kind === 'quota' && await options.lead.check(sessionID));
      await client().session.synthetic({ sessionID, id, text, description, metadata, delivery: queue ? 'queue' : 'steer',
        resume: true }, { signal: AbortSignal.timeout(15000) });
    },
    readUsage: async providerId => (await usage({ providerId })).providers[0],
  });
  return { ...runtime, processPayload(event) {
    if (event.type === 'session.idle' && isString(event.properties?.sessionID)) runtime.idle(event.properties.sessionID);
    if ((event.type === 'session.deleted' || event.type === 'session.archived') && isString(event.properties?.sessionID)) {
      runtime.remove(event.properties.sessionID, event.type === 'session.deleted');
    }
  } };
};
