import { beforeEach, expect, test } from 'bun:test';

import { beginFilePathMove } from './filePathMoves';
import { discardFileDraftsUnder, keepFileDraft, readFileDraft, useFileDraftsStore } from './fileDrafts';

const keep = (path: string, draft: string) => keepFileDraft(path, { draft, baseline: '', lineEnding: '\n' });

beforeEach(() => {
  useFileDraftsStore.setState({ drafts: {}, pendingClose: null });
});

test('a renamed or moved file takes its unsaved text to the new path', () => {
  keep('/repo/src/a.ts', 'a');
  keep('/repo/srcx/b.ts', 'b');

  beginFilePathMove('/repo/src').commit('/repo/lib/src');

  expect(readFileDraft('/repo/src/a.ts')).toBeNull();
  expect(readFileDraft('/repo/lib/src/a.ts')).toMatchObject({ path: '/repo/lib/src/a.ts', draft: 'a' });
  expect(readFileDraft('/repo/srcx/b.ts')?.draft).toBe('b');
});

test('deleting a file or folder drops the unsaved text inside it, and only there', () => {
  keep('/repo/src/a.ts', 'a');
  keep('/repo/src/deep/c.ts', 'c');
  keep('/repo/srcx/b.ts', 'b');

  discardFileDraftsUnder('/repo/src');

  expect(readFileDraft('/repo/src/a.ts')).toBeNull();
  expect(readFileDraft('/repo/src/deep/c.ts')).toBeNull();
  expect(readFileDraft('/repo/srcx/b.ts')?.draft).toBe('b');
});

test('a Windows path keeps one draft whatever the drive letter case', () => {
  keep('C:/repo/a.ts', 'a');
  expect(readFileDraft('c:/repo/a.ts')?.draft).toBe('a');
});
