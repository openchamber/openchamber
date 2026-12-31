import { binding } from '../../native.js';
import { UNREADABLE_EVENT_TEXT, UNREADABLE_NEXT } from './unreadable.js';
import type * as API from '../../../contracts/lib/pr-watch/wake-message.js';
export type { PrWatchEvent, WakeSummary } from '../../../contracts/lib/pr-watch/wake-message.js';

export const PR_WATCH_SOURCE = 'openchamber-pr-watch';
export const EVENT_TEXT: typeof API.EVENT_TEXT = {
  merged: 'it was merged', closed: 'it was closed without merging',
  'checks-failed': 'a check failed', 'checks-passed': 'every check passed',
  conflict: 'it conflicts with its base branch', behind: 'its branch is behind the base branch',
  'queue-removed': 'it was removed from the merge queue', activity: 'someone commented or reviewed',
  unreadable: UNREADABLE_EVENT_TEXT,
};
export const EVENTS: API.PrWatchEvent[] = [
  'merged', 'closed', 'checks-failed', 'checks-passed', 'conflict', 'behind', 'queue-removed', 'activity', 'unreadable',
];
const wake = binding<(watch: Parameters<typeof API.buildWakeMessage>[0], number: number, labels: typeof EVENT_TEXT,
  unreadable: string, source: string) => ReturnType<typeof API.buildWakeMessage>>('pr.wake');
export const buildWakeMessage: typeof API.buildWakeMessage = (watch, number) =>
  wake(watch, number, EVENT_TEXT, UNREADABLE_NEXT, PR_WATCH_SOURCE);
