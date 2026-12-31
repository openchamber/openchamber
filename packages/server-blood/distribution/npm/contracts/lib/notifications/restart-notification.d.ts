export interface RestartNotificationInput {
    sessionIds: string[];
    autoResumeSessionIds: string[];
}
export declare const buildRestartNotification: ({ sessionIds, autoResumeSessionIds }: RestartNotificationInput) => {
    title: string;
    body: string;
    tag: string;
    kind: string;
    sessionId: string;
} | null;
