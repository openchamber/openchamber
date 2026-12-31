import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/settings/settings-session-limits.js';

export const isStoredFractionalGoalBudget = binding<(key: string, value: unknown) => boolean>('preferences.fraction');
export const sanitizeSessionLimitSettings = binding<typeof API.sanitizeSessionLimitSettings>('preferences.limit');
export const keepOrderedSessionCostAmounts = binding<typeof API.keepOrderedSessionCostAmounts>('preferences.order');
