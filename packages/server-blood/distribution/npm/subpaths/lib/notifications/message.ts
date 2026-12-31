import { binding } from '../../native.js';
import { markdownToPlainText } from './plainText.js';

export const genericNotificationTitle = binding<(kind: string) => string>('account.notificationTitle');
export const truncateNotificationText = binding<(text?: string | null, limit?: number) => string>('account.truncate');
const prepare = binding<(text: unknown, limit: unknown, markdown: typeof markdownToPlainText) => string>('account.lastMessage');
export async function prepareNotificationLastMessage({ message, settings }: {
  message?: string | null; settings?: { maxLastMessageLength?: unknown } | null;
}) {
  return prepare(message, settings?.maxLastMessageLength, markdownToPlainText);
}
