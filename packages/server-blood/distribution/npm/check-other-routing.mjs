import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import express from 'express';

const listen = async handler => {
  const server = createServer(handler);
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  return { server, url: `http://127.0.0.1:${server.address().port}` };
};
async function exercise(root) {
  const load = name => import(pathToFileURL(resolve(root, `lib/routing/${name}.js`)));
  const [{ createRoutingRuntime, requestTextOf }, routes, { cacheHoldCategory, warmWindowMs }, { safetyRuleFor }, { BUILTIN_CATEGORIES }, jev] =
    await Promise.all(['runtime', 'routes', 'cache', 'safety-rules', 'defaults', 'jev'].map(load));
  const dataDir = await mkdtemp(join(tmpdir(), 'routing-'));
  const asked = [];
  let choice = BUILTIN_CATEGORIES[0].id;
  let delay = 0;
  const classifier = await listen(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const request = JSON.parse(body);
    asked.push({ request, key: req.headers.authorization });
    if (delay) await new Promise(done => setTimeout(done, delay));
    res.end(JSON.stringify({ answers: request.questions.map(({ name }) => ({
      type: 'choice', name, choice: name === 'probe' ? 'blue' : name === 'kind' ? 'github_write' : choice, confidence: 0.9 })) }));
  });
  const events = [];
  const agents = [];
  let agent = 'build';
  const runtime = createRoutingRuntime({
    dataDir, buildOpenCodeUrl: route => route, getOpenCodeAuthHeaders: () => ({}), now: () => 1000,
    broadcastGlobalUiEvent: event => events.push(event), readProviderKeys: async () => ({}), enterpriseMode: () => false,
    readPinnedEndpoint: () => null, readSessionHistory: async () => ({ history: [], lastAnswer: null }),
    listCatalogModels: async () => [{ providerID: 'p', modelID: 'large', variants: [{ id: 'high' }] }], readSessionAgent: async () => agent,
  });
  const app = express();
  routes.registerRoutingRoutes(app, runtime);
  routes.registerRoutingRoutes(app, runtime, true);
  routes.registerRoutingPromptRewrite(app, runtime);
  app.use(express.json(), (req, res) => res.json({ passed: req.path, body: req.body ?? null }));
  const api = await listen(app);
  const call = async (method, path, body) => {
    const response = await fetch(api.url + path, { method, body: body && JSON.stringify(body), headers: { 'content-type': 'application/json' } });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : null };
  };
  const scrub = value => JSON.parse(JSON.stringify(value).replaceAll(classifier.url, 'classifier').replace(/"ms":\d+/g, '"ms":0'));
  try {
    const replies = [];
    const keep = async (...args) => { const reply = scrub(await call(...args)); replies.push(reply); return reply; };
    assert.equal((await keep('PUT', '/api/routing/classifier', { source: 'nothing' })).status, 400);
    const endpoint = { url: `${classifier.url}/ask?tenant=secret`, model: 'm', key: 'saved', format: 'decisions' };
    await keep('PUT', '/api/routing/classifier/custom', endpoint);
    assert.equal((await stat(join(dataDir, 'classifier-endpoint.json'))).mode & 0o777, 0o600);
    await keep('POST', '/api/routing/classifier/test', { custom: { ...endpoint, key: '' } });
    await keep('POST', '/api/routing/classifier/test', { custom: { ...endpoint, url: `${classifier.url}/other`, key: '' } });
    assert.deepEqual(asked.map(row => row.key), ['Bearer saved', undefined]);
    const hidden = await keep('GET', '/api/config/machine-classification');
    assert.doesNotMatch(JSON.stringify(hidden), /tenant|saved/);
    const { config } = (await call('GET', '/api/routing')).body;
    const [first, second] = config.categories;
    Object.assign(config, { enabled: true, fallback: { model: { providerID: 'p', modelID: 'small' }, variant: null } });
    Object.assign(first, { model: { providerID: 'p', modelID: 'large' }, variant: 'gone', agent: 'plan' });
    config.categories = [first, second, { ...second, id: 'mine', builtin: false, name: 'Mine' }];
    await keep('PUT', '/api/routing', { config });
    assert.equal((await keep('PUT', '/api/routing', { config: { ...config, categories: [first, first] } })).status, 400);
    const stored = JSON.parse(await readFile(join(dataDir, 'routing.json'), 'utf8'));
    assert.deepEqual(stored.categories[BUILTIN_CATEGORIES.at(-1).id], { builtin: true, deleted: true });
    const model = { providerID: 'openchamber', id: 'auto' };
    assert.equal((await keep('POST', '/api/session', { model, title: 'x' })).status, 200);
    const auto = input => runtime.resolveAutoSelection({ sessionId: 's', model: input.model ?? events.model, checkAgent: async name => { agents.push(name); }, ...input });
    const { AUTO_MODEL_REF } = await load('defaults');
    events.model = AUTO_MODEL_REF;
    const routed = scrub(await auto({ agent: 'build', requestText: ' go ' }));
    assert.equal(routed.agent, 'plan');
    assert.equal(routed.model.variant, undefined);
    agent = 'plan';
    choice = second.id;
    const back = scrub(await auto({ agent: 'plan', requestText: 'next' }));
    assert.equal(back.agent, 'build');
    await writeFile(join(dataDir, 'classifier-endpoint.json'), '{"key": secret');
    const lost = scrub(await runtime.testClassifier(undefined, true));
    const hold = composerAgent => cacheHoldCategory({ categories: [first, second], chosen: first, composerAgent,
      current: { providerID: 'p', modelID: 'small' }, fallback: config.fallback });
    assert.equal(hold('plan'), second);
    assert.equal(hold('build'), null);
    const windows = [undefined, true, false, { duration: '1.5 hours' }, { duration: '0s' }, { duration: '5 days' }].map(warming => warmWindowMs([{ info: { warming } }]));
    const bash = command => safetyRuleFor({ type: 'bash', metadata: { command } });
    const rules = ['gh -R a/b pr merge 4', 'echo "$(gh pr merge)"', 'gh pr merge-queue', 'gh api repos/a/b/pulls/4/merge', 'gh pr view'].map(bash);
    assert.deepEqual(rules.map(Boolean), [true, true, false, true, false]);
    const tools = ['mcp_merge_pull_request', 'merge_pr', 'emerge_prune'].map(type => safetyRuleFor({ type, metadata: {} }));
    delay = 150;
    const lingering = new Set();
    const client = jev.createJevClient({ timeoutMs: 40, lingerMs: 2000, lingering });
    const target = { url: classifier.url, model: 'm', headers: {}, format: 'decisions' };
    await assert.rejects(client.ask(jev.buildProbeRequest(), target), { code: 'timeout' });
    assert.equal(lingering.size, 1);
    await assert.rejects(client.ask(jev.buildProbeRequest(), target), { code: 'timeout' });
    await new Promise(done => setTimeout(done, 300));
    assert.equal(lingering.size, 0);
    const texts = [{ text: ' a ' }, { name: 'run', text: ' b ' }, { name: 'run' }, { answer: { x: ['a', 'b'], y: 'c' } }, null].map(requestTextOf);
    return { replies, stored, routed, back, lost, windows, rules, tools, texts, agents, events: scrub(events), asked: scrub(asked) };
  } finally {
    api.server.closeAllConnections();
    classifier.server.closeAllConnections();
    api.server.close();
    classifier.server.close();
    await rm(dataDir, { recursive: true, force: true });
  }
}
assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
console.log('Routing HTTP, stored config, key retention, routed agents, merge rules, cache windows and slow classifiers match');
