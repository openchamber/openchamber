import { beforeEach, expect, test } from 'bun:test';

import { closeDeletedPath } from '@/components/views/files/closeDeletedPath';
import { getInlineCommentDraftKey, useInlineCommentDraftStore } from '@/stores/useInlineCommentDraftStore';
import { beginFilePathMove } from './filePathMoves';
import { getRuntimeKey } from './runtime-switch';
import { fileCommentKey, fileCommentStore, heldCommentImageNames, type FileCommentPlace, type UnfinishedComment } from './unfinishedComments';

const target = { directory: '/repo', sessionKey: 'ses_1' };
const kinds: FileCommentPlace['kind'][] = ['line', 'whole-file', 'quote'];
const placeOf = (path: string, kind: FileCommentPlace['kind'], runtimeKey = getRuntimeKey()) => ({ runtimeKey, path, kind });
const read = (path: string, kind: FileCommentPlace['kind'] = 'line') => fileCommentStore.getState().fields[fileCommentKey(placeOf(path, kind))];

const keep = (place: FileCommentPlace, comment: Partial<UnfinishedComment> = {}) => {
  const fresh = { selection: { start: 2, end: 3 }, text: `note ${place.path}`, ...comment };
  fileCommentStore.setState((state) => ({ fields: { ...state.fields, [fileCommentKey(place)]: { place, fresh, edits: {} } } }));
};

beforeEach(() => {
  useInlineCommentDraftStore.setState({ drafts: {} });
  fileCommentStore.setState({ fields: {} });
});

test('with no view open, a moved folder carries every kind of comment and leaves other paths and servers alone', () => {
  for (const kind of kinds) keep(placeOf('/repo/src/a.ts', kind));
  keep(placeOf('/repo/srcx/b.ts', 'line'));
  const elsewhere = placeOf('/repo/src/a.ts', 'line', 'another-server');
  keep(elsewhere);

  beginFilePathMove('/repo/src').commit('/repo/lib');

  for (const kind of kinds) {
    expect(read('/repo/src/a.ts', kind)).toBeUndefined();
    expect(read('/repo/lib/a.ts', kind)?.fresh).toMatchObject({ text: 'note /repo/src/a.ts', selection: { start: 2, end: 3 } });
  }
  expect(read('/repo/srcx/b.ts')).toBeDefined();
  expect(fileCommentStore.getState().fields[fileCommentKey(elsewhere)]).toBeDefined();
});

test('with another root shown, a deleted file or folder drops its comments, so a recreated path starts empty', () => {
  for (const kind of kinds) keep(placeOf('/repo/src/deep/a.ts', kind));
  keep(placeOf('/repo/b.ts', 'line'));
  keep(placeOf('/repo/srcx/c.ts', 'line'));

  closeDeletedPath({ tabs: '/other', files: '/other' }, '/repo/src');
  closeDeletedPath({ tabs: '/other', files: '/other' }, '/repo/b.ts');

  expect(Object.values(fileCommentStore.getState().fields).map((fields) => fields.place?.path)).toEqual(['/repo/srcx/c.ts']);
});

test('a move relabels the saved comment of an unsaved edit, and losing that comment ends the edit', () => {
  const drafts = useInlineCommentDraftStore.getState();
  const draftId = drafts.addDraft(target, { source: 'file', fileLabel: '/repo/a.ts', startLine: 2, endLine: 2, code: 'x', language: '', text: 'saved' });
  const targetKey = getInlineCommentDraftKey(getRuntimeKey(), target.directory, target.sessionKey);
  if (!draftId || !targetKey) throw new Error('draft was not created');
  const place = placeOf('/repo/a.ts', 'line');
  const edit = { selection: { start: 2, end: 2 }, text: 'edited', images: new Map([['image-7.png', new File([''], 'image-7.png')]]), editing: { draftId, target, sessionId: target.sessionKey, savedText: 'saved' } };
  fileCommentStore.setState({ fields: { [fileCommentKey(place)]: { place, edits: { [targetKey]: edit } } } });

  beginFilePathMove('/repo/a.ts').commit('/repo/b.ts');
  expect(drafts.getDrafts(target)[0]).toMatchObject({ id: draftId, fileLabel: '/repo/b.ts', text: 'saved' });
  expect(read('/repo/b.ts')?.edits[targetKey]).toBe(edit);
  expect(heldCommentImageNames()).toEqual(['image-7.png']);

  drafts.removeDraft(target, draftId);
  expect(fileCommentStore.getState().fields).toEqual({});
  expect(heldCommentImageNames()).toEqual([]);
});

test('an edit returns with its comment when a send fails, and stays gone after an accepted one', () => {
  const drafts = useInlineCommentDraftStore.getState();
  const draftId = drafts.addDraft(target, { source: 'file', fileLabel: '/repo/a.ts', startLine: 2, endLine: 2, code: 'x', language: '', text: 'saved' });
  const targetKey = getInlineCommentDraftKey(getRuntimeKey(), target.directory, target.sessionKey);
  if (!draftId || !targetKey) throw new Error('draft was not created');
  const place = placeOf('/repo/a.ts', 'line');
  const edit = { selection: { start: 2, end: 2 }, text: 'edited', images: new Map([['image-7.png', new File([''], 'image-7.png')]]), editing: { draftId, target, sessionId: target.sessionKey, savedText: 'saved' } };
  fileCommentStore.setState({ fields: { [fileCommentKey(place)]: { place, edits: { [targetKey]: edit } } } });

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const sent = drafts.consumeDrafts(target);
    expect(read('/repo/a.ts')).toBeUndefined();
    if (attempt === 0) keep(place, { text: 'typed meanwhile' });
    drafts.restoreDrafts(target, sent);
    expect(read('/repo/a.ts')).toMatchObject({ place, edits: { [targetKey]: edit } });
    expect(read('/repo/a.ts')?.fresh?.text).toBe(attempt === 0 ? 'typed meanwhile' : undefined);
    fileCommentStore.setState({ fields: { [fileCommentKey(place)]: { place, edits: { [targetKey]: edit } } } });
  }

  drafts.consumeDrafts(target);
  drafts.addDraft(target, { source: 'file', fileLabel: '/repo/a.ts', startLine: 2, endLine: 2, code: 'x', language: '', text: 'next' });
  expect(fileCommentStore.getState().fields).toEqual({});
});
