import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const root = path.resolve(process.argv[2]);
const installed = fs.existsSync(path.join(root, 'build/server/lib/linear'));
const consumer = createRequire(path.join(installed ? path.resolve(root, '../../..') : root, 'consumer.cjs'));
const profile = fs.mkdtempSync(path.join(tmpdir(), 'linear-proof-'));
const original = globalThis.fetch;
const local = 'https://linear-broker.invalid';
for (const key of Object.keys(process.env)) if (key.startsWith('OPENCHAMBER_LINEAR_')) delete process.env[key];
Object.assign(process.env, { OPENCHAMBER_DATA_DIR: profile, OPENCHAMBER_LINEAR_CLIENT_ID: 'fixture',
  OPENCHAMBER_LINEAR_BROKER_URL: local, OPENCHAMBER_LINEAR_REDIRECT_URI: `${local}/callback` });
const load = name => import(pathToFileURL(installed ? consumer.resolve(`@openchamber/web/server/lib/${name}.js`) : path.join(root, `lib/${name}.js`)));
const modules = {};
const requests = [];
let respond;
globalThis.fetch = async (url, init) => {
  assert.equal(init.method, 'POST');
  const form = init.headers['Content-Type'] === 'application/x-www-form-urlencoded';
  const body = form ? Object.fromEntries(new URLSearchParams(init.body)) : JSON.parse(init.body);
  requests.push({ url, body });
  return respond(url, body, init.headers);
};
const json = (body, status = 200) => Response.json(body, { status });
try {
  const inventory = fs.readFileSync(new URL('./exports-cc3aa12a9.jsonl', import.meta.url), 'utf8').trim().split('\n');
  for (const line of inventory) {
    const [file, names] = JSON.parse(line);
    if (!/^lib\/linear\/.*\.js$/.test(file)) continue;
    const name = path.basename(file, '.js');
    if (!installed && name === 'issue-contracts') continue;
    const api = await load(`linear/${name}`);
    assert.deepEqual(Object.keys(api).sort(), [...names].sort(), file);
    modules[name] = api;
  }
  const { index: { linearLibraries: api }, client, issues, oauth, tracker, mapping, status, auth, routes } = modules;
  assert(Object.isFrozen(api));
  for (const [key, fn] of Object.entries(api)) assert(Object.values(modules).some(m => m[key] === fn), key);
  const origin = await load('trackers/session-origin');
  assert.equal(status.buildLinearSessionOpenUrl, origin.buildSessionOpenUrl);
  assert.equal(status.readSessionOrigin, origin.readSessionOrigin);
  assert.equal(tracker.linearTracker.descriptor, tracker.LINEAR_TRACKER_DESCRIPTOR);
  assert(Object.isFrozen(tracker.LINEAR_TRACKER_DESCRIPTOR.capabilities.filters));
  const adapter = await tracker.linearTracker.load();
  const injected = tracker.createLinearTracker({ ...api,
    createLinearSessionStatusRuntime: () => sentinelRuntime,
    HOST_LINEAR_API_ORIGIN: 'https://fixture.invalid',
    listLinearIssues: async function (input) {
      assert.equal(this, undefined);
      assert.equal(input.status, 'completed');
      throw injectedError;
    },
  });
  const sentinelRuntime = modules['status-runtime'].createLinearSessionStatusRuntime();
  const injectedError = new Error('injected list failure');
  assert.equal(injected.sessionStatus.createRuntime(), sentinelRuntime);
  await assert.rejects(injected.list({ state: 'done' }), error => error === injectedError);
  assert.deepEqual(await adapter.list(), { connected: false });
  assert.equal(requests.length, 0);
  await assert.rejects(adapter.list({ state: 'bad' }), { code: 'INVALID', userError: true });
  assert.equal(tracker.matchLinearUrl('https://www.linear.app/space/issue/ab-1/a'), 'AB-1');
  assert.equal(tracker.matchLinearUrl('https://notlinear.app/space/issue/ab-1'), null);
  assert.equal(tracker.linearStateCategory('duplicate'), 'canceled');
  assert.equal(tracker.linearPriority(2.5), null);
  assert.equal(tracker.linearStatusOfStateFilter('done'), 'completed');
  assert.deepEqual(issues.parseLinearIssueRef('ab-2'), { kind: 'identifier', value: 'AB-2' });
  assert.equal(issues.parseLinearIssueRef('abc-'), null);
  const user = { id: 'one', name: 'Owner' };
  const organization = { id: 'work', name: 'Workspace' };
  let claim;
  let challenge;
  respond = (url, body) => {
    if (url === `${local}/start`) { claim = body; return json({ redirectUri: `${local}/callback` }); }
    if (url === `${local}/poll`) { assert.deepEqual(body, claim); return json({ status: 'complete', code: 'fixture-code' }); }
    if (url === `${local}/complete`) { assert.deepEqual(body, claim); return json({}); }
    if (url === 'https://api.linear.app/oauth/token') {
      assert.equal(body.code, 'fixture-code');
      assert.equal(createHash('sha256').update(body.code_verifier).digest('base64url'), challenge);
      return json({ access_token: 'fixture-access', refresh_token: 'fixture-refresh', scope: ['read', 'write'], expires_in: 3600 });
    }
    assert.equal(url, 'https://api.linear.app/graphql');
    return json({ data: { viewer: user, organization } });
  };
  const started = await oauth.startAuthorization({ origin: 'desktop' });
  challenge = new URL(started.authorizationUrl).searchParams.get('code_challenge');
  const [first, second] = await Promise.all([oauth.pollAuthorizationBroker(), oauth.pollAuthorizationBroker()]);
  assert.equal(first, second);
  assert.equal(first.origin, 'desktop');
  assert.equal(first.scope, 'read,write');
  assert.equal(requests.filter(r => r.url === `${local}/poll`).length, 1);
  assert.equal(await oauth.completeAuthorizationBroker(first.brokerReceipt), true);
  await assert.rejects(oauth.consumeAuthorizationCallback({ state: claim.state, code: 'again' }), { code: 'UNKNOWN_STATE' });
  await modules['auth-status'].storeLinearAuthorization(api, first);
  const account = await adapter.auth.status();
  assert.equal(account.account, account.accounts[0]);
  assert.equal(account.account.id, 'work');
  assert.equal(account.account.user.name, 'Owner');
  const sentinel = new Error('injected');
  await assert.rejects(modules['auth-status'].disconnectCurrentLinearWorkspace({ ...api, revokeToken: async (value, hint) => {
    assert.deepEqual([value, hint], ['fixture-refresh', 'refresh_token']); throw sentinel;
  } }), error => error === sentinel);
  assert.equal(auth.getLinearAuth().workspaceId, 'work');
  const stored = mapping.setStoredLinearMapping({ defaultProjectPath: ' /one ', teamProjectPaths: { ' team ': ' /two ', bad: 2 } });
  assert.deepEqual(mapping.readStoredLinearMapping(), { defaultProjectPath: '/one', teamProjectPaths: { team: '/two' } });
  assert.equal(fs.statSync(mapping.getLinearMappingFilePath()).mode & 0o777, 0o600);
  fs.writeFileSync(mapping.getLinearMappingFilePath(), '{');
  assert.throws(mapping.readStoredLinearMapping, e => e instanceof api.LinearMappingError && e.code === 'MALFORMED');
  fs.unlinkSync(mapping.getLinearMappingFilePath());
  mapping.setStoredLinearMapping(stored);
  const issue = { id: 'uuid', identifier: 'AB-1', title: 'Bug', url: 'https://linear.app/x/issue/AB-1', priority: 2,
    labels: [{ id: 'l', name: 'red', color: 'FF0000' }], state: { type: 'started' }, children: { nodes: [{ state: { type: 'completed' } }] },
    comments: { nodes: [{ id: 'c', body: ' text ', user }] } };
  const team = { id: 'team', name: 'Team', key: 'AB' };
  const comments = [];
  let summaries = 0;
  const invalid = () => json({ errors: [{ message: 'Entity not found' }] });
  respond = (url, { query, variables }, headers) => {
    assert.equal(url, 'https://api.linear.app/graphql');
    assert.equal(headers.Authorization, 'Bearer fixture-access');
    assert.equal(headers['public-file-urls-expire-in'], '3600');
    if (query.includes('ListLinearTeams')) return json({ data: { teams: variables.after ? { nodes: [team] }
      : { nodes: [{ id: 'incomplete' }], pageInfo: { hasNextPage: true, endCursor: 'next' } } } });
    if (query.includes('SearchLinearIssues')) {
      assert.deepEqual(variables, { first: 50, term: 'bug', after: 'cursor', filter: { team: { id: { eq: 'team' } },
        creator: { isMe: { eq: true } }, priority: { eq: 0 }, state: { type: { eq: 'started' }, name: { neqIgnoreCase: 'In Review' } } } });
      return json({ data: { searchIssues: { nodes: [issue, {}], pageInfo: { endCursor: 'c', hasNextPage: true } } } });
    }
    if (query.includes('GetLinearIssue')) return json({ data: { issue: { ...issue, subIssues: { nodes: [
      { ...issue, id: 'last', subIssueSortOrder: 5 }, { ...issue, id: 'first', subIssueSortOrder: 2 }] } } } });
    if (query.includes('IssueUpdate')) { assert.equal(variables.id, 'uuid'); return json({ data: { issueUpdate: { issue } } }); }
    if (query.includes('TeamWorkflowStates')) return json({ data: { team: { states: { nodes: [
      { id: 'a', type: 'started', name: 'Work' }, { id: 'b', type: 'backlog', name: 'Next' }] } } } });
    if (query.includes('LinearIssueSummaries')) { summaries++; return invalid(); }
    if (query.includes('LinearIssueSummary')) return variables.id === 'AB-1' ? json({ data: { issue } }) : invalid();
    if (query.includes('CommentCreate')) {
      comments.push(variables.input); return json({ data: { commentCreate: { comment: { id: `c${comments.length}` } } } });
    }
    assert.fail(query);
  };
  assert.deepEqual((await adapter.mapping.get()).containers, [{ ...team, projectPath: '/two' }]);
  const list = await adapter.list({ query: ' bug ', cursor: 'cursor', state: 'in-progress', priority: 'none', people: 'created', containerId: 'team' });
  assert.equal(list.items.length, 1);
  assert.equal(list.items[0].labels[0].color, '#ff0000');
  assert.equal(list.items[0].progress.done, 1);
  assert.equal(list.items[0].state.category, 'in-progress');
  assert.equal(list.cursor, 'c');
  const { item } = await adapter.get('AB-1');
  assert.deepEqual(item.children.map(c => c.id), ['first', 'last']);
  assert.equal(item.comments[0].author.name, user.name);
  assert.equal((await adapter.updateState({ id: 'AB-1', stateId: 'a' })).item.id, 'uuid');
  assert.deepEqual((await adapter.states('team')).states.map(s => s.id), ['b', 'a']);
  let clock = 0;
  const now = () => ++clock;
  assert.equal((await issues.getLinearIssueSummaries(['ab-1', 'AB-1', 'invalid', 'AB-2'], { now })).issues.length, 1);
  assert.equal(clock, 3);
  assert.deepEqual(await issues.getLinearIssueSummaries(['AB-2'], { now }), { connected: true, issues: [] });
  assert.equal(summaries, 1);
  const records = { a: {}, b: {} };
  assert.equal(status.pruneSessionStatusRecords(records), records);
  assert.equal(status.pruneSessionStatusRecords(records, 1).b, records.b);
  await assert.rejects(status.postLinearSessionStatus({}), e => e instanceof api.LinearSessionStatusError && e.code === 'INVALID');
  fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({ linearSessionComments: true }));
  const payload = { kind: 'started', sessionId: 's', issueIdentifier: 'AB-1', sessionOrigin: 'https://proof.example.com' };
  const posted = await Promise.all([status.postLinearSessionStatus(payload), status.postLinearSessionStatus(payload)]);
  assert.equal(posted[0], posted[1]);
  assert.equal(posted[0].commentId, 'c1');
  assert.equal((await status.postLinearSessionStatus(payload)).skipped, 'already-posted');
  const runtime = adapter.sessionStatus.createRuntime();
  runtime.processPayload({ type: 'session.error', properties: { sessionID: 's', error: { name: 'MessageAbortedError' } } });
  runtime.processPayload({ type: 'session.status', properties: { info: { sessionId: 's', type: 'idle' } } });
  runtime.stop();
  runtime.processPayload({ type: 'session.error', properties: { sessionID: 's' } });
  await delay(0);
  assert.equal(comments.length, 2);
  const handlers = new Map();
  const app = Object.fromEntries(['get', 'post', 'put', 'delete'].map(method => [method, (url, ...chain) => handlers.set(`${method} ${url}`, chain.at(-1))]));
  let resolutions = 0;
  routes.registerLinearRoutes(app, { resolvePublicSessionOrigin: async () => { resolutions++; return payload.sessionOrigin; } });
  assert.equal(handlers.size, 14);
  const response = { status(code) { this.code = code; return this; }, json(value) { this.value = value; return this; }, type() { return this; }, send(html) { this.html = html; } };
  await handlers.get('post /api/linear/session-status')({ body: { ...payload, sessionId: 's2', sessionOrigin: 'http://localhost' } }, response);
  assert.equal(resolutions, 1);
  assert.equal(response.value.posted, true);
  await handlers.get('get /api/linear/issues/get')({ query: {} }, response);
  assert.equal(response.code, 400);
  await handlers.get('get /linear/oauth/callback')({ query: { error: 'access_denied', error_description: '<unsafe>' } }, response);
  assert.equal(response.code, 400);
  assert.match(response.html, /&lt;unsafe&gt;/);
  const express = createRequire(path.resolve(process.argv[3] ?? root, 'consumer.cjs'))('express');
  const http = express();
  routes.registerLinearRoutes(http);
  const server = http.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}/api/linear`;
    const update = await original(`${base}/issues/update`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'AB-1', stateId: 'w' }),
    });
    assert.equal(update.status, 200);
    assert.equal((await update.json()).issue.id, 'uuid');
    const invalidBody = await original(`${base}/preferences`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: '{"sessionComments":1}',
    });
    assert.equal(invalidBody.status, 400);
    assert.deepEqual(await invalidBody.json(), { error: 'sessionComments must be a boolean' });
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
  respond = () => json({ errors: [{ extensions: { validationErrors: [{ constraints: { msg: 'bad value' } }], code: 'INPUT_ERROR' } }] });
  await assert.rejects(client.fetchLinearGraphql('token', 'probe'), { message: 'bad value', status: 400, userError: true });
  auth.setLinearAuth({ organization, accessToken: 'expired', refreshToken: 'refresh', expiresAt: 1 });
  let exchanges = 0;
  respond = () => { exchanges++; return json({ access_token: 'rotated', expires_in: 3600 }); };
  assert.deepEqual(await Promise.all([client.getValidLinearAccessToken(), client.getValidLinearAccessToken()]), ['rotated', 'rotated']);
  assert.equal(exchanges, 1);
  respond = () => json({}, 401);
  assert.deepEqual(await issues.listLinearIssues(), { connected: false });
  assert.equal(auth.getLinearAuth(), null);
  respond = () => json({ error: 'invalid_grant', error_description: 'expired' }, 400);
  await assert.rejects(oauth.refreshAccessToken('fixture'), { name: 'LinearOAuthError', code: 'INVALID_GRANT', status: 400, message: 'expired' });
  console.log(JSON.stringify({ linear: 11, routes: handlers.size, comments: comments.length, exchanges, summaries, clock, resolutions }));
} finally {
  globalThis.fetch = original;
  fs.rmSync(profile, { recursive: true, force: true });
}
