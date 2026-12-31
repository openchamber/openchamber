import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/share-pages', `${name}.js`))
  : `@openchamber/web/server/lib/share-pages/${name}.js`);
const sent = await load('sent-view');
const tool = await load('tool-result');
const answer = await load('answer-message');
const row = { recipientId: 'p', label: 'A & "B"', status: 'answered', url: 'https://example.test', shareId: 'one',
  opens: [1, 2], pin: '123456', linkKey: 'not-in-snapshot', answeredAt: 3, delivery: { delivered: false },
  answer: { summary: '<ok>', data: { comments: [{ stepId: 'a', text: ' first ' }, { stepId: 'x', text: '<second>' }] }, submittedAt: 3 } };
const account = { ...row, via: 'account', email: 'user@example.test', account: { posted: true } };
const group = { title: '<title>', kind: 'plan', createdAt: 0, expiresAt: 100, documentState: 'ready',
  recipients: [row, account, { ...account, status: 'no-account' }], plan: [{ id: 'a', title: 'step A' }] };
const summary = sent.sentPageSummary(group);
const view = sent.viewOf(group);
assert.equal(summary.recipients[0].openedAt, 2);
assert.equal(summary.recipients[0].sentAt, 0);
assert.equal(view.recipients[0].opens, row.opens);
assert.equal(view.recipients[0].answer.data, row.answer.data);
assert.equal(view.recipients[0].pin, row.pin);
const snapshot = tool.shareToolSnapshot(group);
assert.deepEqual(snapshot.recipients.map(entry => entry.status), ['link-ready', 'sent', 'no-account']);
const rendered = tool.renderShareResult(group.title, snapshot);
assert.equal(rendered.shared.recipients, snapshot.recipients);
assert.doesNotMatch(JSON.stringify({ summary, rendered }), /123456|not-in-snapshot/);
const messages = group.recipients.map(entry => answer.buildShareAnswerMessage(group, entry, 'test'));
assert.match(messages[0].text, /not a step of the plan/);
assert.doesNotMatch(messages[0].text, /<second>/);
assert.match(messages[1].text, /verified="true"/);
const approval = answer.buildShareAnswerText(group, { ...row, answer: { data: { comments: [] } } });
assert.match(approval, /approved the plan/);
const message = answer.buildShareAnswerText({ ...group, kind: 'message' }, { ...row, answer: { data: { reply: 'x'.repeat(16000) } } });
assert.match(message, /cut at 16000 characters/);
console.log(JSON.stringify({ summary, rendered, messages, approval, length: message.length }));
