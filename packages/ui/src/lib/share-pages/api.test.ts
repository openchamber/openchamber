import { afterAll, beforeEach, describe, expect, test } from 'bun:test';

import { chooseSharePageContact, fetchSharePageGroup, isSafetyCodeChanged, sendSharePageMessage } from './api';

type Reply = { status: number; body: object };

const requests: Array<{ path: string; body: unknown }> = [];
let reply: Reply = { status: 200, body: {} };

const realFetch = globalThis.fetch;
globalThis.fetch = Object.assign(async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost');
  requests.push({ path: url.pathname, body: init?.body ? JSON.parse(String(init.body)) : null });
  return new Response(JSON.stringify(reply.body), { status: reply.status, headers: { 'content-type': 'application/json' } });
}, realFetch);
afterAll(() => { globalThis.fetch = realFetch; });

const recipient = {
  recipientId: 'r1', label: 'Yulia', delivery: 'account', email: 'yulia@example.com', contact: null, status: 'confirm',
  confirm: { reason: 'first-contact', safetyCode: 'ABCD EFGH', previousSafetyCode: null, accountId: 'acc_y', root: 'root_1' },
  link: null, pin: null, expiresAt: 1, opens: [], answeredAt: null, answerSummary: null, error: null,
};
const group = { title: 'Lunch', kind: 'message', expectAnswer: true, summary: null, expiresAt: 1, documentState: 'preparing', message: 'Pizza?', plan: null, recipients: [recipient] };

beforeEach(() => {
  requests.length = 0;
  reply = { status: 200, body: group };
});

describe('the card reads an account recipient', () => {
  test('keeps the waiting status, the safety code and what it was shown for', async () => {
    const read = await fetchSharePageGroup('ses_1', 'call_1');
    expect(read.recipients[0]).toMatchObject({ delivery: 'account', status: 'confirm', confirm: { safetyCode: 'ABCD EFGH', accountId: 'acc_y', root: 'root_1' } });
    reply = { status: 200, body: { ...group, recipients: [{ ...recipient, status: 'open', confirm: null, contactCode: { accountId: 'acc_y', root: 'root_1', safetyCode: 'ABCD', status: 'superseded' } }] } };
    expect((await fetchSharePageGroup('ses_1', 'call_1')).recipients[0]?.contactCode).toEqual({ accountId: 'acc_y', root: 'root_1', safetyCode: 'ABCD', status: 'superseded' });
    reply = { status: 200, body: { ...group, recipients: [{ ...recipient, status: 'no-account', confirm: null }] } };
    expect((await fetchSharePageGroup('ses_1', 'call_1')).recipients[0]?.status).toBe('no-account');
  });
});

describe('a contact choice', () => {
  test('names the account and root the code was shown for', async () => {
    await chooseSharePageContact('ses_1', 'call_1', 'r1', 'compared', recipient.confirm);
    await chooseSharePageContact('ses_1', 'call_1', 'r1', 'send-anyway', recipient.confirm);
    await chooseSharePageContact('ses_1', 'call_1', 'r1', 'use-link', recipient.confirm);
    expect(requests).toEqual([
      { path: '/api/openchamber/sessions/ses_1/share-pages/call_1/recipients/r1/contact', body: { action: 'compared', accountId: 'acc_y', root: 'root_1' } },
      { path: '/api/openchamber/sessions/ses_1/share-pages/call_1/recipients/r1/contact', body: { action: 'send-anyway', accountId: 'acc_y', root: 'root_1' } },
      { path: '/api/openchamber/sessions/ses_1/share-pages/call_1/recipients/r1/contact', body: { action: 'use-link' } },
    ]);
  });

  test('tells a code that changed meanwhile from other refusals', async () => {
    reply = { status: 409, body: { error: 'changed', code: 'safety_code_changed' } };
    const changed = await chooseSharePageContact('ses_1', 'call_1', 'r1', 'compared', recipient.confirm).catch((error: Error) => error);
    reply = { status: 409, body: { error: 'compare first', code: 'compare_required' } };
    const other = await chooseSharePageContact('ses_1', 'call_1', 'r1', 'send-anyway', recipient.confirm).catch((error: Error) => error);
    expect(changed instanceof Error && isSafetyCodeChanged(changed)).toBe(true);
    expect(other instanceof Error && isSafetyCodeChanged(other)).toBe(false);
  });
});

test('a message draft goes out with the edited text', async () => {
  await sendSharePageMessage('ses_1', 'call_1', 'Sushi instead?');
  expect(requests).toEqual([{ path: '/api/openchamber/sessions/ses_1/share-pages/call_1/send', body: { message: 'Sushi instead?' } }]);
});
