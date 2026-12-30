import { controlErrorFields } from '../openchamber-control/error.js';
import { formatSyntheticConflictWarning, isSyntheticConflictError, sendSyntheticWithConflictRecovery } from '../opencode/synthetic-conflict.js';
import type { WatchReports } from '../watch/contracts.js';
import { createMessageId, type DispatchResultMessage } from './message.js';
import { writeToOutbox, type DispatchOutbox } from './remote-owner.js';
import type { DispatchEntry } from './runtime.js';

interface ParentDeliveryOptions {
  watchReports?: WatchReports | undefined;
  outbox: () => DispatchOutbox | null;
  now: () => number;
  isSessionArchived: (sessionId: string) => boolean | Promise<boolean>;
  isCurrent: (entry: DispatchEntry) => boolean;
  persist: (ids: string[]) => Promise<void>;
  postToParent: (sessionId: string, message: DispatchResultMessage & { id: string; delivery: 'steer'; resume: boolean }) => Promise<void>;
}

export const createParentDelivery = ({ watchReports, outbox, now, isSessionArchived, isCurrent, persist, postToParent }: ParentDeliveryOptions) => {
  const refusedBySession = new Map<string, Set<string>>();

  const deliver = async (entry: DispatchEntry, message: DispatchResultMessage, group: DispatchEntry[] = [entry]): Promise<'delivered' | 'parent-gone' | 'aborted'> => {
    if (entry.chosenByAuto) message = { ...message, metadata: { ...message.metadata, chosenByAuto: true } };
    if (entry.remoteOwner) return writeToOutbox(outbox(), entry, message, now()).then(() => 'delivered' as const);
    const { messageId } = entry;
    if (!messageId) throw new Error(`Missing message ID for dispatch result of ${entry.sessionId}`);
    if (await watchReports?.accept(entry.parentSessionId, entry.reportId ?? messageId, message, !entry.silent)) return 'delivered';
    const archived = await Promise.resolve(isSessionArchived(entry.parentSessionId)).catch(() => false);
    const resume = archived !== true && !entry.silent;
    const groupCurrent = () => group.every(isCurrent);
    try {
      const outcome = await sendSyntheticWithConflictRecovery(messageId, {
        now,
        isCurrent: groupCurrent,
        send: (id) => postToParent(entry.parentSessionId, { id, ...message, delivery: 'steer', resume }),
        rotateId: entry.reportId ? undefined : async (conflictingId) => {
          if (!groupCurrent() || entry.messageId !== conflictingId) return null;
          const next = createMessageId(now());
          for (const item of group) Object.assign(item, { messageId: next, reportId: conflictingId });
          try {
            await persist(group.map((item) => item.id));
          } catch (error) {
            for (const item of group) {
              if (item.messageId !== next) continue;
              item.messageId = conflictingId;
              delete item.reportId;
            }
            throw error;
          }
          return next;
        },
        onConflict: (event) => console.warn(formatSyntheticConflictWarning('dispatch-results', { sessionID: entry.parentSessionId, entityId: entry.sessionId }, event)),
      });
      return outcome === 'aborted' ? 'aborted' : 'delivered';
    } catch (error) {
      if (isSyntheticConflictError(error)) {
        refusedBySession.set(entry.sessionId, new Set([...refusedBySession.get(entry.sessionId) ?? [], ...group.map((item) => item.id)]));
        return 'aborted';
      }
      if (controlErrorFields(error)?.status !== 404) throw error;
      console.log(`[dispatch-results] dropping the result of ${entry.sessionId}: session ${entry.parentSessionId} no longer exists`);
      return 'parent-gone';
    }
  };

  return {
    deliver,
    isRefused: (entry: DispatchEntry) => refusedBySession.get(entry.sessionId)?.has(entry.id) === true,
    hasRefused: (sessionId: string) => refusedBySession.has(sessionId),
    forgetRefused: (sessionId: string) => refusedBySession.delete(sessionId),
  };
};
