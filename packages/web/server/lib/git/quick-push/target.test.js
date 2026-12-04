import { describe, expect, it, vi } from 'vitest';

import { runQuickPushTargetPlanner, validateQuickPushPushTarget } from './target.js';

const baseInput = {
  directory: '/repository',
  branch: 'feat/example',
  tracking: 'origin/feat/example',
  remotes: ['origin', 'upstream'],
};

const planTarget = (text, input = baseInput, deps = {}) => runQuickPushTargetPlanner(input, {
  generateText: vi.fn(async () => text),
  ...deps,
});

describe('quick push target planner', () => {
  it('accepts a target on a real remote and forwards the preferred model', async () => {
    let capturedRequest;
    const generateText = vi.fn(async (request) => {
      capturedRequest = request;
      return '{"remote":"origin","branch":"feat/example"}';
    });

    const target = await runQuickPushTargetPlanner({
      ...baseInput,
      preferredProviderID: 'provider_one',
      preferredModelID: 'model_one',
    }, { generateText });

    expect(target).toEqual({ remote: 'origin', branch: 'feat/example' });
    expect(capturedRequest.preferredProviderID).toBe('provider_one');
    expect(capturedRequest.preferredModelID).toBe('model_one');
    expect(capturedRequest.responseSchema).toMatchObject({ type: 'object' });
    expect(capturedRequest.prompt).toContain('当前本地分支：feat/example');
    expect(capturedRequest.prompt).toContain('origin, upstream');
  });

  it('allows a trunk branch to publish to its trunk target', async () => {
    const target = await planTarget(
      '{"remote":"origin","branch":"main"}',
      { ...baseInput, branch: 'main', tracking: 'origin/main' },
    );

    expect(target).toEqual({ remote: 'origin', branch: 'main' });
  });

  it('rejects a remote the repository does not have', async () => {
    await expect(planTarget('{"remote":"missing","branch":"feat/example"}')).rejects.toMatchObject({
      name: 'QuickPushPlannerError',
      code: 'UNKNOWN_REMOTE',
    });
  });

  it('rejects publishing a feature branch onto the trunk', async () => {
    await expect(planTarget('{"remote":"origin","branch":"main"}')).rejects.toMatchObject({
      name: 'QuickPushPlannerError',
      code: 'UNSAFE_TRUNK_TARGET',
    });
  });

  it('rejects an empty or malformed target instead of treating it as a no-op', async () => {
    await expect(planTarget('{}')).rejects.toMatchObject({
      name: 'QuickPushPlannerError',
      code: 'INVALID_PUSH_TARGET',
    });
    await expect(planTarget('not json')).rejects.toMatchObject({
      code: 'INVALID_PUSH_TARGET',
    });
    await expect(planTarget('{"remote":"origin"}')).rejects.toMatchObject({
      code: 'INVALID_PUSH_TARGET',
    });
    await expect(planTarget('{"remote":42,"branch":"feat/example"}')).rejects.toMatchObject({
      code: 'INVALID_PUSH_TARGET',
    });
  });

  it('retries without a response schema when structured output is unsupported', async () => {
    const failure = Object.assign(new Error('no JSON'), { code: 'structured-output-unsupported' });
    let calls = 0;
    const generateText = vi.fn(async (request) => {
      calls += 1;
      if (calls === 1) throw failure;
      expect(request.responseSchema).toBeUndefined();
      return '{"remote":"origin","branch":"feat/example"}';
    });

    const target = await runQuickPushTargetPlanner(baseInput, { generateText });

    expect(target).toEqual({ remote: 'origin', branch: 'feat/example' });
    expect(generateText).toHaveBeenCalledTimes(2);
  });

  it('fails the round when the small model itself fails', async () => {
    const generateText = vi.fn(async () => {
      throw new Error('model unavailable');
    });

    await expect(runQuickPushTargetPlanner(baseInput, { generateText })).rejects.toMatchObject({
      name: 'QuickPushPlannerError',
      code: 'AI_PUSH_TARGET_FAILED',
    });
  });

  it('exposes the deterministic target validation for direct use', () => {
    expect(() => validateQuickPushPushTarget(
      { remote: 'origin', branch: 'release' },
      'main',
      ['origin'],
    )).not.toThrow();
    expect(() => validateQuickPushPushTarget(
      { remote: 'origin', branch: 'main' },
      'feat/example',
      ['origin'],
    )).toThrow(/cannot publish/);
    expect(() => validateQuickPushPushTarget(
      { remote: 'upstream', branch: 'feat/example' },
      'feat/example',
      ['origin'],
    )).toThrow(/not a repository remote/);
  });
});
