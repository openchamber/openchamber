import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(resolve(process.argv[2], `lib/watch/${name}.js`)));
const { continuation, excerpt } = await load('continuation');
const { unanswered, providerFailure, PROVIDER_TIMEOUT } = await load('provider');
assert.equal(excerpt('Bearer abc\npassword=xyz', 100), 'Bearer [redacted] password=[redacted]');
const tool = (name, input) => ({ type: 'tool', name, state: {
  status: 'completed', input, content: [{ type: 'text', text: 'token=private' }],
} });
const step = { type: 'assistant', time: { created: 1 }, content: [
  tool('patch', { patchText: '*** Update File: a\n+private' }), tool('read', { path: 'file', body: 'private' }),
  { type: 'text', text: 'progress' },
] };
const text = continuation('sess', [step]);
assert.doesNotMatch(text, /private/);
assert.ok(text.indexOf('patch (completed)') < text.indexOf('read (completed)'));
assert.match(text, /Last text: progress/);
let calls = 0;
const page = { data: [step] };
const retry = { type: 'assistant', content: [], time: { created: 5, completed: 10 },
  retry: { attempt: 2, at: 1000000, error: { message: 'Bearer sensitive' } } };
const shells = [];
const jobs = [];
const client = {
  session: { active: async () => ({ sess: true }), get: async () => ({ location: { directory: '/work' } }) },
  message: { list: async ({ cursor }, { signal }) => {
    assert.ok(signal instanceof AbortSignal);
    calls++;
    return cursor ? { data: [{ ...retry, time: { created: 1, completed: 2 }, retry: { ...retry.retry, attempt: 1 } }] } : page;
  } },
  shell: { list: async () => ({ data: shells }) }, experimental: { job: { list: async () => jobs } },
};
assert.equal(await unanswered(client, 'sess', PROVIDER_TIMEOUT), false);
assert.equal((await unanswered(client, 'sess', PROVIDER_TIMEOUT + 1)).continuation, text);
jobs.push({});
assert.equal(await unanswered(client, 'sess', 900000), 'busy');
jobs.pop();
shells.push({ status: 'running', metadata: { sessionID: 'sess' } });
assert.equal(await unanswered(client, 'sess', 900000), 'busy');
shells.length = 0;
page.data = [retry];
page.cursor = { next: 'older' };
calls = 0;
assert.equal(await unanswered(client, 'sess', 1100000), 'retry');
assert.equal(calls, 2);
const failure = await unanswered(client, 'sess', 1700000);
assert.equal(failure.since, 2);
assert.equal(failure.error, 'Bearer [redacted]');
assert.match(providerFailure(failure), /1970-01-01T00:00:00.002Z/);
console.log('Provider retries, older cursors, active jobs, shell ownership, timeout boundaries and redaction match');
