import type { JsonValue } from './contracts.js';
import type { SessionReadFetch } from '../opencode/session-activity.js';
export interface NotificationTemplateInfo {
    id?: unknown;
    title?: unknown;
    sessionTitle?: unknown;
    agent?: unknown;
    mode?: unknown;
    modelID?: unknown;
    model?: unknown;
    parts?: unknown;
    content?: unknown;
}
export interface NotificationTemplateEvent {
    type?: string;
    properties?: {
        info?: NotificationTemplateInfo;
        parts?: unknown;
        sessionTitle?: JsonValue;
        session?: JsonValue;
        directory?: unknown;
    };
}
export interface NotificationTemplateSource {
    buildOpenCodeUrl: (route: string, query: string) => string | URL;
    getOpenCodeAuthHeaders: () => HeadersInit;
    fetchImpl: SessionReadFetch;
    isSpace?: boolean;
    projectNameOf?: (directory: string) => Promise<string>;
    machineNameOf?: () => Promise<string>;
}
export interface NotificationTemplateProject {
    id?: unknown;
    path?: unknown;
    label?: unknown;
}
export interface NotificationTemplateSettings {
    zenModel?: unknown;
    projects?: NotificationTemplateProject[];
    activeProjectId?: unknown;
}
export interface NotificationTemplateVariableValues {
    [key: string]: JsonValue | undefined;
}
export interface NotificationTemplateVariables extends NotificationTemplateVariableValues {
    project_name: string;
    machine_name: string;
    worktree: string;
    branch: string;
    session_name: JsonValue;
    agent_name: string;
    model_name: string;
    last_message: string;
    session_id: string;
}
export interface NotificationTemplateDependencies {
    readSettingsFromDisk: () => Promise<NotificationTemplateSettings>;
    buildOpenCodeUrl: NotificationTemplateSource['buildOpenCodeUrl'];
    getOpenCodeAuthHeaders: NotificationTemplateSource['getOpenCodeAuthHeaders'];
    resolveGitBinaryForSpawn: () => string;
    resolvePrimaryWorktreeRoot?: (directory: string) => PromiseLike<{
        root: string;
    }>;
    chatRoots?: string[];
}
export declare const createNotificationTemplateRuntime: (deps: NotificationTemplateDependencies) => {
    formatProjectLabel: (label: string) => string;
    resolveNotificationTemplate: (template: JsonValue | undefined, variables: NotificationTemplateVariableValues) => string;
    shouldApplyResolvedTemplateMessage: (template: JsonValue | undefined, resolved: string, variables: NotificationTemplateVariableValues) => boolean;
    fetchFreeZenModels: () => Promise<never[]>;
    resolveZenModel: (override?: JsonValue) => Promise<string>;
    extractTextFromParts: (parts: NotificationTemplateInfo['parts'], maxLength?: number) => string;
    extractLastMessageText: (payload: NotificationTemplateEvent | null | undefined, maxLength?: number) => string;
    fetchLastAssistantMessageText: (sessionId: string | undefined, messageId?: JsonValue, maxLength?: number, source?: NotificationTemplateSource) => Promise<string>;
    maybeCacheSessionInfoFromEvent: (payload: NotificationTemplateEvent | null | undefined, { spaceId }?: {
        spaceId?: string | null;
    }) => void;
    buildTemplateVariables: (payload: NotificationTemplateEvent | null | undefined, sessionId?: string, source?: NotificationTemplateSource, template?: {
        title: string;
        message: string;
    } | null) => Promise<NotificationTemplateVariables>;
};
