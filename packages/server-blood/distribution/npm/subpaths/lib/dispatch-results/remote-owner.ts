import { z } from 'zod';
import { binding } from '../../native.js';
import { childOwnerOf } from '../session-lineage.js';
import { buildDispatchResultMessage, createMessageId } from './message.js';
import { combinedOutcome, DELETED_OUTCOME } from './result-text.js';
import type * as API from '../../../contracts/lib/dispatch-results/remote-owner.js';
export type { DispatchOutbox, RemoteEntryOwner } from '../../../contracts/lib/dispatch-results/remote-owner.js';

type Write = Parameters<typeof API.writeToOutbox>;
const key = binding<(owner: API.RemoteEntryOwner | undefined, id: string) => string>('dispatch.owner');
const envelope = binding<(entry: Write[1], message: Write[2], at: string) =>
  Parameters<API.DispatchOutbox['write']>[0]>('dispatch.outbox');
export const remoteEntryOwnerSchema = z.object({ hub: z.string().min(1), hubLabel: z.string() });
export const ownerKeyOf: typeof API.ownerKeyOf = entry => key(entry.remoteOwner, entry.parentSessionId);
export const ownerKeyOfSession: typeof API.ownerKeyOfSession = session => {
  if (session.time?.archived) return null;
  const owner = childOwnerOf({ metadata: session.metadata });
  return owner ? key(owner.kind === 'remote' ? owner : undefined, owner.sessionId) : null;
};
export const takeoverMessage: typeof API.takeoverMessage = (entry, title, machine) => {
  const notice = `Taken over on ${machine}: the user works in this session there now, so its answers no longer come here.`;
  const { body } = combinedOutcome([], entry, notice);
  return buildDispatchResultMessage({ sessionId: entry.sessionId, title, outcome: DELETED_OUTCOME, body });
};
export const writeToOutbox: typeof API.writeToOutbox = async (outbox, entry, message, at) => {
  if (!outbox) throw new Error('the outbox for other machines is not ready yet');
  if (!entry.remoteOwner || !entry.messageId) throw new Error('only a minted result of a session another machine runs goes to the outbox');
  await outbox.write(envelope(entry, message, new Date(at).toISOString()));
};
export const createTakeoverReporter: typeof API.createTakeoverReporter = ({ outbox, machineLabel, now, hasFollower }) =>
  async (sessionId, before, after) => {
    const owner = childOwnerOf({ metadata: before });
    if (owner?.kind !== 'remote' || childOwnerOf({ metadata: after })) return;
    const entry = { sessionId, parentSessionId: owner.sessionId, remoteOwner: owner };
    if (await hasFollower(sessionId, ownerKeyOf(entry))) return;
    return async () => {
      const at = now();
      try {
        const message = takeoverMessage(entry, '', machineLabel());
        if (owner.chosenByAuto) message.metadata.chosenByAuto = true;
        await writeToOutbox(outbox(), { ...entry, messageId: createMessageId(at), closing: true, silent: true }, message, at);
      } catch (error) { console.warn('[dispatch-results] could not report a takeover:', error); }
    };
  };
