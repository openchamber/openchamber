import { afterAll, beforeEach, describe, expect, test } from 'bun:test';

import { convertSharePageRecipientToLink, fetchSharePageGroup, sendSharePageMessage } from './api';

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
  recipientId: 'r1', label: 'Yulia', delivery: 'account', email: 'yulia@example.com', status: 'no-account',
  link: null, pin: null, expiresAt: 1, opens: [], answeredAt: null, answerSummary: null, error: null,
};
const group = { title: 'Lunch', kind: 'message', expectAnswer: true, summary: null, expiresAt: 1, documentState: 'preparing', message: 'Pizza?', plan: null, recipients: [recipient] };

beforeEach(() => {
  requests.length = 0;
  reply = { status: 200, body: group };
});

describe('a refused account recipient', () => {
  test('keeps the refusal visible and switches to a link only when asked', async () => {
    const read = await fetchSharePageGroup('ses_1', 'call_1');
    expect(read.recipients[0]).toMatchObject({ delivery: 'account', status: 'no-account' });
    reply = { status: 200, body: { ...group, recipients: [{ ...recipient, delivery: 'link', status: 'open', pin: '123456' }] } };
    const linked = await convertSharePageRecipientToLink('ses_1', 'call_1', 'r1');
    expect(linked.recipients[0]).toMatchObject({ delivery: 'link', status: 'open', pin: '123456' });
    expect(requests[1]).toEqual({ path: '/api/openchamber/sessions/ses_1/share-pages/call_1/recipients/r1/contact', body: { action: 'use-link' } });
  });
});

test('a message draft goes out with the edited text', async () => {
  await sendSharePageMessage('ses_1', 'call_1', 'Sushi instead?');
  expect(requests).toEqual([{ path: '/api/openchamber/sessions/ses_1/share-pages/call_1/send', body: { message: 'Sushi instead?' } }]);
});
