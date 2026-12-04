import { describe, expect, it, vi } from 'vitest';

import { runQuickPushPublish } from './publish.js';

const EXPECTED_HEAD = 'a'.repeat(40);

const authority = {
  repositoryId: 'repo_one',
  bindingRevision: 3,
  configRevision: 'config_revision_one',
  remote: {
    name: 'origin',
    endpoint: {
      displayUrl: 'https://example.com/owner/repository.git',
      fingerprint: 'endpoint_fingerprint_one',
    },
  },
  transportMode: 'system',
};

const input = {
  directory: '/repository',
  localBranch: 'feat/local',
  target: { remote: 'origin', branch: 'feat/remote' },
  expectedHead: EXPECTED_HEAD,
  authority,
};

const planWith = (overrides = {}) => ({
  operationId: 'git_operation_one',
  internalPlan: {
    sourceSha: EXPECTED_HEAD,
    target: {
      sourceRef: 'refs/heads/feat/local',
      destinationRef: 'refs/heads/feat/remote',
      configureUpstream: true,
    },
    ...overrides,
  },
});

describe('quick push planned publish', () => {
  it('plans a full source ref, a different-name destination and an explicit upstream', async () => {
    let capturedRequest;
    const plan = vi.fn(async (request) => {
      capturedRequest = request;
      return planWith();
    });
    const execute = vi.fn(async () => ({ state: 'succeeded' }));

    const outcome = await runQuickPushPublish(input, { plan, execute });

    expect(capturedRequest).toEqual({
      operation: 'push',
      directory: '/repository',
      repositoryId: 'repo_one',
      bindingRevision: 3,
      configRevision: 'config_revision_one',
      remote: {
        name: 'origin',
        endpoint: {
          displayUrl: 'https://example.com/owner/repository.git',
          fingerprint: 'endpoint_fingerprint_one',
        },
      },
      sourceRef: 'refs/heads/feat/local',
      destinationRef: 'refs/heads/feat/remote',
      transportMode: 'system',
      configureUpstream: true,
    });
    expect(execute).toHaveBeenCalledWith('git_operation_one');
    expect(outcome).toEqual({ state: 'succeeded', operationId: 'git_operation_one' });
  });

  it('refuses to execute when the planned source SHA differs from the expected HEAD', async () => {
    const plan = vi.fn(async () => planWith({ sourceSha: 'b'.repeat(40) }));
    const execute = vi.fn(async () => ({ state: 'succeeded' }));

    await expect(runQuickPushPublish(input, { plan, execute })).rejects.toMatchObject({
      name: 'QuickPushPublishError',
      code: 'STALE_HEAD',
    });
    expect(execute).not.toHaveBeenCalled();
  });

  it('refuses a plan without a locked source SHA', async () => {
    const plan = vi.fn(async () => planWith({ sourceSha: undefined }));
    const execute = vi.fn(async () => ({ state: 'succeeded' }));

    await expect(runQuickPushPublish(input, { plan, execute })).rejects.toMatchObject({
      code: 'STALE_HEAD',
    });
    expect(execute).not.toHaveBeenCalled();
  });

  it('refuses a plan that dropped the requested refs or the upstream configuration', async () => {
    const plan = vi.fn(async () => planWith({
      target: {
        sourceRef: 'refs/heads/other',
        destinationRef: 'refs/heads/feat/remote',
        configureUpstream: false,
      },
    }));
    const execute = vi.fn(async () => ({ state: 'succeeded' }));

    await expect(runQuickPushPublish(input, { plan, execute })).rejects.toMatchObject({
      name: 'QuickPushPublishError',
      code: 'INVALID_PLAN',
    });
    expect(execute).not.toHaveBeenCalled();
  });

  it('maps planning and execution failures separately', async () => {
    const plan = vi.fn(async () => {
      throw new Error('planning unavailable');
    });
    const execute = vi.fn(async () => ({ state: 'succeeded' }));

    await expect(runQuickPushPublish(input, { plan, execute })).rejects.toMatchObject({
      code: 'PLAN_FAILED',
    });

    await expect(runQuickPushPublish(input, {
      plan: vi.fn(async () => planWith()),
      execute: vi.fn(async () => {
        throw new Error('executor unavailable');
      }),
    })).rejects.toMatchObject({
      code: 'EXECUTE_FAILED',
    });
  });

  it('passes partial and unknown outcomes through for the reconciling stage', async () => {
    const partial = await runQuickPushPublish(input, {
      plan: vi.fn(async () => planWith()),
      execute: vi.fn(async () => ({
        state: 'partial',
        error: { code: 'UPSTREAM_FAILED', message: 'pushed but upstream was not configured' },
      })),
    });
    expect(partial).toEqual({
      state: 'partial',
      operationId: 'git_operation_one',
      error: { code: 'UPSTREAM_FAILED', message: 'pushed but upstream was not configured' },
    });

    const unknown = await runQuickPushPublish(input, {
      plan: vi.fn(async () => planWith()),
      execute: vi.fn(async () => ({ state: 'outcome-unknown' })),
    });
    expect(unknown).toEqual({ state: 'outcome-unknown', operationId: 'git_operation_one' });
  });

  it('normalizes an unrecognized terminal state to failed', async () => {
    const outcome = await runQuickPushPublish(input, {
      plan: vi.fn(async () => planWith()),
      execute: vi.fn(async () => ({ state: 'unexpected' })),
    });

    expect(outcome.state).toBe('failed');
  });

  it('rejects an invalid request before planning', async () => {
    const plan = vi.fn(async () => planWith());
    const execute = vi.fn(async () => ({ state: 'succeeded' }));

    await expect(runQuickPushPublish({
      ...input,
      localBranch: 'HEAD',
    }, { plan, execute })).rejects.toMatchObject({
      code: 'INVALID_REQUEST',
    });
    await expect(runQuickPushPublish({
      ...input,
      expectedHead: '   ',
    }, { plan, execute })).rejects.toMatchObject({
      code: 'INVALID_REQUEST',
    });
    expect(plan).not.toHaveBeenCalled();
  });
});
