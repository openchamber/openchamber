import { binding } from '../../native.js';

export const sanitizeChatEnumSettings = binding<typeof import('../../../contracts/lib/settings/settings-chat-enums.js').sanitizeChatEnumSettings>('other.chatEnums');
