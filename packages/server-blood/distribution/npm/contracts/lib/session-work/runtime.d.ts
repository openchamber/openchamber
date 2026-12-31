import type { JsonValue } from '../event-stream/contracts.js';
import type { createSessionLineage } from '../session-lineage.js';
import type { SessionActivityProbe } from '../opencode/session-activity.js';
import type { ClassifierEndpoint } from '../routing/classifier.js';
import type { createJevClient } from '../routing/jev.js';
import type { AssistTargets } from '../session-assist/contracts.js';
import type { createGlobalMessageStreamHub } from '../event-stream/global-hub.js';
import type { WorkMetadataPatch } from './state.js';
import type { SessionMetadata } from '../openchamber-sessions/session-metadata-store.js';
export interface SessionWorkOptions {
    buildOpenCodeUrl: (route: string, query: string) => string;
    getOpenCodeAuthHeaders: () => Record<string, string>;
    getSettings?: () => {
        enabled: boolean;
        pinnedInWork: boolean;
        doneHint: boolean;
        reviewOffer: boolean;
    };
    classifierEndpoint: () => Promise<ClassifierEndpoint | null>;
    jev: Pick<ReturnType<typeof createJevClient>, 'ask'>;
    readMetadata: (sessionId: string, directory: string) => Promise<SessionMetadata | null | undefined>;
    updateMetadata: (sessionId: string, decide: (metadata: SessionMetadata | null | undefined) => WorkMetadataPatch | null, options: {
        directory: string | undefined;
    }) => Promise<{
        changed: boolean;
    }>;
    isSessionArchived?: (sessionId: string) => Promise<boolean>;
    isWorktreePinned?: (directory: string) => Promise<boolean>;
    chatRoots?: string[];
    lineage?: Pick<ReturnType<typeof createSessionLineage>, 'remember' | 'isChild'> | null;
    activityProbe?: SessionActivityProbe | null;
    globalEventHub?: Pick<ReturnType<typeof createGlobalMessageStreamHub>, 'subscribeEvent'> | null;
    now?: () => number;
    openRetryDelaysMs?: number[];
    doneHintDelayMs?: number;
}
export interface WorkEvent {
    type?: string;
    properties?: {
        directory?: string | undefined;
    };
}
export interface TurnEndInput {
    sessionId: string;
    directory: string;
    assist: AssistTargets;
    notifications?: TurnNotificationTargets;
    notificationReplyId?: string | undefined;
    onVerdict?: (verdict: TurnNotificationVerdict) => void;
}
export interface TurnNotificationTargets {
    workDone: boolean;
    waitingOnYou: boolean;
}
export interface TurnNotificationVerdict {
    kind: keyof TurnNotificationTargets;
    messageId: string;
    isCurrent: () => boolean;
}
export declare function createSessionWorkRuntime({ buildOpenCodeUrl, getOpenCodeAuthHeaders, getSettings, classifierEndpoint, jev, readMetadata, updateMetadata, isSessionArchived, isWorktreePinned, chatRoots, lineage, activityProbe, globalEventHub, now, openRetryDelaysMs, doneHintDelayMs, }: SessionWorkOptions): {
    processPayload: (payload: WorkEvent, directoryHint?: string) => void;
    processWirePayload: (payload: JsonValue | undefined, directory?: string) => Promise<void> | undefined;
    evaluateTurnEnd: ({ sessionId, directory, assist, notifications, notificationReplyId, onVerdict }: TurnEndInput) => Promise<{
        recap: boolean;
        suggestion: boolean;
    } | null>;
    renewWaitingSign: (sessionId: string) => Promise<void>;
    stop: () => void;
};
