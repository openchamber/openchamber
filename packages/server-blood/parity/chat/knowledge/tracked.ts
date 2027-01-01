// Tracked items: interest over the event stream, GitHub live summaries, events and the saved cache.
import type { Json } from '../../model.ts';
import type { Ask, Scene, Step } from '../play.ts';

const trackedConnections = new Map<string, string>();
const FETCH_PATCHED = Symbol.for('parity.trackedConnFetch');
if (!(globalThis as unknown as Record<symbol, boolean>)[FETCH_PATCHED]) {
  (globalThis as unknown as Record<symbol, boolean>)[FETCH_PATCHED] = true;
  const originalFetch = globalThis.fetch;
  const resolvePlaceholders = (text: string) => text.replace(/__TRACKED_CONN_([A-Za-z0-9_-]+)__/g, (_all, key: string) => trackedConnections.get(key) ?? `missing-${key}`);
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    let url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    let nextInput: RequestInfo | URL = input;
    if (url.includes('__TRACKED_CONN_')) {
      url = resolvePlaceholders(url);
      nextInput = url;
    }
    let nextInit = init;
    if (init && typeof init.body === 'string' && init.body.includes('__TRACKED_CONN_')) {
      nextInit = { ...init, body: resolvePlaceholders(init.body) };
    }
    const response = await originalFetch(nextInput, nextInit);
    try {
      const parsed = new URL(url, 'http://localhost');
      const marker = parsed.searchParams.get('trackedconn');
      if (marker && parsed.pathname === '/api/openchamber/events') {
        const copy = response.clone();
        const reader = copy.body?.getReader();
        if (reader) {
          void (async () => {
            const decoder = new TextDecoder();
            let text = '';
            try {
              for (;;) {
                const chunk = await reader.read();
                if (chunk.done) break;
                text += decoder.decode(chunk.value, { stream: true });
                const match = /"connectionId":"([^"]+)"/.exec(text);
                if (match?.[1]) {
                  trackedConnections.set(marker, match[1]);
                  await reader.cancel().catch(() => {});
                  return;
                }
                if (text.length > 8192) text = text.slice(-4096);
              }
            } catch { /* stream closed */ }
          })();
        }
      }
    } catch { /* not a tracked stream */ }
    return response;
  }) as typeof fetch;
}

const get = (path: string, more: Partial<Ask> = {}): Ask => ({ path, ...more });
const send = (method: string, path: string, body?: Json, more: Partial<Ask> = {}): Ask => ({ method, path, ...(body === undefined ? {} : { body }), ...more });
const post = (path: string, body?: Json, more: Partial<Ask> = {}): Ask => send('POST', path, body, more);
const raw = (method: string, path: string, text: string, type?: string, more: Partial<Ask> = {}): Ask => ({ method, path, raw: text, ...(type === undefined ? {} : { type }), ...more });
const scene = (id: string, steps: Step[], more: Partial<Scene> = {}): Scene => ({ id, steps, counted: true, ...more });

