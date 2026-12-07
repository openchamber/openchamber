import { describe, expect, test } from 'bun:test';

import type { QuickPushConflictFileDetail } from '@maduoduo/shared/quick-push';
import { composeConflictMerge, countResolvedConflictBlocks, createConflictChoices, hasUnresolvedConflictMarkers } from './conflict-merge';

const detail = (overrides: Partial<QuickPushConflictFileDetail> = {}): QuickPushConflictFileDetail => ({
  path: 'conflict.txt',
  isBinary: false,
  resultText: '',
  previewText: '',
  baseText: 'base',
  oursText: 'ours',
  theirsText: 'theirs',
  baseExists: true,
  oursExists: true,
  theirsExists: true,
  hasUnmergedStages: true,
  blocks: [],
  ...overrides,
});

describe('unresolved conflict marker detection', () => {
  test('allows a literal marker line that already exists on every side', () => {
    const literal = '<<<<<<< HEAD';
    const mergeDetail = detail({
      baseText: `intro\n${literal}\nbase-change`,
      oursText: `intro\n${literal}\nlocal-change`,
      theirsText: `intro\n${literal}\nremote-change`,
    });

    expect(hasUnresolvedConflictMarkers(`intro\n${literal}\nlocal-change`, mergeDetail)).toBe(false);
  });

  test('rejects a generated marker line that is not part of the source sides', () => {
    const mergeDetail = detail();

    expect(hasUnresolvedConflictMarkers('intro\n<<<<<<< ours\nremote-change', mergeDetail)).toBe(true);
    expect(hasUnresolvedConflictMarkers('intro\nremote-change\n>>>>>>> theirs', mergeDetail)).toBe(true);
  });
});

describe('conflict merge composition', () => {
  test('keeps base text when neither side is accepted', () => {
    const file = detail({
      previewText: 'base',
      blocks: [{
        startLine: 1, endLine: 1, oursText: 'ours', baseText: 'base', theirsText: 'theirs',
        oursStartLine: 1, baseStartLine: 1, theirsStartLine: 1,
      }],
    });
    const result = composeConflictMerge(file, [{ left: false, right: false }]);

    expect(result.text).toBe('base');
    expect(result.ranges).toEqual([{ start: 1, end: 1 }]);
    expect(countResolvedConflictBlocks([{ left: false, right: false }])).toBe(0);
  });

  test('accepts each side and both sides per hunk', () => {
    const file = detail({
      previewText: 'base',
      blocks: [{
        startLine: 1, endLine: 1, oursText: 'ours', baseText: 'base', theirsText: 'theirs',
        oursStartLine: 1, baseStartLine: 1, theirsStartLine: 1,
      }],
    });

    expect(composeConflictMerge(file, [{ left: true, right: false }]).text).toBe('ours');
    expect(composeConflictMerge(file, [{ left: false, right: true }]).text).toBe('theirs');
    expect(composeConflictMerge(file, [{ left: true, right: true }]).text).toBe('ours\ntheirs');
    expect(countResolvedConflictBlocks([{ left: true, right: false }])).toBe(1);
  });

  test('keeps a zero-length anchor for an insert-only hunk', () => {
    const file = detail({
      previewText: 'line1\nline2',
      blocks: [{
        startLine: 1, endLine: 0, oursText: 'inserted', baseText: '', theirsText: 'other',
        oursStartLine: 1, baseStartLine: 0, theirsStartLine: 1,
      }],
    });
    const result = composeConflictMerge(file, [{ left: false, right: false }]);

    expect(result.text).toBe('line1\nline2');
    expect(result.ranges[0].start).toBeGreaterThan(result.ranges[0].end);
  });

  test('creates one empty choice per hunk', () => {
    const file = detail({
      blocks: [
        { startLine: 1, endLine: 1, oursText: 'a', baseText: 'b', theirsText: 'c', oursStartLine: 1, baseStartLine: 1, theirsStartLine: 1 },
        { startLine: 3, endLine: 3, oursText: 'd', baseText: 'e', theirsText: 'f', oursStartLine: 3, baseStartLine: 3, theirsStartLine: 3 },
      ],
    });

    expect(createConflictChoices(file)).toEqual([
      { left: false, right: false },
      { left: false, right: false },
    ]);
  });
});
