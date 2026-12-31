import assert from 'node:assert/strict';
import { get, createServer } from 'node:http';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { once } from 'node:events';

const load = name => import(pathToFileURL(resolve(process.argv[2], `lib/spaces/${name}.js`)));
const api = await load('space-opencode');
const { createLoginKeeper } = await load('login-keeper');
const { SpaceError } = await load('errors');
const id = '123456789abc';
const grants = ['model', 'login', 'custom', 'model'].map((kind, index) => {
  const provider = ['known', 'openai', 'custom', 'catalog'][index];
  return { kind, id: provider, provider, method: 'chatgpt-browser', upstream: 'https://models.example/' };
});
const models = { example: {} };
const custom = new Map([['custom', { models, name: 'Local', package: 'local' }]]);
const catalog = new Map([['catalog', { baseURL: 'https://models.example/', models: [{ id: 'm', baseURL: 'https://models.example/m' }] }]]);
const config = api.buildProviderConfig(grants, custom, catalog);
assert.equal(config.providers.custom.models, models);
assert.equal(api.isStartConfig(api.buildStartConfig(['custom'])), true);
assert.equal(api.buildStartConfig([]), null);
console.log(JSON.stringify(config));
const login = { methodID: 'chatgpt-browser', expires: 10, access: 'synthetic', metadata: { scopes: ['test'], ignored: true } };
const row = api.buildLoginRow('openai', login);
assert.equal(row.value.access, api.WINDOW_PLACEHOLDER_KEY);
assert.equal(row.value.metadata.scopes, login.metadata.scopes);
assert.equal(api.loginEnded('openai', login, 10), true);
const next = { ...login, expires: 800000 };
let renewals = 0;
let announcements = 0;
const keeper = createLoginKeeper({
  now: () => 1, readLogin: async () => login, renewLogin: async () => { renewals++; return next; },
  holders: async () => [{ spaceId: id, grant: grants[1] }],
  say: async (spaceId, grant, current) => {
    assert.equal(current, next);
    assert.equal(grant, grants[1]);
    announcements++;
    return true;
  },
});
await Promise.all([keeper.fresh('openai'), keeper.fresh('openai')]);
assert.equal(renewals, 1);
await keeper.tick();
await keeper.tick();
assert.equal(announcements, 1);
const info = { id: 'ses_test', projectID: 'local', time: { created: 1, updated: 2, idle: 0 }, parentID: 'ses_parent',
  cost: 0, tokens: { input: 1, output: 1, reasoning: 0, cache: { read: 0, write: 0 } } };
const body = JSON.stringify({ data: { info, messages: [{ id: 'msg_1', type: 'text', text: 'тест' }] } });
const server = createServer((req, res) => {
  res.write(body.slice(0, 10));
  setImmediate(() => res.end(body.slice(10)));
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
try {
  const requestInside = (_, request) => new Promise((accept, reject) => {
    get({ ...request, host: '127.0.0.1', port: server.address().port }, accept).on('error', reject);
  });
  const client = api.createSpaceOpenCode({ requestInside });
  const data = await client.exportChat(id, info.id);
  const record = api.archivedChatOf(data, { directory: '/test', archivedAt: 3, keepParent: false });
  assert.equal(record.messages, data.messages);
  assert.equal(record.info.tokens, data.info.tokens);
  assert(Object.isFrozen(record.info.permissions[0]));
  assert.equal(record.info.parentID, undefined);
  console.log(JSON.stringify(record));
  await assert.rejects(client.exportChat(id, 'ses_other'), e => e instanceof SpaceError && e.code === 'chat_export_failed');
  const limited = api.createSpaceOpenCode({ requestInside, chatMaxBytes: 5 });
  await assert.rejects(limited.exportChat(id, info.id), e => e instanceof SpaceError && e.code === 'chat_too_large');
} finally {
  server.close();
}
