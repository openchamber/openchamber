import { afterEach, describe, expect, it, vi } from 'vitest';
import { withStatusTimeout } from './status-timeout.js';

afterEach(() => vi.useRealTimers());

describe('change request status timeout', () => {
  it('returns the provider result and clears the deadline', async () => {
    vi.useFakeTimers();
    const status = { branch: 'feature', changeRequest: null };
    expect(await withStatusTimeout(Promise.resolve(status), 'GitHub change request status')).toBe(status);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('preserves the provider failure and clears the deadline', async () => {
    vi.useFakeTimers();
    const failure = Object.assign(new Error('provider unavailable'), { status: 503 });
    await expect(withStatusTimeout(Promise.reject(failure), 'GitHub change request status')).rejects.toBe(failure);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('rejects an unanswered status read at 12 seconds with the provider label', async () => {
    vi.useFakeTimers();
    const pending = withStatusTimeout(new Promise(() => {}), 'GitLab change request status');
    const rejected = expect(pending).rejects.toMatchObject({
      message: 'GitLab change request status timed out after 12000ms',
      code: 'ETIMEDOUT',
    });
    await vi.advanceTimersByTimeAsync(11_999);
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    await rejected;
    expect(vi.getTimerCount()).toBe(0);
  });
});
