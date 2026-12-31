import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(resolve(process.argv[2], `build/server/lib/${name}.js`)));
const { createUsageReadAction } = await load('openchamber-control/usage-read');
const api = await load('session-lead/publish-reminder');
const settings = { agentUsageToolEnabled: false };
const provided = { providerId: 'one', ok: true, accountLabel: 'private' };
const quota = {
  listUsagePageProviders: () => ['one', 'two', 'three'].map(providerId => ({ providerId, providerName: providerId })),
  listConfiguredQuotaProviders: async () => ['one', 'two'],
  async fetchQuotaForProvider(id) {
    if (id === 'two') throw new Error('unavailable');
    if (id === 'three') return new Promise(() => {});
    return provided;
  },
};
const read = createUsageReadAction({ readSettings: async () => settings, loadQuota: async () => quota, providerTimeoutMs: 5 });
await assert.rejects(read(), { statusCode: 403 });
settings.agentUsageToolEnabled = true;
const page = await read();
assert.deepEqual(page.notConfigured, ['three']);
assert.deepEqual(page.providers[0], { providerId: 'one', ok: true });
assert.equal(provided.accountLabel, 'private');
assert.equal(page.providers[1].error, 'unavailable');
await assert.rejects(read({ providerId: 'missing' }), { statusCode: 400 });
await assert.rejects(read({}, { signal: AbortSignal.abort() }), { statusCode: 499 });
quota.listConfiguredQuotaProviders = async () => { throw new Error('offline'); };
const fallback = await read();
assert.match(fallback.listError, /offline/);
assert.match(fallback.providers[2].error, /No answer/);
assert.equal(api.isFromUser({ type: 'user', metadata: { schedule: { id: 's' } } }), false);
assert.equal(api.isFromUser({ type: 'synthetic', metadata: { source: 'openchamber-page-answer', outcome: 'declined' } }), true);
const sent = [];
let archived = false;
let parentID;
const notify = api.createPublishReminder({
  client: () => ({ session: {
    get: async () => ({ time: {}, parentID }),
    async synthetic(row, { signal }) {
      signal.throwIfAborted();
      sent.push(row);
      throw Object.assign(new Error('duplicate'), { statusCode: 409 });
    },
  } }),
  readSessionMetadata: async () => ({ openchamber: { lead: { at: 5 } } }),
  readArchiveOverlay: async () => archived ? { s: 7 } : null,
});
const send = mark => notify('s', '/test', { id: 'end', time: { created: 33 } },
  [{ mark, cards: [], publishes: ['cancelled'] }], new AbortController().signal);
await send(3);
parentID = 'parent';
await send(5);
assert.equal(sent.length, 0);
parentID = undefined;
await send(5);
archived = true;
await send(5);
assert.equal(sent.length, 1);
assert.equal(api.isPublishReminder(sent[0]), true);
assert.equal(sent[0].text, api.publishReminderText([], true));
console.log(createHash('sha256').update(JSON.stringify([sent, api.publishReminderText(['A', 'B'], false)])).digest('hex'));
