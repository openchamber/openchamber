import { asNonEmptyString } from '../shared/guards.js';
import type { SessionClient } from './opencode-client-contract.js';

type Message = Awaited<ReturnType<SessionClient['message']['list']>>['data'][number];

async function recentMessages(client: SessionClient, sessionID: string): Promise<readonly Message[]> {
  const response = await client.message.list({ sessionID, limit: 100, order: 'desc' });
  return Array.isArray(response?.data) ? response.data : [];
}

async function latestCompletedAssistantMessageID(client: SessionClient, sessionID: string) {
  let messages;
  try {
    messages = await recentMessages(client, sessionID);
  } catch {
    return null;
  }
  let latest: Message | null = null;
  for (const message of messages) {
    if (message?.type !== 'assistant' || !Number.isFinite(message?.time?.completed)) continue;
    if (!latest || (message.time.created || 0) >= (latest.time?.created || 0)) latest = message;
  }
  return asNonEmptyString(latest?.id);
}

async function latestIdleRecordID(client: SessionClient, sessionID: string) {
  let messages;
  try {
    messages = await recentMessages(client, sessionID);
  } catch {
    return undefined;
  }
  let latest: Message | null = null;
  for (const message of messages) {
    if (message?.type !== 'idle' || !asNonEmptyString(message?.id)) continue;
    if (!latest || (message.time?.created || 0) >= (latest.time?.created || 0)) latest = message;
  }
  return latest ? latest.id : null;
}

export async function dispatchExistingPrompt<Input extends { client: SessionClient; sessionID: string }, Result>(
  send: (input: Input) => Promise<Result>,
  beforePrompt: ((sessionId: string) => void) | undefined,
  input: Input,
) {
  const { client, sessionID } = input;
  const baselineAssistantMessageId = await latestCompletedAssistantMessageID(client, sessionID);
  const baselineIdleRecordId = await latestIdleRecordID(client, sessionID);
  beforePrompt?.(sessionID);
  const dispatch = await send(input);
  return { dispatch, baselineAssistantMessageId, baselineIdleRecordId };
}
