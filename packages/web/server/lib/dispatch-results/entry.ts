import { z } from 'zod';
import type { SentPrompt } from './asked.js';
import { remoteEntryOwnerSchema, type RemoteEntryOwner } from './remote-owner.js';
import type { DispatchEntry } from './runtime.js';

export const afterIdleSchema = z.string().min(1).nullable();

interface DispatchEntryFields {
  id: string;
  parentSessionId: string;
  sessionId: string;
  dispatchedAt: number;
  afterIdleId?: string | null | undefined;
  remoteOwner?: RemoteEntryOwner | undefined;
  follow?: boolean | undefined;
  chosenByAuto?: true | undefined;
  prompt?: SentPrompt | undefined;
  followOnly?: boolean | undefined;
}

export const createDispatchEntry = ({ id, parentSessionId, sessionId, dispatchedAt, afterIdleId, remoteOwner, follow, chosenByAuto, prompt, followOnly }: DispatchEntryFields): DispatchEntry => {
  if (followOnly && prompt) throw new TypeError('a follow-only registration cannot carry a prompt');
  const entry: DispatchEntry = { id, parentSessionId, sessionId, dispatchedAt };
  if (!followOnly) entry.awaitingTurn = true;
  if (remoteOwner) entry.remoteOwner = remoteEntryOwnerSchema.parse(remoteOwner);
  if (follow || followOnly) entry.follow = true;
  if (chosenByAuto) entry.chosenByAuto = true;
  if (prompt) entry.asked = [prompt];
  const baseline = afterIdleSchema.safeParse(afterIdleId);
  if (afterIdleId !== undefined && baseline.success) entry.afterIdleId = baseline.data;
  return entry;
};
