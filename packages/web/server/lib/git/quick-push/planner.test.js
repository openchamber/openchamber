import { describe, expect, it, vi } from 'vitest';

import { buildQuickPushDiffPayload, runQuickPushCommitPlanner } from './planner.js';

const EMPTY_PLAN = { files: [], subject: '' };

const diffTextsFor = (paths) => paths.map((path) => ({
  path,
  staged: '',
  unstaged: `diff ${path}`,
}));

describe('quick push commit planner', () => {
  it('keeps only changed files, trims names, deduplicates and forwards the preferred model', async () => {
    const changedFiles = ['src/a.ts', 'src/b.ts', 'docs/readme.md'];
    let capturedRequest;
    const generateText = vi.fn(async (request) => {
      capturedRequest = request;
      return JSON.stringify({
        files: [' src/a.ts ', '../etc/passwd', 'src/a.ts', 'src/b.ts', 'unknown.ts'],
        subject: ' feat(core): 修复问题 ',
      });
    });
    const readDiffs = vi.fn(async (_directory, paths) => diffTextsFor(paths));

    const plan = await runQuickPushCommitPlanner({
      directory: '/repository',
      changedFiles,
      preferredProviderID: 'provider_one',
      preferredModelID: 'model_one',
    }, { generateText, readDiffs });

    expect(plan).toEqual({ files: ['src/a.ts', 'src/b.ts'], subject: 'feat(core): 修复问题' });
    expect(readDiffs).toHaveBeenCalledWith('/repository', changedFiles);
    expect(capturedRequest.preferredProviderID).toBe('provider_one');
    expect(capturedRequest.preferredModelID).toBe('model_one');
    expect(capturedRequest.responseSchema).toMatchObject({ type: 'object' });
    expect(capturedRequest.prompt).toContain('- src/a.ts');
    expect(capturedRequest.prompt).toContain('diff src/a.ts');
  });

  it.each([
    ['malformed text', 'not json'],
    ['an array instead of an object', '[]'],
    ['an empty file list', '{"files":[],"subject":"feat: x"}'],
    ['a missing subject', '{"files":["src/a.ts"]}'],
    ['a non-string subject', '{"files":["src/a.ts"],"subject":42}'],
    ['a non-array file list', '{"files":"src/a.ts","subject":"feat: x"}'],
    ['an empty subject', '{"files":["src/a.ts"],"subject":"   "}'],
  ])('normalizes %s to an empty plan', async (_label, text) => {
    const generateText = vi.fn(async () => text);

    const plan = await runQuickPushCommitPlanner({
      directory: '/repository',
      changedFiles: ['src/a.ts'],
    }, { generateText, readDiffs: vi.fn(async () => []) });

    expect(plan).toEqual(EMPTY_PLAN);
  });

  it('retries without a response schema when structured output is unsupported', async () => {
    const failure = Object.assign(new Error('no JSON'), { code: 'structured-output-unsupported' });
    let calls = 0;
    const generateText = vi.fn(async (request) => {
      calls += 1;
      if (calls === 1) throw failure;
      expect(request.responseSchema).toBeUndefined();
      return '{"files":["src/a.ts"],"subject":"feat: x"}';
    });

    const plan = await runQuickPushCommitPlanner({
      directory: '/repository',
      changedFiles: ['src/a.ts'],
    }, { generateText, readDiffs: vi.fn(async () => []) });

    expect(plan).toEqual({ files: ['src/a.ts'], subject: 'feat: x' });
    expect(generateText).toHaveBeenCalledTimes(2);
  });

  it('fails the round when the small model itself fails', async () => {
    const generateText = vi.fn(async () => {
      throw new Error('model unavailable');
    });

    await expect(runQuickPushCommitPlanner({
      directory: '/repository',
      changedFiles: ['src/a.ts'],
    }, { generateText, readDiffs: vi.fn(async () => []) })).rejects.toMatchObject({
      name: 'QuickPushPlannerError',
      code: 'AI_COMMIT_PLAN_FAILED',
    });
  });

  it('fails the round when diffs cannot be read instead of planning from an empty diff', async () => {
    const readDiffs = vi.fn(async () => {
      throw new Error('diff unavailable');
    });

    await expect(runQuickPushCommitPlanner({
      directory: '/repository',
      changedFiles: ['src/a.ts'],
    }, { generateText: vi.fn(async () => '{}'), readDiffs })).rejects.toMatchObject({
      name: 'QuickPushPlannerError',
      code: 'DIFF_READ_FAILED',
    });
  });

  it('returns an empty plan without calling the model when nothing changed', async () => {
    const generateText = vi.fn(async () => '{"files":["src/a.ts"],"subject":"feat: x"}');
    const readDiffs = vi.fn(async () => []);

    const plan = await runQuickPushCommitPlanner({
      directory: '/repository',
      changedFiles: [],
    }, { generateText, readDiffs });

    expect(plan).toEqual(EMPTY_PLAN);
    expect(generateText).not.toHaveBeenCalled();
    expect(readDiffs).not.toHaveBeenCalled();
  });
});

describe('quick push diff payload', () => {
  it('merges staged and unstaged text and fills unavailable diffs with a placeholder', () => {
    const payload = buildQuickPushDiffPayload(['a.ts', 'b.ts'], [
      { path: 'a.ts', staged: 'staged a', unstaged: 'unstaged a' },
    ]);

    expect(payload).toContain('staged a');
    expect(payload).toContain('unstaged a');
    expect(payload).toContain('--- b.ts (no textual diff available)');
  });

  it('limits the payload to the first 30 files and reports the omitted count', () => {
    const files = Array.from({ length: 35 }, (_value, index) => `file-${index}.ts`);
    const diffTexts = diffTextsFor(files);

    const payload = buildQuickPushDiffPayload(files, diffTexts);

    expect(payload).toContain('diff file-29.ts');
    expect(payload).not.toContain('diff file-30.ts');
    expect(payload).toContain('[5 more selected files omitted]');
  });

  it('marks the payload as truncated when the diff exceeds the character limit', () => {
    const files = ['a.ts', 'b.ts', 'c.ts'];
    const diffTexts = [
      { path: 'a.ts', staged: '', unstaged: `A${'x'.repeat(50_000)}` },
      { path: 'b.ts', staged: '', unstaged: `B${'x'.repeat(50_000)}` },
      { path: 'c.ts', staged: '', unstaged: `C${'x'.repeat(50_000)}` },
    ];

    const payload = buildQuickPushDiffPayload(files, diffTexts);

    expect(payload).toContain('[remaining diffs truncated]');
    expect(payload).not.toContain(`C${'x'.repeat(50_000)}`);
  });
});
