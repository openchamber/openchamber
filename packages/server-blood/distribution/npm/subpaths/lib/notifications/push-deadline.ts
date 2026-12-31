import { binding } from '../../native.js';

export const beforePushDeadline = binding<(options: { deadlineAt?: number }, now?: () => number) => boolean>('account.beforePushDeadline');
