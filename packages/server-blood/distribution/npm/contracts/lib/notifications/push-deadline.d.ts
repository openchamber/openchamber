export interface PushDeadline {
    deadlineAt?: number | undefined;
}
export declare const beforePushDeadline: ({ deadlineAt }: PushDeadline, now?: () => number) => boolean;
