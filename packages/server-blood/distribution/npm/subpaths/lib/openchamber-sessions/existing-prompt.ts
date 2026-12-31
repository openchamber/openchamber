import { binding } from '../../native.js';
import type { dispatchExistingPrompt as Dispatch } from '../../../contracts/lib/openchamber-sessions/existing-prompt.js';
import type { SessionClient } from './opencode-client-contract.js';

type Messages = Awaited<ReturnType<SessionClient['message']['list']>>['data'];
const baseline = binding<(messages: Messages, idle: boolean) => string | null>('core.promptBaseline');
export const dispatchExistingPrompt: typeof Dispatch = async (send, beforePrompt, input) => {
  const { client, sessionID } = input;
  async function recent(idle: boolean) {
    const page = await client.message.list({ sessionID, limit: 100, order: 'desc' });
    return baseline(Array.isArray(page?.data) ? page.data : [], idle);
  }
  const baselineAssistantMessageId = await recent(false).catch(() => null);
  const baselineIdleRecordId = await recent(true).catch(() => undefined);
  beforePrompt?.(sessionID);
  const dispatch = await send(input);
  return { dispatch, baselineAssistantMessageId, baselineIdleRecordId };
};
