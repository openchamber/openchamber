import { afterEach, describe, expect, test } from 'bun:test';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { diffDraftFileKey, isUnresolvedDiffDraft, useInlineCommentDraftStore, type InlineCommentDraft } from './useInlineCommentDraftStore';

const target = { directory: '/repo', sessionKey: 'session-1' };
const owner = () => ({ ...target, runtimeKey: getRuntimeKey() });
const hash = 'a'.repeat(40);
const saved = String.raw`caf\303\251.ts`;
const paths = new Map([[saved, 'café.ts']]);
const comment = {
  source: 'diff',
  origin: { kind: 'commit', hash, directory: target.directory },
  fileLabel: saved,
  startLine: 0,
  endLine: 0,
  code: '',
  language: '',
  text: 'Keep this short.',
} satisfies Omit<InlineCommentDraft, 'id' | 'sessionKey' | 'createdAt'>;
const store = () => useInlineCommentDraftStore.getState();

describe('persisted Walkthrough draft labels', () => {
  afterEach(() => {
    useInlineCommentDraftStore.setState({ drafts: {} });
  });

  test('keeps an unsent café.ts comment attached to its original commit', () => {
    store().addDraft(target, comment);
    const before = store().getDrafts(target)[0];

    store().migrateCommitDraftLabels(owner(), hash, paths);
    store().migrateCommitDraftLabels(owner(), hash, paths);

    expect(store().getDrafts(target)).toEqual([{ ...before, fileLabel: 'café.ts', diffFileKey: diffDraftFileKey('/repo', 'café.ts') }]);
  });

  test('leaves labels unchanged without a unique path, in another origin, or beside an existing draft on the decoded path', () => {
    store().addDraft(target, comment);
    const before = store().getDrafts(target);
    store().migrateCommitDraftLabels(owner(), hash, new Map());
    store().migrateCommitDraftLabels(owner(), 'b'.repeat(40), paths);
    expect(store().getDrafts(target)).toBe(before);

    store().addDraft(target, { ...comment, fileLabel: 'café.ts' });
    const collision = store().getDrafts(target);
    store().migrateCommitDraftLabels(owner(), hash, paths);
    expect(store().getDrafts(target)).toBe(collision);
  });

  test('leaves drafts on another worktree or a mutable diff alone', () => {
    store().addDraft(target, { ...comment, origin: { kind: 'working-tree' } });
    store().addDraft(target, { ...comment, origin: { ...comment.origin, directory: '/elsewhere' } });
    store().addDraft(target, { ...comment, diffFileKey: diffDraftFileKey('/repo', saved) });
    const before = store().getDrafts(target);
    store().migrateCommitDraftLabels(owner(), hash, paths);
    expect(store().getDrafts(target)).toBe(before);
  });

  test('keeps a legacy draft in the composer alongside two keyed drafts with the same visible label', () => {
    const raw = String.raw`bad\200.ts`;
    const fileLabel = `"${raw}"`;
    store().addDraft(target, { ...comment, fileLabel });
    const legacy = store().getDrafts(target)[0];
    const rawKey = diffDraftFileKey('/repo', raw, false);
    const literalKey = diffDraftFileKey('/repo', fileLabel);
    store().addDraft(target, { ...comment, fileLabel, diffFileKey: rawKey });
    store().addDraft(target, { ...comment, fileLabel, diffFileKey: literalKey });
    store().migrateCommitDraftLabels(owner(), hash, paths);
    const drafts = store().getDrafts(target);
    expect(drafts.filter(isUnresolvedDiffDraft)).toEqual([legacy]);
    expect(new Set(drafts.flatMap((draft) => draft.diffFileKey ?? []))).toEqual(new Set([rawKey, literalKey]));
  });
});
