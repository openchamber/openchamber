import { binding } from '../../native.js';

export const sanitizeSelectionQuickReplies = binding<typeof import('../../../contracts/lib/settings/settings-selection-quick-replies.js').sanitizeSelectionQuickReplies>('other.quickReplies');
