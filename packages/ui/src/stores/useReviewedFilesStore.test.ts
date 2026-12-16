import { beforeEach, describe, expect, test } from 'bun:test';
import {
  buildDiffFileFingerprint,
  buildWalkthroughFileFingerprints,
  isReviewedFile,
  reviewedFilesScopeFromWalkthrough,
  reviewedFilesScopeKey,
} from '@/lib/reviewedFiles';
import { sessionEvents } from '@/lib/sessionEvents';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { walkthroughFileIdentity } from '@/lib/walkthrough/model';
import type { WalkthroughHunk } from '@/lib/walkthrough/types';
import { readReviewedFile, useReviewedFilesStore } from './useReviewedFilesStore';

const makeHunk = (overrides: Partial<WalkthroughHunk> = {}): WalkthroughHunk => ({
  id: 'h1',
  path: 'src/app.ts',
  oldPath: null,
  status: 'modified',
  scope: 'all',
  header: '@@ -1,2 +1,2 @@',
  newStart: 1,
  added: 1,
  deleted: 1,
  patch: 'diff --git a/src/app.ts b/src/app.ts\n@@ -1,2 +1,2 @@\n-old\n+new\n',
  ...overrides,
});

describe('useReviewedFilesStore', () => {
  beforeEach(() => {
    useReviewedFilesStore.setState({ scopes: {} });
  });

  test('marks and unmarks identical display labels independently across refresh', () => {
    const scopeKey = reviewedFilesScopeKey(getRuntimeKey(), '/repo', { kind: 'working-tree', scope: 'working' });
    const label = String.raw`"bad\200.ts"`;
    const raw = makeHunk({ path: label, fileKey: String.raw`bad\200.ts` });
    const literal = makeHunk({ path: label, fileKey: String.raw`\"bad\\200.ts\"` });
    const rawKey = walkthroughFileIdentity(raw);
    const store = useReviewedFilesStore.getState();
    const fingerprints = buildWalkthroughFileFingerprints([raw, literal]);
    store.markReviewed(scopeKey, rawKey, fingerprints.get(rawKey)!);
    store.reconcileScope(scopeKey, buildWalkthroughFileFingerprints([literal, raw]));
    const files = () => useReviewedFilesStore.getState().scopes[scopeKey]?.files;
    expect(readReviewedFile(files(), label)).toBeUndefined();
    expect(readReviewedFile(files(), rawKey)).toEqual(fingerprints.get(rawKey));
    store.markReviewed(scopeKey, label, fingerprints.get(label)!);
    store.unmarkReviewed(scopeKey, rawKey);
    expect(readReviewedFile(files(), rawKey)).toBeUndefined();
    expect(readReviewedFile(files(), label)).toEqual(fingerprints.get(label));
    store.markReviewed(scopeKey, rawKey, fingerprints.get(rawKey)!);
    store.reconcileScope(scopeKey, buildWalkthroughFileFingerprints([
      literal,
      { ...raw, patch: raw.patch.replace('+new', '+changed') },
    ]));
    expect(readReviewedFile(files(), rawKey)).toBeUndefined();
    expect(readReviewedFile(files(), label)).toEqual(fingerprints.get(label));
  });

  test('produces identical scope keys for walkthrough and changes scopes', () => {
    const wtWorking = reviewedFilesScopeKey('rt', '/repo/', reviewedFilesScopeFromWalkthrough({ kind: 'working-tree', scope: 'working' }));
    const diffWorking = reviewedFilesScopeKey('rt', '/repo', { kind: 'working-tree', scope: 'working' });
    expect(wtWorking).toBe(diffWorking);

    const wtPr = reviewedFilesScopeKey('rt', '/repo', reviewedFilesScopeFromWalkthrough({
      kind: 'pr',
      number: 42,
      sourceRepo: { owner: 'acme', repo: 'app' },
      revision: 'sha-1',
    }));
    const wtPrUpdated = reviewedFilesScopeKey('rt', '/repo', reviewedFilesScopeFromWalkthrough({
      kind: 'pr',
      number: 42,
      sourceRepo: { owner: 'acme', repo: 'app' },
      revision: 'sha-2',
    }));
    const diffPr = reviewedFilesScopeKey('rt', '/repo', {
      kind: 'pr',
      number: 42,
      sourceRepo: { owner: 'acme', repo: 'app' },
    });
    expect(wtPr).toBe(diffPr);
    expect(wtPrUpdated).toBe(diffPr);
  });

  test('shares reviewed state across walkthrough and changes and invalidates when content changes', () => {
    const scopeKey = reviewedFilesScopeKey('rt', '/repo', { kind: 'working-tree', scope: 'working' });
    const wtFingerprints = buildWalkthroughFileFingerprints([makeHunk()]);
    const store = useReviewedFilesStore.getState();

    // Marked in Walkthrough
    store.markReviewed(scopeKey, 'src/app.ts', wtFingerprints.get('src/app.ts')!);

    // Opened in Changes (different fingerprint lane: meta + patchHash) -> stays reviewed and backfills
    const diffFp1 = buildDiffFileFingerprint(
      { path: 'src/app.ts', index: ' ', working_dir: 'M', insertions: 1, deletions: 1 },
      { patch: 'diff --git a/src/app.ts b/src/app.ts\n-old\n+new\n' },
    );
    const invalidated1 = store.reconcileScope(scopeKey, new Map([['src/app.ts', diffFp1]]));
    expect(invalidated1).toEqual([]);
    expect(useReviewedFilesStore.getState().scopes[scopeKey]?.files['src/app.ts']).toEqual({
      walkthroughHash: wtFingerprints.get('src/app.ts')!.walkthroughHash,
      meta: diffFp1.meta,
      patchHash: diffFp1.patchHash,
    });

    // File changes in Changes -> auto-unreviewed and returned in invalidated list
    const diffFp2 = buildDiffFileFingerprint(
      { path: 'src/app.ts', index: ' ', working_dir: 'M', insertions: 2, deletions: 1 },
      { patch: 'diff --git a/src/app.ts b/src/app.ts\n-old\n+new\n+more\n' },
    );
    const invalidated2 = store.reconcileScope(scopeKey, new Map([['src/app.ts', diffFp2]]));
    expect(invalidated2).toEqual(['src/app.ts']);
    expect(useReviewedFilesStore.getState().scopes[scopeKey]).toBeUndefined();
  });

  test('invalidates reviewed file when walkthrough hunk patch changes', () => {
    const scopeKey = reviewedFilesScopeKey('rt', '/repo', { kind: 'branch', baseRef: 'main', headRef: 'feat' });
    const fp1 = buildWalkthroughFileFingerprints([makeHunk()]);
    useReviewedFilesStore.getState().markReviewed(scopeKey, 'src/app.ts', fp1.get('src/app.ts')!);

    const fp2 = buildWalkthroughFileFingerprints([makeHunk({ patch: 'diff --git a/src/app.ts b/src/app.ts\n-old\n+changed\n' })]);
    const invalidated = useReviewedFilesStore.getState().reconcileScope(scopeKey, fp2);
    expect(invalidated).toEqual(['src/app.ts']);
    expect(useReviewedFilesStore.getState().scopes[scopeKey]).toBeUndefined();
  });

  test('prunes reviewed files that leave the scope when pruneMissing is set', () => {
    const scopeKey = reviewedFilesScopeKey('rt', '/repo', { kind: 'working-tree', scope: 'working' });
    const fpA = buildDiffFileFingerprint({ path: 'a.ts', index: ' ', working_dir: 'M', insertions: 1, deletions: 0 });
    const fpB = buildDiffFileFingerprint({ path: 'b.ts', index: ' ', working_dir: 'M', insertions: 1, deletions: 0 });
    useReviewedFilesStore.getState().markReviewed(scopeKey, 'a.ts', fpA);
    useReviewedFilesStore.getState().markReviewed(scopeKey, 'b.ts', fpB);

    const invalidated = useReviewedFilesStore.getState().reconcileScope(
      scopeKey,
      new Map([['b.ts', fpB]]),
      { pruneMissing: true },
    );
    expect(invalidated).toEqual([]);
    expect(Object.keys(useReviewedFilesStore.getState().scopes[scopeKey]?.files ?? {})).toEqual(['b.ts']);
  });

  test('targeted git refresh hint invalidates only matching working-tree paths', () => {
    const runtimeKey = getRuntimeKey();
    const workingKey = reviewedFilesScopeKey(runtimeKey, '/repo', { kind: 'working-tree', scope: 'working' });
    const branchKey = reviewedFilesScopeKey(runtimeKey, '/repo', { kind: 'branch', baseRef: 'main', headRef: 'feat' });
    const fp = buildDiffFileFingerprint({ path: 'src/a.ts', index: ' ', working_dir: 'M', insertions: 1, deletions: 0 });

    // A refresh for café.ts must not invalidate a file literally named like its escapes.
    const saved = String.raw`caf\303\251.ts`;
    const walkthrough = buildWalkthroughFileFingerprints([makeHunk({ path: 'café.ts', patch: `diff --git "a/${saved}" "b/${saved}"\n@@ -1,1 +1,1 @@\n-old\n+new\n` })]);

    useReviewedFilesStore.getState().markReviewed(workingKey, 'src/a.ts', fp);
    useReviewedFilesStore.getState().markReviewed(workingKey, 'src/b.ts', fp);
    useReviewedFilesStore.getState().markReviewed(workingKey, 'café.ts', walkthrough.get('café.ts')!);
    useReviewedFilesStore.getState().markReviewed(workingKey, saved, fp);
    useReviewedFilesStore.getState().markReviewed(branchKey, 'src/a.ts', fp);

    sessionEvents.requestGitRefresh({ directory: '/repo', paths: ['src/a.ts', 'café.ts'] });
    useReviewedFilesStore.getState().reconcileScope(workingKey, walkthrough);

    expect(Object.keys(useReviewedFilesStore.getState().scopes[workingKey]?.files ?? {})).toEqual(['src/b.ts', saved]);
    // Branch scope is unaffected by working-tree refresh hints
    expect(Object.keys(useReviewedFilesStore.getState().scopes[branchKey]?.files ?? {})).toEqual(['src/a.ts']);
  });

  test('unscoped git refresh hint does not clear reviewed files', () => {
    const runtimeKey = getRuntimeKey();
    const workingKey = reviewedFilesScopeKey(runtimeKey, '/repo', { kind: 'working-tree', scope: 'working' });
    const fp = buildDiffFileFingerprint({ path: 'src/a.ts', index: ' ', working_dir: 'M', insertions: 1, deletions: 0 });
    useReviewedFilesStore.getState().markReviewed(workingKey, 'src/a.ts', fp);

    sessionEvents.requestGitRefresh({ directory: '/repo' });

    expect(Object.keys(useReviewedFilesStore.getState().scopes[workingKey]?.files ?? {})).toEqual(['src/a.ts']);
  });
});

