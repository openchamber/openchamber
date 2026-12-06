export interface PushDeadline {
  deadlineAt?: number | undefined;
}

export const beforePushDeadline = ({ deadlineAt }: PushDeadline, now: () => number = Date.now) => deadlineAt === undefined || now() <= deadlineAt;
