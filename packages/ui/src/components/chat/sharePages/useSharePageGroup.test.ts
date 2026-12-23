import { describe, expect, test } from 'bun:test';

import { isSharingTurnedOff, SharePageRequestError, type SharePageGroup } from '@/lib/share-pages/api';
import { failedReadState, type SharePageGroupState } from './useSharePageGroup';

const group: SharePageGroup = {
  sessionId: 's', callId: 'c', createdAt: 1, archivedAt: null,
  title: 'Pick', kind: 'questionnaire', expectAnswer: true, summary: null, expiresAt: 1, documentState: 'ready', message: null, plan: null, recipients: [],
};
const shown: SharePageGroupState = { group, error: null, missing: false, turnedOff: false, sentBeforeTurnedOff: false };

describe('a failed read of a shared page', () => {
  test('turns sharing off only on the policy refusal, dropping links and PINs', () => {
    const refusal = new SharePageRequestError('Sharing pages is not available in enterprise mode', 403, 'enterprise_mode');
    expect(isSharingTurnedOff(refusal)).toBe(true);
    expect(failedReadState(shown, refusal)).toEqual({ group: null, error: null, missing: false, turnedOff: true, sentBeforeTurnedOff: false });
    // Another 403 is an ordinary failure.
    expect(isSharingTurnedOff(new SharePageRequestError('Forbidden', 403, null))).toBe(false);
  });

  test('keeps the group shown on any other failure, and never reads as an empty group', () => {
    const down = new Error('Failed to fetch');
    expect(failedReadState(shown, down)).toEqual({ group, error: 'Failed to fetch', missing: false, turnedOff: false, sentBeforeTurnedOff: false });
    const gone = new SharePageRequestError('No shared page for this call', 404, null);
    expect(failedReadState(shown, gone)).toEqual({ group: null, error: 'No shared page for this call', missing: true, turnedOff: false, sentBeforeTurnedOff: false });
  });

  test('a page that went out before the policy turned sharing off is told apart from one that never did', () => {
    const sentRefusal = new SharePageRequestError('off', 403, 'enterprise_mode', true);
    expect(failedReadState({ ...shown, group: null }, sentRefusal).sentBeforeTurnedOff).toBe(true);
    const neverSent = new SharePageRequestError('off', 403, 'enterprise_mode', false);
    expect(failedReadState({ ...shown, group: null }, neverSent).sentBeforeTurnedOff).toBe(false);
    const expired = { recipientId: 'r1', label: 'Yulia', delivery: 'link' as const, email: null, status: 'expired' as const, link: null, pin: null, expiresAt: 1, opens: [], sentAt: null, openedAt: null, answeredAt: null, answer: null, delivered: null, answerSummary: null, error: null };
    expect(failedReadState({ ...shown, group: { ...group, recipients: [expired] } }, neverSent).sentBeforeTurnedOff).toBe(false);
    expect(failedReadState(failedReadState(shown, sentRefusal), neverSent).sentBeforeTurnedOff).toBe(true);
  });
});

