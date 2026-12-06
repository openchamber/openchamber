import { describe, expect, test } from 'bun:test';

import type { WaitingPage, WaitingRecipient } from '@/lib/share-pages/api';

import { contactBundleRole } from './contactBundleRole';

const confirm = (accountId: string, root: string, reason: 'first-contact' | 'keys-changed' = 'first-contact') => ({ reason, safetyCode: 'CODE', previousSafetyCode: null, accountId, root });

const waiting = (callId: string, sentAt: number, recipient: Partial<WaitingRecipient> = {}, sessionId = 'ses_1'): WaitingPage => ({
  sessionId,
  callId,
  title: `Page ${callId}`,
  documentReady: true,
  recipients: [{
    recipientId: 'r1', label: 'Bee', delivery: 'account', email: 'bee@example.com', contact: null, contactCode: null,
    confirm: confirm('acc_bee', 'root_bee'), status: 'confirm', link: null, pin: null, sentAt, expiresAt: null, opens: [], error: null,
    ...recipient,
  }],
});

const shown = (callId: string, root = 'root_bee') => ({ callId, recipientId: 'r1', status: 'confirm', confirm: confirm('acc_bee', root) });

describe('one safety-code check for several pages to the same first-time recipient', () => {
  const pages = [waiting('c3', 30), waiting('c1', 10), waiting('c2', 20)];

  test('the oldest card asks once for all of them, the others point at it', () => {
    expect(contactBundleRole(pages, 'ses_1', shown('c1'))).toEqual({
      role: 'leader',
      pages: [
        { callId: 'c1', recipientId: 'r1', title: 'Page c1' },
        { callId: 'c2', recipientId: 'r1', title: 'Page c2' },
        { callId: 'c3', recipientId: 'r1', title: 'Page c3' },
      ],
    });
    expect(contactBundleRole(pages, 'ses_1', shown('c3'))).toEqual({ role: 'follower', leader: { callId: 'c1', recipientId: 'r1', title: 'Page c1' } });
  });

  test('never merges another recipient, changed keys, another session, or a card alone', () => {
    expect(contactBundleRole([waiting('c1', 10), waiting('c2', 20, { confirm: confirm('acc_yulia', 'root_y') })], 'ses_1', shown('c1'))).toBeNull();
    expect(contactBundleRole([waiting('c1', 10), waiting('c2', 20, { confirm: confirm('acc_bee', 'root_bee', 'keys-changed') })], 'ses_1', shown('c1'))).toBeNull();
    expect(contactBundleRole([waiting('c1', 10), waiting('c2', 20, {}, 'ses_2')], 'ses_1', shown('c1'))).toBeNull();
    expect(contactBundleRole(pages, 'ses_1', shown('c1', 'root_new'))).toBeNull();
    expect(contactBundleRole(pages, 'ses_1', shown('c9'))).toBeNull();
  });
});
