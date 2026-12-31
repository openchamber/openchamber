export declare const DEFAULT_NOTIFICATION_SWITCHES: {
    notifyOnSubtasks: boolean;
    notifyOnCompletion: boolean;
    notifyOnPullRequests: boolean;
    notifyOnError: boolean;
    notifyOnSubagentErrors: boolean;
    notifyOnQuestion: boolean;
    notifyOnWorkDone: boolean;
    notifyOnWaitingOnYou: boolean;
};
export declare const EMPTY_NOTIFICATION_TEMPLATES: {
    readonly completion: {
        readonly title: '';
        readonly message: '';
    };
    readonly error: {
        readonly title: '';
        readonly message: '';
    };
    readonly question: {
        readonly title: '';
        readonly message: '';
    };
    readonly subtask: {
        readonly title: '';
        readonly message: '';
    };
    readonly workDone: {
        readonly title: '';
        readonly message: '';
    };
    readonly waitingOnYou: {
        readonly title: '';
        readonly message: '';
    };
};
export declare const hasOnlyDefaultNotificationTemplates: <Value>(value: Value) => boolean;
