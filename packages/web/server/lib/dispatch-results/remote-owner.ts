import { z } from 'zod';

import { childOwnerOf } from '../session-lineage.js';
import type { OutboxEntry } from '../node-self/outbox.js';
import type { SessionMetadata } from '../openchamber-sessions/session-metadata-store.js';
import { buildDispatchResultMessage, createMessageId } from './message.js';
import type { DispatchResultMessage } from './message.js';
import { combinedOutcome, DELETED_OUTCOME } from './result-text.js';
import type { DispatchEntry } from './runtime.js';

export const remoteEntryOwnerSchema = z.object({ hub: z.string().min(1), hubLabel: z.string() });
export type RemoteEntryOwner = z.infer<typeof remoteEntryOwnerSchema>;

export interface DispatchOutbox {
  write(entry: OutboxEntry): Promise<void>;
}

interface OwnedEntry {
  parentSessionId: string;
  remoteOwner?: RemoteEntryOwner | undefined;
}

const remoteKey = (hub: string, sessionId: string) => `remote:${hub}:${sessionId}`;

export const ownerKeyOf = (entry: OwnedEntry) => (entry.remoteOwner ? remoteKey(entry.remoteOwner.hub, entry.parentSessionId) : entry.parentSessionId);

export const ownerKeyOfSession = (session: { metadata?: unknown; time?: { archived?: number | null | undefined } | undefined }) => {
  if (session.time?.archived) return null;
  const owner = childOwnerOf({ metadata: session.metadata });
  if (!owner) return null;
  return owner.kind === 'remote' ? remoteKey(owner.hub, owner.sessionId) : owner.sessionId;
};

export const takeoverMessage = (entry: Pick<DispatchEntry, 'sessionId' | 'held'>, title: string, machine: string) => {
  const notice = `Taken over on ${machine}: the user works in this session there now, so its answers no longer come here.`;
  return buildDispatchResultMessage({ sessionId: entry.sessionId, title, outcome: DELETED_OUTCOME, body: combinedOutcome([], entry, notice).body });
};

export const writeToOutbox = async (outbox: DispatchOutbox | null, entry: OwnedEntry & { sessionId: string; messageId?: string | undefined; silent?: boolean | undefined; closing?: true | undefined }, message: DispatchResultMessage, at: number) => {
  if (!outbox) throw new Error('the outbox for other machines is not ready yet');
  if (!entry.remoteOwner || !entry.messageId) throw new Error('only a minted result of a session another machine runs goes to the outbox');
  const outboxEntry: OutboxEntry = {
    id: entry.messageId,
    hub: entry.remoteOwner.hub,
    recipient: { kind: 'session', sessionId: entry.parentSessionId },
    sessionId: entry.sessionId,
    text: message.text,
    description: message.description,
    metadata: message.metadata,
    wake: entry.silent !== true,
    at: new Date(at).toISOString(),
    acked: false,
  };
  if (entry.closing) outboxEntry.final = true;
  await outbox.write(outboxEntry);
};

export const createTakeoverReporter = ({ outbox, machineLabel, now, hasFollower }: {
  outbox: () => DispatchOutbox | null;
  machineLabel: () => string;
  now: () => number;
  hasFollower: (sessionId: string, ownerKey: string) => Promise<boolean>;
}) => async (sessionId: string, before: SessionMetadata | undefined, after: SessionMetadata) => {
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
    } catch (error) {
      console.warn('[dispatch-results] could not report a takeover:', error);
    }
  };
};