const auth = {
  'data/github-auth.json': {
    version: 2, activeCredentialId: 'github.com#7',
    credentials: [{
      credentialId: 'github.com#7', revision: 1, providerUserId: 'github.com#7', accessToken: 'token-7',
      scope: 'repo', tokenType: 'bearer', createdAt: 1700000000000, user: { id: 7, login: 'octo' }, source: 'oauth', status: 'valid',
    }],
  },
};
const pull = (number = 1, more: Record<string, Json> = {}): Json => ({ provider: 'github', kind: 'pull', owner: 'acme', repo: 'app', number, ...more });
const issue = (number = 2, more: Record<string, Json> = {}): Json => ({ provider: 'github', kind: 'issue', owner: 'acme', repo: 'app', number, ...more });
const pullNode = (number = 1, more: Record<string, Json> = {}): Json => ({
  number, title: `Pull ${number}`, state: 'OPEN', isDraft: false, mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN',
  headRefOid: `sha${number}`, headRefName: 'feature', headRepository: { nameWithOwner: 'acme/app' }, baseRefName: 'main',
  comments: { totalCount: 2 }, reviews: { totalCount: 1 },
  commits: { nodes: [{ commit: { statusCheckRollup: { contexts: { nodes: [] } } } }] }, ...more,
});
const issueNode = (number = 2, more: Record<string, Json> = {}): Json => ({ number, title: `Issue ${number}`, state: 'OPEN', stateReason: null, ...more });
const graphWorld = (data: Json): Json => ({ 'POST https://api.github.com/graphql': { json: { data } } });
const graphData = (more: Record<string, Json> = {}): Json => ({ a0: { pullRequest: pullNode() }, a1: { issue: issueNode() }, ...more });
const connection = (name: string) => `__TRACKED_CONN_${name}__`;
const streamStep = (name: string, as: 'owner' | 'device' | 'hub' = 'owner'): Step => ({ stream: name, path: `/api/openchamber/events?trackedconn=${name}`, as });
const conn = (name: string) => connection(name);
const recent = Date.now() - 60_000;
const roles = ['none', 'wrong cookie', 'foreign origin', 'no origin', 'device', 'hub', 'revoked'] as const;
const savedRecord = (item: Json, state: Json, fetchedAt = recent): Json => ({ key: trackedKey(item), item, state, fetchedAt });
const trackedKey = (item: Record<string, Json>): string => {
  if (item.kind === 'work-item') return `${item.provider}|${String(item.identifier).toUpperCase()}`;
  return `${item.provider}|${String(item.instance ?? 'github.com')}|${item.kind}|${String(item.owner).toLowerCase()}/${String(item.repo).toLowerCase()}#${item.number}${item.accountId ? `@${item.accountId}` : ''}`;
};
const manyItems = (count: number, item: Json = pull()): Json[] => Array.from({ length: count }, () => item);
const bigPad = 'A'.repeat(140_000);
const interest = (body: Json, more: Partial<Ask> = {}): Ask => post('/api/tracked-items/interest', body, more);

// Scene ids follow the tracked- prefix; scenes push below so helpers stay above.
export const scenes: Scene[] = [
  scene('tracked-issue-and-pull-state', [
    streamStep('good'), { sleep: 200 },
    post('/api/tracked-items/interest', { connectionId: conn('good'), visible: true, items: [pull(), issue()] }),
    { sleep: 1500 },
    post('/api/tracked-items/interest', { connectionId: conn('good'), visible: true, items: [pull(), issue()] }),
    { sleep: 2300 },
    { world: graphWorld(graphData({ a0: { pullRequest: pullNode(1, { state: 'CLOSED', mergeable: null }) }, a1: { issue: issueNode(2, { state: 'CLOSED', stateReason: 'NOT_PLANNED', title: 'Issue 2 updated' }) } })) },
    post('/api/tracked-items/refresh', { items: [pull(), issue()] }),
    { sleep: 1500 },
    post('/api/tracked-items/interest', { connectionId: conn('good'), visible: true, items: [pull(), issue()] }),
    { sleep: 2300 },
    post('/api/tracked-items/presence', { connectionId: conn('good'), visible: false }),
    { sleep: 100 },
    post('/api/tracked-items/presence', { connectionId: conn('good'), visible: true }),
    { sleep: 300 },
  ], { files: auth, world: graphWorld(graphData()), watch: ['^tracked-items\\.json$'] }),
];

