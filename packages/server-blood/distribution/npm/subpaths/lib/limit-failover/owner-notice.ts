import { binding } from '../../native.js';
import { childOwnerOf } from '../session-lineage.js';
import type { createModelSwitchOwnerNotice as Create } from '../../../contracts/lib/limit-failover/owner-notice.js';
import type { LimitFailoverAnnouncement } from '../../../contracts/lib/limit-failover/runtime.js';

type Session = ReturnType<Parameters<typeof Create>[0]>['session'];
const notice = binding<(event: LimitFailoverAnnouncement, session: Awaited<ReturnType<Session['get']>>, owner: ReturnType<typeof childOwnerOf>, source: string) => Parameters<Session['synthetic']>[0] | null>('failover.notice');
export const MODEL_SWITCH_NOTICE_SOURCE = 'openchamber-model-switch';
export const createModelSwitchOwnerNotice: typeof Create = client => async event => {
  if (event.kind !== 'model') return false;
  try {
    const session = await client().session.get({ sessionID: event.sessionId });
    const message = notice(event, session, childOwnerOf(session), MODEL_SWITCH_NOTICE_SOURCE);
    if (!message) return false;
    await client().session.synthetic(message);
    return true;
  } catch (error) {
    console.warn(`[limit-failover] could not tell the owner of ${event.sessionId} about its model switch:`, error instanceof Error ? error.message : error);
    return false;
  }
};
