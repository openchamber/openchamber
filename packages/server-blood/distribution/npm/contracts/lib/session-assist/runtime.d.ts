import type { MetadataDecider } from '../openchamber-sessions/session-metadata-store.js';
import type { AssistTargets } from './contracts.js';
import type { createSessionLineage } from '../session-lineage.js';
import type { TurnEndInput, TurnNotificationTargets, TurnNotificationVerdict } from '../session-work/runtime.js';
import type { describeSmallModel, generateSmallModelText } from '../small-model/index.js';
export interface SessionAssist {
    recap: string;
    suggestion: string;
    replies: string[];
    quote: string;
    asked: boolean;
    forMessageID: string;
    generatedAt: number;
}
export declare const sessionAssistPatch: (assist: SessionAssist | null, reason?: 'revert') => MetadataDecider;
export interface SessionAssistOptions {
    buildOpenCodeUrl: (route: string, query: string) => string;
    getOpenCodeAuthHeaders: () => Record<string, string>;
    getSmallModelService: () => Promise<{
        describeSmallModel: typeof describeSmallModel;
        generateSmallModelText: typeof generateSmallModelText;
    }>;
    getTargets?: () => AssistTargets & Partial<TurnNotificationTargets>;
    quietMs?: number;
    persistSessionAssist?: ((sessionId: string, directory: string | undefined, assist: SessionAssist | null, reason?: 'revert') => void) | null;
    isSessionArchived?: (sessionId: string) => Promise<boolean>;
    isLead?: (sessionId: string) => Promise<boolean>;
    evaluateTurn?: ((input: TurnEndInput) => Promise<AssistTargets | null>) | null;
    lineage?: Pick<ReturnType<typeof createSessionLineage>, 'remember' | 'isChild'> | null;
    onPendingChange?: (change: {
        sessionId: string;
        directory: string | undefined;
        pending: boolean;
    }) => void;
}
export interface AssistEvent {
    type?: unknown;
    properties?: {
        status?: unknown;
        info?: unknown;
        sessionID?: unknown;
        directory?: unknown;
    } | null;
}
export declare const createSessionAssistRuntime: ({ buildOpenCodeUrl, getOpenCodeAuthHeaders, getSmallModelService, getTargets, quietMs, persistSessionAssist, isSessionArchived, isLead, evaluateTurn, lineage, onPendingChange, }: SessionAssistOptions) => {
    processPayload: (payload: AssistEvent | null | undefined, directoryHint?: string, notificationReplyId?: string) => Promise<TurnNotificationVerdict | null> | undefined;
    onRevertCommitted: (sessionId: string, directory: string) => void;
    stop: () => void;
    hasLiveWork: () => boolean;
};
