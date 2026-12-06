import { describe, expect, test } from 'bun:test';

import type { ReceivedPageItem } from '@/lib/received-pages/api';

import { newAccountPages } from './useAccountPageNotices';

const item = (receivedId: string, via: 'link' | 'account'): ReceivedPageItem => ({
  receivedId, shareId: null, host: 'relay', status: 'open', kind: 'page', wantsAnswer: true, expiresAt: null, attemptsLeft: null, opened: true,
  title: 'Plan', via, sender: via === 'account' ? { label: 'Yulia', contact: 'unconfirmed', safetyCode: 'ABCD', previousSafetyCode: null, accountId: null, root: null } : null,
  createdAt: 1, answer: null,
});

describe('a new page in the account', () => {
  test('is noticed once it arrives after the list was read, never for pages already there or links', () => {
    const first = [item('rp_a', 'account')];
    expect(newAccountPages(null, first)).toEqual([]);
    const next = [item('rp_b', 'account'), item('rp_c', 'link'), ...first];
    expect(newAccountPages(first, next).map((page) => page.receivedId)).toEqual(['rp_b']);
    expect(newAccountPages(next, null)).toEqual([]);
  });
});