// Earlier versions of the Walkthrough named café.ts by git's text for it.
describe('a Reviewed mark the Walkthrough saved under git\'s text for a file', () => {
  const scopeKey = reviewedFilesScopeKey('rt', '/repo', { kind: 'working-tree', scope: 'working' });
  const saved = String.raw`caf\303\251.ts`;
  const patch = `diff --git "a/${saved}" "b/${saved}"\n@@ -1,1 +1,1 @@\n-old\n+new\n`;
  const walkthrough = buildWalkthroughFileFingerprints([makeHunk({ path: 'café.ts', patch })]);
  const changes = new Map([['café.ts', buildDiffFileFingerprint({ path: 'café.ts', index: ' ', working_dir: 'M', insertions: 1, deletions: 1 }, { patch })]]);
  const files = () => useReviewedFilesStore.getState().scopes[scopeKey]?.files ?? {};
  const saveOnMain = () => useReviewedFilesStore.getState().markReviewed(scopeKey, saved, buildWalkthroughFileFingerprints([makeHunk({ path: saved, patch })]).get(saved)!);
  const openChanges = () => useReviewedFilesStore.getState().reconcileScope(scopeKey, changes, { pruneMissing: true });
  const openWalkthrough = () => useReviewedFilesStore.getState().reconcileScope(scopeKey, walkthrough, {
    legacyPaths: new Map([[saved, 'café.ts']]),
  });

  beforeEach(() => {
    useReviewedFilesStore.setState({ scopes: {} });
  });

  test('ends as one mark on the real name that both views show when Changes opens first', () => {
    saveOnMain();

    expect([...openChanges(), ...openWalkthrough()]).toEqual([]);

    expect(files()).toEqual({ 'café.ts': walkthrough.get('café.ts') });
  });

  test('ends as one mark on the real name that both views show when the Walkthrough opens first', () => {
    saveOnMain();

    expect([...openWalkthrough(), ...openChanges()]).toEqual([]);

    expect(files()).toEqual({ 'café.ts': { ...changes.get('café.ts'), ...walkthrough.get('café.ts') } });
  });

  for (const [path, spelling] of [
    ['café\t.ts', String.raw`caf\303\251\t.ts`],
    ['café\t.ts', 'café\\t.ts'],
    ['a"b.ts', String.raw`a\"b.ts`],
    ['del\x7f.ts', String.raw`del\177.ts`],
    ['\x01.ts', String.raw`\001.ts`],
  ] as const) {
    test(`moves a mark saved as ${JSON.stringify(spelling)} to its real name`, () => {
      const escapedPatch = `diff --git "a/${spelling}" "b/${spelling}"\n@@ -1,1 +1,1 @@\n-old\n+new\n`;
      const mark = buildWalkthroughFileFingerprints([makeHunk({ path: spelling, patch: escapedPatch })]).get(spelling)!;
      useReviewedFilesStore.getState().markReviewed(scopeKey, spelling, mark);

      useReviewedFilesStore.getState().reconcileScope(scopeKey, buildWalkthroughFileFingerprints([makeHunk({ path, patch: escapedPatch })]), {
        legacyPaths: new Map([[spelling, path]]),
      });

      expect(files()).toEqual({ [path]: mark });
    });
  }

  for (const [state, mark] of [['valid', null], ['outdated', { walkthroughHash: 'older content' }]] as const) {
    test(`keeps a mark Changes made under the real name when it is valid, beside a ${state} saved mark`, () => {
      useReviewedFilesStore.getState().markReviewed(scopeKey, 'café.ts', changes.get('café.ts')!);
      if (mark) useReviewedFilesStore.getState().markReviewed(scopeKey, saved, mark);
      else saveOnMain();

      openWalkthrough();
      expect(files()['café.ts']).toEqual({ ...changes.get('café.ts'), ...walkthrough.get('café.ts') });
      openChanges();

      expect(files()).toEqual({
        'café.ts': { ...changes.get('café.ts'), ...walkthrough.get('café.ts') },
        [saved]: mark ?? walkthrough.get('café.ts'),
      });
    });
  }

  test('lets Changes prune a mark under git\'s text that no Walkthrough made', () => {
    useReviewedFilesStore.getState().markReviewed(scopeKey, saved, changes.get('café.ts')!);

    openChanges();

    expect(files()).toEqual({});
  });

  test('leaves the mark of a file literally named like git\'s text when that file is in the view', () => {
    const literal = buildWalkthroughFileFingerprints([makeHunk({ path: saved, patch: 'diff --git a/x b/x\n@@ -1,1 +1,1 @@\n-a\n+b\n' })]);
    useReviewedFilesStore.getState().markReviewed(scopeKey, saved, literal.get(saved)!);

    useReviewedFilesStore.getState().reconcileScope(scopeKey, new Map([...walkthrough, ...literal]));

    expect(files()).toEqual({ [saved]: literal.get(saved) });
  });

  test('does not consume an ambiguous saved mark when Changes lists its spelling as a literal path', () => {
    saveOnMain();
    const copiedMark = files()[saved];
    const literal = changes.get('café.ts')!;
    useReviewedFilesStore.getState().reconcileScope(scopeKey, new Map([[saved, literal]]), { pruneMissing: true });
    expect(files()).toEqual({ [saved]: copiedMark });
    expect(isReviewedFile(saved, copiedMark, literal)).toBe(false);
  });

  test('marking and unmarking the literal file leaves the old café.ts mark available for later migration', () => {
    saveOnMain();
    const old = files()[saved];
    const literal = buildWalkthroughFileFingerprints([makeHunk({ path: saved, fileKey: String.raw`caf\\303\\251.ts` })]).get(saved)!;
    const store = useReviewedFilesStore.getState();
    const current = new Map([...walkthrough, [saved, literal] as const]);
    store.reconcileScope(scopeKey, current);

    store.markReviewed(scopeKey, saved, literal);
    store.reconcileScope(scopeKey, current);
    expect(readReviewedFile(files(), saved)).toEqual(literal);
    expect(files()[saved]).toEqual(old);

    store.unmarkReviewed(scopeKey, saved);
    expect(readReviewedFile(files(), saved)).toEqual(old);
    expect(isReviewedFile(saved, old, literal)).toBe(false);

    openWalkthrough();
    expect(files()).toEqual({ 'café.ts': walkthrough.get('café.ts') });
  });

  test('takes the saved mark once Changes finds the one under the real name outdated', () => {
    const outdated = buildDiffFileFingerprint({ path: 'café.ts', index: ' ', working_dir: 'M', insertions: 2, deletions: 2 }, { patch: 'older' });
    useReviewedFilesStore.getState().markReviewed(scopeKey, 'café.ts', outdated);
    saveOnMain();

    openWalkthrough();
    openWalkthrough();
    openChanges();
    openWalkthrough();

    expect(files()).toEqual({ 'café.ts': walkthrough.get('café.ts') });
  });

  test('shows no saved mark in Changes that no longer matches the file', () => {
    useReviewedFilesStore.getState().markReviewed(scopeKey, saved, { walkthroughHash: 'older content' });

    openChanges();
    expect(files()['café.ts']).toBeUndefined();
    openWalkthrough();

    expect(files()).toEqual({ [saved]: { walkthroughHash: 'older content' } });
  });

  test('leaves the source mark untouched when the destination initially has a mark', () => {
    useReviewedFilesStore.getState().markReviewed(scopeKey, 'café.ts', { walkthroughHash: 'outdated' });
    saveOnMain();

    openWalkthrough();

    expect(files()).toEqual({ [saved]: walkthrough.get('café.ts') });
  });

  test('keeps old marks when the server withholds a mapping, including a rename or a collision', () => {
    saveOnMain();
    const before = files();
    const renamed = buildWalkthroughFileFingerprints([makeHunk({ path: 'café.ts', oldPath: 'before.ts', status: 'renamed', patch })]);
    useReviewedFilesStore.getState().reconcileScope(scopeKey, renamed);
    useReviewedFilesStore.getState().reconcileScope(scopeKey, walkthrough);
    expect(files()).toBe(before);
  });
});
