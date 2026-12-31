import { binding } from '../../native.js';

export const sanitizeTypographySettings = binding<typeof import('../../../contracts/lib/settings/settings-typography.js').sanitizeTypographySettings>('other.typography');
