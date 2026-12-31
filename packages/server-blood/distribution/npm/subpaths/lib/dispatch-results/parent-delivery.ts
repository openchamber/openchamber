import { binding } from '../../native.js';
import { controlErrorFields } from '../openchamber-control/error.js';
import { formatSyntheticConflictWarning, isSyntheticConflictError, sendSyntheticWithConflictRecovery } from '../opencode/synthetic-conflict.js';
import { createMessageId } from './message.js';
import { writeToOutbox } from './remote-owner.js';
import type { createParentDelivery as Create } from '../../../contracts/lib/dispatch-results/parent-delivery.js';

type Entry = Parameters<ReturnType<typeof Create>['deliver']>[0];
const rotate = binding<(items: Entry[], previous: string, next: string, rollback: boolean) => void>('dispatch.rotate');
export const createParentDelivery: typeof Create = deps => {
  const { watchReports, outbox, now, isSessionArchived, isCurrent, persist, postToParent } = deps;
  const refused = new Map<string, Set<string>>();
  return {
    isRefused: entry => refused.get(entry.sessionId)?.has(entry.id) === true,
    hasRefused: session => refused.has(session),
    forgetRefused: session => refused.delete(session),
    async deliver(entry, raw, group = [entry]) {
      const message = entry.chosenByAuto ? { ...raw, metadata: { ...raw.metadata, chosenByAuto: true as const } } : raw;
      if (entry.remoteOwner) {
        await writeToOutbox(outbox(), entry, message, now());
        return 'delivered';
      }
      const { messageId } = entry;
      if (!messageId) throw new Error(`Missing message ID for dispatch result of ${entry.sessionId}`);
      if (await watchReports?.accept(entry.parentSessionId, entry.reportId ?? messageId, message, !entry.silent)) return 'delivered';
      const archived = await Promise.resolve(isSessionArchived(entry.parentSessionId)).catch(() => false);
      const resume = archived !== true && !entry.silent;
      const current = () => group.every(isCurrent);
      const rotateId = async (previous: string) => {
        if (!current() || entry.messageId !== previous) return null;
        const next = createMessageId(now());
        rotate(group, previous, next, false);
        try { await persist(group.map(row => row.id)); } catch (error) {
          rotate(group, previous, next, true);
          throw error;
        }
        return next;
      };
      try {
        const result = await sendSyntheticWithConflictRecovery(messageId, {
          now, isCurrent: current, rotateId: entry.reportId ? undefined : rotateId,
          send: id => postToParent(entry.parentSessionId, { id, ...message, delivery: 'steer', resume }),
          onConflict: event => console.warn(formatSyntheticConflictWarning('dispatch-results', {
            sessionID: entry.parentSessionId, entityId: entry.sessionId,
          }, event)),
        });
        return result === 'aborted' ? result : 'delivered';
      } catch (error) {
        if (isSyntheticConflictError(error)) {
          refused.set(entry.sessionId, new Set([...refused.get(entry.sessionId) ?? [], ...group.map(row => row.id)]));
          return 'aborted';
        }
        if (controlErrorFields(error)?.status !== 404) throw error;
        console.log(`[dispatch-results] dropping the result of ${entry.sessionId}: session ${entry.parentSessionId} no longer exists`);
        return 'parent-gone';
      }
    },
  };
};
