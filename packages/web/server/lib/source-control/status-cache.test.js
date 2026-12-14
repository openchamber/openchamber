import { describe, expect, it } from 'vitest';
import { createChangeRequestStatusCache } from './status-cache.js';

const context = (overrides = {}) => ({
  instance: 'https://gitlab.example.com', accountId: 'acct', credentialRevision: 1,
  repositoryId: 'repo_one', bindingRevision: 2, directory: '/repo', branch: 'feature', remote: 'origin',
  ...overrides,
});

describe('createChangeRequestStatusCache', () => {
  it('answers a fresh repeat, keeps the last answer past the TTL, and stamps fetchedAt', () => {
    let clock = 1_000;
    const cache = createChangeRequestStatusCache({ ttlMs: 100, now: () => clock });
    cache.store(context(), { branch: 'feature' });
    expect(cache.fresh(context())).toEqual({ branch: 'feature', fetchedAt: 1_000 });
    clock = 1_150;
    expect(cache.fresh(context())).toBeNull();
    expect(cache.last(context())).toEqual({ branch: 'feature', fetchedAt: 1_000 });
  });

  it('expires a pending-checks status after the pending TTL, long before the terminal TTL', () => {
    let clock = 1_000;
    const cache = createChangeRequestStatusCache({
      ttlMs: 100,
      pendingTtlMs: 5,
      isPending: (status) => status.ci?.summary?.state === 'pending',
      now: () => clock,
    });
    cache.store(context(), { ci: { summary: { state: 'pending' } } });
    cache.store(context({ branch: 'done' }), { ci: { summary: { state: 'success' } } });
    clock = 1_003;
    expect(cache.fresh(context())).not.toBeNull();
    clock = 1_006;
    expect(cache.fresh(context())).toBeNull();
    expect(cache.fresh(context({ branch: 'done' }))).not.toBeNull();
    expect(cache.last(context())).not.toBeNull();
  });

  it('never answers a different credential revision or binding revision', () => {
    const cache = createChangeRequestStatusCache({ ttlMs: 100 });
    cache.store(context(), { branch: 'feature' });
    expect(cache.last(context({ credentialRevision: 2 }))).toBeNull();
    expect(cache.last(context({ bindingRevision: 3 }))).toBeNull();
  });

  it('drops a repository after a mutation and an account after invalidation, leaving others', () => {
    const cache = createChangeRequestStatusCache({ ttlMs: 100 });
    cache.store(context(), { branch: 'feature' });
    cache.store(context({ repositoryId: 'repo_two' }), { branch: 'feature' });
    cache.store(context({ accountId: 'other' }), { branch: 'feature' });
    cache.invalidate({ instance: 'https://gitlab.example.com', accountId: 'acct', repositoryId: 'repo_one' });
    expect(cache.last(context())).toBeNull();
    expect(cache.last(context({ repositoryId: 'repo_two' }))).not.toBeNull();
    cache.invalidate({ instance: 'https://gitlab.example.com', accountId: 'acct' });
    expect(cache.last(context({ repositoryId: 'repo_two' }))).toBeNull();
    expect(cache.last(context({ accountId: 'other' }))).not.toBeNull();
  });

  it('answers a read that started before an invalidation but does not store it', () => {
    const cache = createChangeRequestStatusCache({ ttlMs: 100, now: () => 5 });
    const started = cache.begin();
    cache.invalidate({ repositoryId: 'repo_one' });
    expect(cache.store(context(), { branch: 'feature' }, started)).toEqual({ branch: 'feature', fetchedAt: 5 });
    expect(cache.last(context())).toBeNull();
    cache.store(context(), { branch: 'feature' }, cache.begin());
    expect(cache.last(context())).toEqual({ branch: 'feature', fetchedAt: 5 });
  });

  it('keys a status read for a local tip by that tip', () => {
    const cache = createChangeRequestStatusCache({ ttlMs: 100 });
    cache.store(context({ localTip: 'a'.repeat(40) }), { branch: 'feature' });
    expect(cache.last(context({ localTip: 'a'.repeat(40) }))).not.toBeNull();
    expect(cache.last(context({ localTip: 'b'.repeat(40) }))).toBeNull();
    expect(cache.last(context())).toBeNull();
  });

  it('drops one local branch of one directory, leaving other branches and directories', () => {
    const cache = createChangeRequestStatusCache({ ttlMs: 100 });
    cache.store(context({ branch: 'a' }), {});
    cache.store(context({ branch: 'b' }), {});
    cache.store(context({ branch: 'a', directory: '/other' }), {});
    cache.invalidate({ directory: context().directory, branch: 'a' });
    expect(cache.last(context({ branch: 'a' }))).toBeNull();
    expect(cache.last(context({ branch: 'b' }))).not.toBeNull();
    expect(cache.last(context({ branch: 'a', directory: '/other' }))).not.toBeNull();
  });

  it('evicts the oldest entry at capacity', () => {
    const cache = createChangeRequestStatusCache({ ttlMs: 100, maxEntries: 2 });
    cache.store(context({ branch: 'a' }), {});
    cache.store(context({ branch: 'b' }), {});
    cache.store(context({ branch: 'c' }), {});
    expect(cache.last(context({ branch: 'a' }))).toBeNull();
    expect(cache.last(context({ branch: 'c' }))).not.toBeNull();
  });
});
