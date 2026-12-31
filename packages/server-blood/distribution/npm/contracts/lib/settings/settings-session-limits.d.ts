import type { SanitizedSettings, SettingsDocument } from './settings-helpers.js';
export type SessionGoalLimitSettings = {
    sessionGoalChecker?: 'classifier' | 'small-model';
    sessionGoalAuditTimeout?: 'default' | 'custom';
    sessionGoalAuditTimeoutSeconds?: number;
};
export declare const isStoredFractionalGoalBudget: (key: string, value: SettingsDocument[string]) => boolean;
export declare const sanitizeSessionLimitSettings: (candidate: SettingsDocument, result: SanitizedSettings) => void;
export declare const keepOrderedSessionCostAmounts: (current: SettingsDocument, next: SettingsDocument) => void;
