import { escapeAttribute } from '../dispatch-results/runtime.js';
import { UNREADABLE_EVENT_TEXT, UNREADABLE_NEXT } from './unreadable.js';

export const PR_WATCH_SOURCE = 'openchamber-pr-watch';

export const EVENT_TEXT = {
  merged: 'it was merged',
  closed: 'it was closed without merging',
  'checks-failed': 'a check failed',
  'checks-passed': 'every check passed',
  conflict: 'it conflicts with its base branch',
  behind: 'its branch is behind the base branch',
  'queue-removed': 'it was removed from the merge queue',
  activity: 'someone commented or reviewed',
  unreadable: UNREADABLE_EVENT_TEXT,
};

export type PrWatchEvent = keyof typeof EVENT_TEXT;

export const EVENTS: PrWatchEvent[] = [
  'merged', 'closed', 'checks-failed', 'checks-passed', 'conflict', 'behind', 'queue-removed', 'activity', 'unreadable',
];

export interface WakeSummary {
  events: PrWatchEvent[];
  failedChecks: string[];
  authors: string[];
  queueRemovalReason?: string | undefined;
}

const MAX_NAMES = 8;

const cleanNames = (names: string[]) => Array.from(new Set(names.map((name) => name.replace(/[<>\s]+/g, ' ').trim().slice(0, 80)).filter(Boolean)));

const nameList = (names: string[]) => {
  const clean = cleanNames(names);
  if (clean.length === 0) return '';
  const shown = clean.slice(0, MAX_NAMES).join(', ');
  return clean.length > MAX_NAMES ? `${shown} and ${clean.length - MAX_NAMES} more` : shown;
};

const describeEvent = (event: PrWatchEvent, wake: WakeSummary) => {
  if (event === 'queue-removed' && wake.queueRemovalReason) return `${EVENT_TEXT[event]} (${wake.queueRemovalReason})`;
  const names = event === 'checks-failed' ? nameList(wake.failedChecks) : event === 'activity' ? nameList(wake.authors) : '';
  return names ? `${EVENT_TEXT[event]} (${names})` : EVENT_TEXT[event];
};

export const buildWakeMessage = (watch: { url: string; wake: WakeSummary }, number: number) => {
  const changes = watch.wake.events.map((event) => describeEvent(event, watch.wake));
  const finished = watch.wake.events.some((event) => event === 'merged' || event === 'closed');
  const next = finished
    ? 'There is nothing more to wait for.'
    : watch.wake.events.includes('unreadable')
      ? UNREADABLE_NEXT
      : 'You are no longer watching it. Read what changed and act on it; call wait.start with source "pr" again when you need to wait for it once more.';
  return {
    text: `<openchamber-pull-request url="${escapeAttribute(watch.url)}" number="${number}">\nPull request #${number}: ${changes.join('; ')}.\n${next}\n</openchamber-pull-request>`,
    description: `Pull request #${number}: ${changes.join(', ')}`,
    metadata: {
      source: PR_WATCH_SOURCE,
      url: watch.url,
      events: watch.wake.events,
      failedChecks: cleanNames(watch.wake.failedChecks),
      authors: cleanNames(watch.wake.authors),
      queueRemovalReason: watch.wake.queueRemovalReason,
    },
  };
};
