import { binding } from '../../native.js';

export const sanitizeDictationSettings = binding<typeof import('../../../contracts/lib/settings/settings-dictation.js').sanitizeDictationSettings>('other.dictation');
