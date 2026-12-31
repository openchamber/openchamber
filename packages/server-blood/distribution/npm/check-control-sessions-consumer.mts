import { isLead, isListedAsChild, listedSession, type ListedSession } from '@openchamber/web/server/lib/openchamber-control/listed-session.js';
import { createResultReturns } from '@openchamber/web/server/lib/openchamber-control/result-returns.js';
import { createWorkerGate, type SquadControl } from '@openchamber/web/server/lib/openchamber-control/squad-worker.js';

declare const returns: Parameters<typeof createResultReturns>[0];
declare const squads: SquadControl;
const caller: string | undefined = (await createWorkerGate(squads).assertAllowed('session.list', {}))?.id;
const api = createResultReturns(returns);
const status: string = (await api.scheduleResultDelivery({ sessionId: 's', directory: '/', promptDispatched: true },
  api.assertReturnResult('session.create', {}, 's'), 1, true, false, { text: 't', directory: '/' })).status;
const row: ListedSession = listedSession({ id: 's' }, null);
// @ts-expect-error a handoff names its directory
await api.noteParentMessage({ sessionId: 's', directory: '/', promptDispatched: true }, 'p', 1, false, { text: 't' });
void [caller, status, row, isLead({ id: 's' }), isListedAsChild({ id: 's' })];
