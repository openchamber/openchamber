import { describe, expect, test } from 'bun:test';

import type { GitQuickPushRecord } from '@maduoduo/ui/stores/useGitQuickPushStore';
import type { ChatMessageEntry } from './types';
import type { TimelineEntry } from './timelineEntries';
import { mergeQuickPushRecordEntries, timelineEntryEndTime } from './quickPushEntries';

const message = (id: string, created: number, completed?: number): ChatMessageEntry => ({
  info: { id, role: 'assistant', time: { created, completed } },
  parts: [],
} as unknown as ChatMessageEntry);

const record = (id: string, createdAt: number): GitQuickPushRecord => ({
  id,
  stage: 'success',
  directory: '/repo',
  repoUrl: '',
  branch: 'main',
  statusKey: 'gitView.quickPush.status.committedAndPushed',
  error: null,
  createdAt,
});

const turnEntry = (endTime: number): TimelineEntry => ({
  kind: 'turn',
  key: 'turn:a',
  isLastTurn: false,
  turn: {
    completedAt: endTime,
    userMessage: message('user-a', endTime - 20),
    assistantMessages: [],
  } as unknown as Extract<TimelineEntry, { kind: 'turn' }>['turn'],
});

const ungroupedEntry = (created: number): TimelineEntry => ({
  kind: 'ungrouped',
  key: 'msg:b',
  message: message('b', created),
});

describe('quick push record insertion', () => {
  test('inserts a record after the last entry that ended before it', () => {
    const entries = [turnEntry(100), ungroupedEntry(200)];
    const merged = mergeQuickPushRecordEntries(entries, [record('r1', 150), record('r2', 250)]);

    expect(merged.map((entry) => entry.key)).toEqual(['turn:a', 'qpush:r1', 'msg:b', 'qpush:r2']);
  });

  test('keeps records after the whole flow when they are newest', () => {
    const merged = mergeQuickPushRecordEntries([ungroupedEntry(100)], [record('r1', 200)]);

    expect(merged.map((entry) => entry.key)).toEqual(['msg:b', 'qpush:r1']);
  });

  test('returns the original entries when no records exist', () => {
    const entries = [ungroupedEntry(100)];

    expect(mergeQuickPushRecordEntries(entries, [])).toBe(entries);
  });

  test('measures an entry by its completion time', () => {
    expect(timelineEntryEndTime(turnEntry(300))).toBe(300);
    expect(timelineEntryEndTime(ungroupedEntry(200))).toBe(200);
    expect(timelineEntryEndTime({ kind: 'quick-push-record', key: 'q', record: record('r', 400) })).toBe(400);
  });
});