scenes.push(
  scene('tracked-account-items', [
    streamStep('acct'), { sleep: 200 },
    interest({ connectionId: conn('acct'), visible: true, items: [pull(1, { accountId: 'github.com#7' }), pull(1)] }),
    { sleep: 1500 },
    interest({ connectionId: conn('acct'), visible: true, items: [pull(1, { accountId: 'github.com#7' }), pull(1)] }),
    { sleep: 300 },
    interest({ connectionId: conn('acct'), visible: false, items: [pull(1, { owner: 'ACME', repo: 'APP', accountId: 'github.com#7' })] }),
    { sleep: 300 },
  ], {
    files: auth,
    world: { 'POST https://api.github.com/graphql': [{ json: { data: graphData() } }, { json: { data: graphData() } }] },
    watch: ['^tracked-items\\.json$'],
  }),
  scene('tracked-restores-saved-file', [
    streamStep('saved'), { sleep: 200 },
    interest({ connectionId: conn('saved'), visible: true, items: [pull()] }),
    { sleep: 1500 },
    interest({ connectionId: conn('saved'), visible: true, items: [pull()] }),
    { sleep: 300 },
  ], {
    files: { ...auth, 'data/tracked-items.json': { version: 1, items: [savedRecord(pull(), { title: 'Saved title', state: 'open' })] } },
    world: graphWorld({ a0: { pullRequest: pullNode(1, { title: 'Fresh title' }) } }),
    watch: ['^tracked-items\\.json$'],
  }),
  scene('tracked-restores-broken-file', [
    streamStep('broken'), { sleep: 200 },
    interest({ connectionId: conn('broken'), visible: true, items: [pull()] }),
    { sleep: 1500 },
    { sleep: 2300 },
  ], {
    files: { ...auth, 'data/tracked-items.json': '{' },
    world: graphWorld({ a0: { pullRequest: pullNode() } }),
    watch: ['^tracked-items\\.json$'],
  }),
  scene('tracked-restores-unknown-version', [
    streamStep('oddver'), { sleep: 200 },
    interest({ connectionId: conn('oddver'), visible: true, items: [pull()] }),
    { sleep: 1500 },
    { sleep: 2300 },
  ], {
    files: { ...auth, 'data/tracked-items.json': { version: 2, items: [savedRecord(pull(), { title: 'Ignored', state: 'open' })] } },
    world: graphWorld({ a0: { pullRequest: pullNode() } }),
    watch: ['^tracked-items\\.json$'],
  }),
  scene('tracked-restart-keeps-file', [
    streamStep('restart1'), { sleep: 200 },
    interest({ connectionId: conn('restart1'), visible: true, items: [issue()] }),
    { sleep: 1500 },
    { sleep: 2300 },
    { restart: 'stop' },
    streamStep('restart2'), { sleep: 200 },
    interest({ connectionId: conn('restart2'), visible: true, items: [issue()] }),
    { sleep: 1500 },
    interest({ connectionId: conn('restart2'), visible: true, items: [issue()] }),
    { sleep: 2300 },
  ], { files: auth, world: graphWorld({ a0: { issue: issueNode() } }), watch: ['^tracked-items\\.json$'] }),

  scene('tracked-hidden-window-catches-up', [
    streamStep('hidden'), { sleep: 200 },
    interest({ connectionId: conn('hidden'), visible: true, items: [pull()] }),
    { sleep: 250 },
    { world: graphWorld({ a0: { pullRequest: pullNode(1, { state: 'CLOSED', mergeable: null }) } }) },
    post('/api/tracked-items/presence', { connectionId: conn('hidden'), visible: false }),
    post('/api/tracked-items/refresh', { items: [pull()] }),
    { sleep: 250 },
    post('/api/tracked-items/presence', { connectionId: conn('hidden'), visible: true }),
    { sleep: 250 },
    interest({ connectionId: conn('hidden'), visible: true, items: [pull()] }),
    { sleep: 2300 },
  ], { files: auth, world: graphWorld(graphData({})), watch: ['^tracked-items\\.json$'] }),
  scene('tracked-no-account', [
    streamStep('noacct'), { sleep: 200 },
    interest({ connectionId: conn('noacct'), visible: true, items: [pull(), issue()] }),
    { sleep: 1500 },
    interest({ connectionId: conn('noacct'), visible: true, items: [pull(), issue()] }),
    { sleep: 300 },
  ], { watch: ['^tracked-items\\.json$'] }),
  scene('tracked-disconnected-account', [
    streamStep('disc'), { sleep: 200 },
    interest({ connectionId: conn('disc'), visible: true, items: [pull()] }),
    { sleep: 1500 },
    post('/api/tracked-items/refresh', { items: [pull()] }),
    { sleep: 400 },
    interest({ connectionId: conn('disc'), visible: true, items: [pull()] }),
  ], {
    files: auth,
    world: { 'POST https://api.github.com/graphql': { status: 401, json: { message: 'Bad credentials' } } },
    watch: ['^tracked-items\\.json$'],
  }),
  scene('tracked-rate-limited', [
    streamStep('rate'), { sleep: 200 },
    interest({ connectionId: conn('rate'), visible: true, items: [pull()] }),
    { sleep: 1500 },
    interest({ connectionId: conn('rate'), visible: true, items: [pull()] }),
  ], {
    files: auth,
    world: { 'POST https://api.github.com/graphql': { json: { errors: [{ type: 'RATE_LIMITED', message: 'API rate limit exceeded' }], data: null } } },
    watch: ['^tracked-items\\.json$'],
  }),
  scene('tracked-provider-failure', [
    streamStep('fail'), { sleep: 200 },
    interest({ connectionId: conn('fail'), visible: true, items: [pull()] }),
    { sleep: 1500 },
    interest({ connectionId: conn('fail'), visible: true, items: [pull()] }),
  ], {
    files: auth,
    world: { 'POST https://api.github.com/graphql': { status: 500, json: { message: 'Something broke' } } },
    watch: ['^tracked-items\\.json$'],
  }),
  scene('tracked-roles', roles.flatMap((as) => [
    interest({ connectionId: 'role-conn', visible: true, items: [pull()] }, { as }),
    post('/api/tracked-items/presence', { connectionId: 'role-conn', visible: true }, { as }),
    post('/api/tracked-items/refresh', { items: [pull()] }, { as }),
  ]), {}),
  scene('tracked-interest-validation', [
    { method: 'POST', path: '/api/tracked-items/interest' },
    raw('POST', '/api/tracked-items/interest', 'null'),
    raw('POST', '/api/tracked-items/interest', '[]'),
    raw('POST', '/api/tracked-items/interest', '{'),
    raw('POST', '/api/tracked-items/interest', '{"connectionId":"c1","items":[]}', 'text/plain'),
    post('/api/tracked-items/interest', { items: [pull()] }),
    post('/api/tracked-items/interest', { connectionId: '', items: [pull()] }),
    post('/api/tracked-items/interest', { connectionId: '   ', items: [pull()] }),
    post('/api/tracked-items/interest', { connectionId: 5, items: [pull()] }),
    post('/api/tracked-items/interest', { connectionId: ['c1'], items: [pull()] }),
    post('/api/tracked-items/interest', { connectionId: 'c1' }),
    post('/api/tracked-items/interest', { connectionId: 'c1', items: {} }),
    post('/api/tracked-items/interest', { connectionId: 'c1', items: null }),
    post('/api/tracked-items/interest', { connectionId: 'c1', items: 'x' }),
    post('/api/tracked-items/interest', { connectionId: 'c1', items: [] }),
    post('/api/tracked-items/interest', { connectionId: 'c1', items: manyItems(300) }),
    post('/api/tracked-items/interest', { connectionId: 'c1', items: manyItems(301) }),
    post('/api/tracked-items/interest', { connectionId: 'c1', items: [null, 5, {}, { provider: 'nope' }, { provider: 'github', kind: 'pull', owner: 'acme', repo: 'app', number: '1' }, { provider: 'github', kind: 'pull', owner: 'acme', repo: 'app', number: 0 }, { provider: 'github', kind: 'pull', owner: 'ac me', repo: 'app', number: 1 }, { provider: 'github', kind: 'pull', owner: 'acme', repo: 'a/b', number: 1 }, { provider: 'github', kind: 'pull', owner: 'acme', repo: 'app', number: 1, instance: 7 }, { provider: 'github', kind: 'pull', owner: 'acme', repo: 'app', number: 1, accountId: 7 }] }),
    post('/api/tracked-items/interest', { connectionId: 'c1', items: [{ provider: 'gitlab', kind: 'pull', owner: 'group/sub', repo: 'app', number: 3, instance: 'https://gitlab.com' }] }),
    post('/api/tracked-items/interest', { connectionId: 'c1', items: [{ provider: 'gitlab', kind: 'pull', owner: 'group/sub', repo: 'app', number: 3 }] }),
    post('/api/tracked-items/interest', { connectionId: 'c1', items: [{ provider: 'github', kind: 'discussion', owner: 'acme', repo: 'app', number: 4 }] }),
    post('/api/tracked-items/interest', { connectionId: 'c1', items: [{ provider: 'linear', identifier: 'ope-7' }] }),
    post('/api/tracked-items/interest', { connectionId: 'c1', items: [{ provider: 'linear', kind: 'work-item', identifier: 'bad id!' }] }),
    raw('POST', '/api/tracked-items/interest', `{"connectionId":"c1","items":[],"pad":"${bigPad}"}`),
    post('/api/tracked-items/interest/?unknown=1', { connectionId: 'c1', items: [] }),
    get('/api/tracked-items/interest'),
    send('PUT', '/api/tracked-items/interest', { connectionId: 'c1', items: [] }),
    { method: 'HEAD', path: '/api/tracked-items/interest' },
  ], {}),
  scene('tracked-presence-validation', [
    { method: 'POST', path: '/api/tracked-items/presence' },
    raw('POST', '/api/tracked-items/presence', 'null'),
    raw('POST', '/api/tracked-items/presence', '[]'),
    raw('POST', '/api/tracked-items/presence', '{'),
    raw('POST', '/api/tracked-items/presence', '{"connectionId":"c1","visible":true}', 'text/plain'),
    post('/api/tracked-items/presence', { visible: true }),
    post('/api/tracked-items/presence', { connectionId: '', visible: true }),
    post('/api/tracked-items/presence', { connectionId: '   ', visible: true }),
    post('/api/tracked-items/presence', { connectionId: 5, visible: true }),
    post('/api/tracked-items/presence', { connectionId: ['c1'], visible: true }),
    post('/api/tracked-items/presence', { connectionId: 'c1' }),
    post('/api/tracked-items/presence', { connectionId: 'c1', visible: 'true' }),
    post('/api/tracked-items/presence', { connectionId: 'c1', visible: 1 }),
    post('/api/tracked-items/presence', { connectionId: 'c1', visible: null }),
    post('/api/tracked-items/presence', { connectionId: 'c1', visible: [] }),
    post('/api/tracked-items/presence', { connectionId: 'c1', visible: false }),
    post('/api/tracked-items/presence', { connectionId: 'unknown', visible: true }),
    post('/api/tracked-items/presence', { connectionId: '   c1   ', visible: false }),
    raw('POST', '/api/tracked-items/presence', `{"connectionId":"c1","visible":true,"pad":"${bigPad}"}`),
    post('/api/tracked-items/presence/?unknown=1', { connectionId: 'c1', visible: true }),
    get('/api/tracked-items/presence'),
    send('DELETE', '/api/tracked-items/presence', { connectionId: 'c1', visible: true }),
    { method: 'HEAD', path: '/api/tracked-items/presence' },
  ], {}),
  scene('tracked-refresh-validation', [
    { method: 'POST', path: '/api/tracked-items/refresh' },
    raw('POST', '/api/tracked-items/refresh', 'null'),
    raw('POST', '/api/tracked-items/refresh', '[]'),
    raw('POST', '/api/tracked-items/refresh', '{'),
    raw('POST', '/api/tracked-items/refresh', '{"items":[]}', 'text/plain'),
    post('/api/tracked-items/refresh', {}),
    post('/api/tracked-items/refresh', { items: {} }),
    post('/api/tracked-items/refresh', { items: null }),
    post('/api/tracked-items/refresh', { items: 'x' }),
    post('/api/tracked-items/refresh', { items: [] }),
    post('/api/tracked-items/refresh', { items: manyItems(300) }),
    post('/api/tracked-items/refresh', { items: manyItems(301) }),
    post('/api/tracked-items/refresh', { items: [null, 5, {}, { provider: 'nope' }, { provider: 'github', kind: 'pull', owner: 'acme', repo: 'app', number: '1' }, pull(9, { extra: 'field' })] }),
    post('/api/tracked-items/refresh', { items: [{ provider: 'linear', identifier: 'OPE-9' }] }),
    raw('POST', '/api/tracked-items/refresh', `{"items":[],"pad":"${bigPad}"}`),
    post('/api/tracked-items/refresh/?unknown=1', { items: [pull()] }),
    get('/api/tracked-items/refresh'),
    send('PATCH', '/api/tracked-items/refresh', { items: [] }),
    { method: 'HEAD', path: '/api/tracked-items/refresh' },
  ], {}),
);
