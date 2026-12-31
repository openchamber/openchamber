import type { SafetyAction } from './safety-action.js';
export interface SafetyRuleVerdict {
    rule: 'merge';
    kind: string;
}
export declare const safetyRuleFor: (action: SafetyAction) => SafetyRuleVerdict | null;
export declare const holdMessage: (kind: string | null) => string;
export declare const isSafetyHoldMessage: (message: string) => boolean;
