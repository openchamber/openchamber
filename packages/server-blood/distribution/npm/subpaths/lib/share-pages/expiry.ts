import { binding } from '../../native.js';

export const workingDaysDeadline = binding<(start: number) => number>('account.workingDaysDeadline');
export const shareDeadline = binding<(start: number, hours?: number) => number>('account.shareDeadline');
