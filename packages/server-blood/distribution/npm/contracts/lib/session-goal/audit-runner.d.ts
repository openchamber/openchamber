import type { ClassifierEndpoint } from '../routing/classifier.js';
import type { createJevClient } from '../routing/jev.js';
import type { generateSmallModelText } from '../small-model/index.js';
import type { JsonValue } from '../shared/json-values.js';
export type GoalChecker = 'classifier' | 'small-model';
export interface GoalAuditOptions {
    getSmallModelService: () => Promise<{
        generateSmallModelText: typeof generateSmallModelText;
    }>;
    classifierEndpoint?: () => Promise<ClassifierEndpoint | null>;
    jev?: Pick<ReturnType<typeof createJevClient>, 'ask'> | null;
    getChecker?: () => GoalChecker;
    getAuditTimeoutMs?: () => number | undefined;
}
interface AuditAssistantInfo {
    sessionID: JsonValue | undefined;
    providerID?: JsonValue | undefined;
    modelID?: JsonValue | undefined;
}
export declare const createGoalAudit: ({ classifierEndpoint, getAuditTimeoutMs, getChecker, getSmallModelService, jev, }: Required<GoalAuditOptions>) => ({ objective, assistantText, directory, lastAssistantInfo, lifecycle }: {
    objective: string;
    assistantText: string;
    directory: string;
    lastAssistantInfo: AuditAssistantInfo;
    lifecycle: AbortSignal;
}) => Promise<{
    verdict: string;
    evaluationProviderID: unknown;
    evaluationModelID: unknown;
} | null>;
export {};
