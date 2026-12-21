import type { OpenCodeClient } from '@opencode/client';
import { childOwnerOf } from '../session-lineage.js';
import type { LimitFailoverAnnouncement } from './runtime.js';

type NoticeClient = { session: Pick<OpenCodeClient['session'], 'get' | 'synthetic'> };

export const MODEL_SWITCH_NOTICE_SOURCE = 'openchamber-model-switch';

export const createModelSwitchOwnerNotice = (client: () => NoticeClient) => async (announcement: LimitFailoverAnnouncement) => {
  if (announcement.kind !== 'model') return false;
  try {
    const session = await client().session.get({ sessionID: announcement.sessionId });
    const owner = childOwnerOf(session);
    if (owner?.kind !== 'local') return false;
    const from = `${announcement.providerId}/${announcement.modelId}`;
    const to = `${announcement.toProviderId}/${announcement.toModelId}`;
    await client().session.synthetic({
      sessionID: owner.sessionId,
      description: 'Session moved to the fallback model',
      text: `Your session ${announcement.sessionId} (${session.title || 'untitled'}) hit the limit of ${from} and now runs on ${to}, the fallback model from the user's settings. Sessions you start on ${from} before its limit resets move the same way.`,
      metadata: { source: MODEL_SWITCH_NOTICE_SOURCE, sessionId: announcement.sessionId, model: to },
      resume: false,
    });
    return true;
  } catch (error) {
    console.warn(`[limit-failover] could not tell the owner of ${announcement.sessionId} about its model switch:`, error instanceof Error ? error.message : error);
    return false;
  }
};
