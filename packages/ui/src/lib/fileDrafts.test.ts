import { beforeEach, expect, test } from 'bun:test';

import { beginFilePathMove } from './filePathMoves';
import { discardFileDraftsUnder, filePathChangeCount, keepFileDraft, keepWaitingComment, readFileDraft, takeWaitingComment, useFileDraftsStore } from './fileDrafts';
import { getRuntimeKey } from './runtime-switch';

const keep = (path: string, draft: string) => keepFileDraft(path, { draft, lineEnding: '\n' });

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

test('a comment kept after its file moved goes through every move and delete since its view opened the file', () => {
  const comment = { runtimeKey: getRuntimeKey(), code: '', startLine: 1, endLine: 1, text: 'mine' };
  const takenAt = (path: string) => takeWaitingComment(path, 'lines', null)?.text;

  let opened = filePathChangeCount();
  beginFilePathMove('/repo/a.ts').commit('/repo/b.ts');
  beginFilePathMove('/repo/b.ts').commit('/repo/c.ts');
  keepWaitingComment('/repo/a.ts', 'lines', comment, opened);
  expect(takenAt('/repo/c.ts')).toBe('mine');

  opened = filePathChangeCount();
  beginFilePathMove('/repo/dir/x.ts').commit('/repo/elsewhere/x.ts');
  beginFilePathMove('/repo/dir').commit('/repo/renamed');
  keepWaitingComment('/repo/dir/x.ts', 'lines', comment, opened);
  keepWaitingComment('/repo/dir/y.ts', 'lines', comment, opened);
  expect(takenAt('/repo/elsewhere/x.ts')).toBe('mine');
  expect(takenAt('/repo/renamed/y.ts')).toBe('mine');

  opened = filePathChangeCount();
  beginFilePathMove('/repo/c.ts').commit('/repo/d.ts');
  discardFileDraftsUnder('/repo/d.ts');
  keepWaitingComment('/repo/c.ts', 'lines', comment, opened);
  expect(takenAt('/repo/d.ts')).toBeUndefined();

  keepWaitingComment('/repo/a.ts', 'lines', comment, filePathChangeCount());
  expect(takenAt('/repo/a.ts')).toBe('mine');
});

test('a comment waits for its file only on the server it was typed on', () => {
  keepWaitingComment('/repo/a.ts', 'lines', { runtimeKey: 'another server', code: '', startLine: 1, endLine: 1, text: 'theirs' }, filePathChangeCount());
  beginFilePathMove('/repo/a.ts').commit('/repo/b.ts');

  expect(takeWaitingComment('/repo/a.ts', 'lines', null)).toBeNull();
  expect(takeWaitingComment('/repo/b.ts', 'lines', null)).toBeNull();
});

test('a Windows path keeps one draft whatever the drive letter case', () => {
  keep('C:/repo/a.ts', 'a');
  expect(readFileDraft('c:/repo/a.ts')?.draft).toBe('a');
});
