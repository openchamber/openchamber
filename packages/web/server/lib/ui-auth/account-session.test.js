import { describe, expect, it } from 'vitest';

import { checkAccountClaims } from './account-session.js';

const login = (live) => ({ isCurrent: () => true, browserLive: async () => live });

describe('account session claims', () => {
  it('refuses an account session that names no browser device, issued before browser logins proved device keys', async () => {
    expect(await checkAccountClaims({ accountId: 'acc-1', accessEpoch: 1 }, login(true))).toEqual({ valid: false, browserRemoved: false });
  });

  it('accepts a live browser device and ends a removed one', async () => {
    const claims = { accountId: 'acc-1', accessEpoch: 1, browserDeviceId: 'dev-browser' };
    expect((await checkAccountClaims(claims, login(true))).valid).toBe(true);
    expect(await checkAccountClaims(claims, login(false))).toEqual({ valid: false, browserRemoved: true });
  });
});
