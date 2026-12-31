export type PullRequestNotificationEvent = 'merged' | 'closed' | 'removed' | 'checks-failed';
export declare const pullRequestNotificationTitle: (locale: string, event: PullRequestNotificationEvent) => string;
