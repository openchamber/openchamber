import { binding } from '../../native.js';
import type * as Settings from '../../../contracts/lib/quota/usage-display-settings.js';
export const sanitizeUsageDisplaySettings = binding<typeof Settings.sanitizeUsageDisplaySettings>('quota.settings');
