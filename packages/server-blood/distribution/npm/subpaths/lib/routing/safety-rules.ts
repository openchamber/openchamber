import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/routing/safety-rules.js';
export type { SafetyRuleVerdict } from '../../../contracts/lib/routing/safety-rules.js';

const merges = binding<(action: Parameters<typeof API.safetyRuleFor>[0]) => boolean>('routing.merge');
const MERGE: API.SafetyRuleVerdict = { rule: 'merge', kind: 'external_side_effect' };
export const safetyRuleFor: typeof API.safetyRuleFor = action => merges(action) ? MERGE : null;
export const holdMessage: typeof API.holdMessage = kind => `Held by safety net${kind ? ` · ${kind}` : ''}`;
export const isSafetyHoldMessage: typeof API.isSafetyHoldMessage = message => /^Held by safety net(?: · [a-z_]+)?$/.test(message);
