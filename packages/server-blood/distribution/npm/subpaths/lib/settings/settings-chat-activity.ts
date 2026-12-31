import { binding } from '../../native.js';

export const sanitizeChatActivitySettings = binding<typeof import('../../../contracts/lib/settings/settings-chat-activity.js').sanitizeChatActivitySettings>('other.chatActivity');
