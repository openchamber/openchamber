import { describe, expect, test } from 'bun:test';

import { canShowQuickPush, resolveQuickPushSessionKey, startQuickPushFromDraft } from './entry';

const selection = { providerID: 'provider_one', modelID: 'model_one' };

describe('quick push entry', () => {
  test('uses the real session id, or the draft key only while a draft is open', () => {
    expect(resolveQuickPushSessionKey('s1', true)).toBe('s1');
    expect(resolveQuickPushSessionKey(null, true)).toBe('draft');
    expect(resolveQuickPushSessionKey(null, false)).toBeNull();
  });

  test('shows the entry only for a resolved directory inside a Git repository', () => {
    expect(canShowQuickPush('s1', '/repo', true)).toBe(true);
    expect(canShowQuickPush('s1', '/repo', false)).toBe(false);
    expect(canShowQuickPush('s1', null, true)).toBe(false);
    expect(canShowQuickPush(null, '/repo', true)).toBe(false);
  });

  test('materializes the draft first and runs the push on the created session', async () => {
    const runCalls: [string, string][] = [];
    const result = await startQuickPushFromDraft({
      directory: '/draft-dir',
      selection,
      materialize: async () => ({ sessionId: 'created', directory: '/created-dir' }),
      run: async (directory, sessionId) => {
        runCalls.push([directory, sessionId]);
      },
    });

    expect(result).toEqual({ status: 'started', sessionId: 'created' });
    expect(runCalls).toEqual([['/created-dir', 'created']]);
  });

  test('does not run Git when the draft cannot be materialized', async () => {
    const runCalls: [string, string][] = [];
    const result = await startQuickPushFromDraft({
      directory: '/draft-dir',
      selection,
      materialize: async () => null,
      run: async (directory, sessionId) => {
        runCalls.push([directory, sessionId]);
      },
    });

    expect(result.status).toBe('failed');
    expect(runCalls).toEqual([]);
  });

  test('does not run Git when materialization throws', async () => {
    const runCalls: [string, string][] = [];
    const result = await startQuickPushFromDraft({
      directory: '/draft-dir',
      selection,
      materialize: async () => {
        throw new Error('create failed');
      },
      run: async (directory, sessionId) => {
        runCalls.push([directory, sessionId]);
      },
    });

    expect(result).toEqual({ status: 'failed', error: new Error('create failed') });
    expect(runCalls).toEqual([]);
  });
});
