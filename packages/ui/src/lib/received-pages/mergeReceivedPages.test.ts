import { describe, expect, test } from 'bun:test';

import { mergeReceivedPages, type ReceivedPageItem } from './api';

const item = (receivedId: string, shareId: string | null, createdAt: number): ReceivedPageItem => ({
  receivedId, shareId, host: 'relay', status: 'open', kind: 'page', wantsAnswer: true, expiresAt: null, attemptsLeft: null, opened: true,
  title: receivedId, via: 'account', sender: null, createdAt, answer: null,
});

describe('the pages tab on the phone', () => {
  test('shows a page both the phone and the server received once, as the phone\'s', () => {
    const phone = [item('phone.acc.s1', 's1', 2)];
    const server = [item('rp_1', 's1', 3), item('rp_2', 's2', 1), item('rp_3', null, 4)];
    expect(mergeReceivedPages({ status: 'fulfilled', value: server }, phone).map((page) => page.receivedId)).toEqual(['rp_3', 'phone.acc.s1', 'rp_2']);
  });

  test('keeps the phone\'s pages when the server cannot be read, and reports the failure when there are none', () => {
    const failure = new Error('offline');
    const phone = [item('phone.acc.s1', 's1', 2)];
    expect(mergeReceivedPages({ status: 'rejected', reason: failure }, phone)).toEqual(phone);
    expect(() => mergeReceivedPages({ status: 'rejected', reason: failure }, [])).toThrow('offline');
  });
});
