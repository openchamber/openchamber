import { z } from 'zod';

import { childOwnerOf } from '../session-lineage.js';
import type { OutboxEntry } from '../node-self/outbox.js';
import type { DispatchResultMessage } from './message.js';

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

export const takenOverNotice = (machine: string) => `Taken over on ${machine}: the user works in this session there now, so its answers no longer come here.`;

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
