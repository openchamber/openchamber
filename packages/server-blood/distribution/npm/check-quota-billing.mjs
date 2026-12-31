import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { inspect } from 'node:util';

const root = await mkdtemp(join(tmpdir(), 'quota-billing-'));
Object.assign(process.env, { HOME: root, OPENCHAMBER_DATA_DIR: root });
Date.now = () => Date.UTC(2026, 8, 7, 12);
const load = name => import(pathToFileURL(resolve(process.argv[2], `lib/${name}.js`)));
const print = data => console.log(inspect(data, { depth: null, sorted: true, breakLength: Infinity }));
try {
  const [xai, cursor, copilot, auth, credentials] = await Promise.all(['quota/providers/xai', 'quota/providers/cursor',
    'quota/providers/copilot', 'opencode/auth', 'quota/credentials/providers'].map(load));
  const readAuth = () => ({ xai: { type: 'oauth', access: 'sample', expires: Date.now() + 600000 } });
  const usage = Buffer.alloc(5);
  usage[0] = 13;
  usage.writeFloatLE(42, 1);
  for (const [wire, status] of [[usage, '0'], [[0, 0, 0, 0, 1], '0'], [[13, 0], '0'], [[], '13'], [[], 'oops']]) {
    const result = await xai.fetchQuota({ readAuth, fetchImpl: async (url, init) => {
      assert(url.endsWith('GetGrokCreditsConfig'));
      assert.deepEqual(init.body, new Uint8Array(5));
      return new Response(new Uint8Array(wire), { headers: { 'grpc-status': status } });
    } });
    if (wire === usage) assert.equal(result.usage.windows.billing_cycle.usedPercent, 42);
    else assert(!result.ok);
    print(result);
  }
  assert.match((await xai.fetchQuota({ readAuth: () => ({ xai: { type: 'oauth', refresh: 'demo' } }) })).error, /expired/);
  let enterpriseUrl = 'enterprise.example.org';
  auth.configureOpenCodeCredentials({ list: async () => [{ active: true, id: 'login', integrationID: 'github-copilot',
    value: { type: 'oauth', access: 'sample', metadata: { enterpriseUrl } } }] });
  const calls = [];
  let individual = true;
  let summaryOnly = false;
  globalThis.fetch = async (url, init) => {
    calls.push([url, init.method, init.body]);
    if (url.startsWith('https://api.enterprise.example.org/')) {
      assert.equal(init.headers.Authorization, 'token sample');
      return Response.json({ copilot_plan: 'individual_pro', quota_snapshots: {
        premium_interactions: { entitlement: 200, remaining: 75 },
      } });
    }
    if (url.endsWith('oauth/token')) return Response.json({ access_token: 'fresh' });
    if (url.endsWith('GetPlanInfo')) return Response.json({ planInfo: { planName: 'Demo' } });
    if (url.endsWith('GetCreditGrantsBalance')) return Response.json({ balanceCents: 320 });
    if (url.endsWith('GetCurrentPeriodUsage')) return Response.json(individual ?
      { planUsage: { totalPercentUsed: 21, limit: 500, remaining: 350 } } : { enabled: true });
    if (url.endsWith('usage-summary')) return Response.json({ individualUsage: { overall: { enabled: true, used: 400, limit: 800 } } });
    if (summaryOnly) return Response.json({});
    if (url.endsWith('full_stripe_profile')) return Response.json({ teamId: 20 });
    if (url.endsWith('auth/usage')) return Response.json({ model: { numRequests: 30, maxRequestUsage: 300 } });
    if (url.endsWith('GetHardLimit')) return Response.json({ hardLimitPerUser: 100 });
    if (url.endsWith('GetTeamSpend')) return Response.json({ teamMemberSpend: [{ userId: 1, spendCents: 3000 }] });
    if (url.endsWith('GetMe')) return Response.json({ userId: 1 });
    throw new Error('Unexpected request');
  };
  for (const read of [copilot.fetchQuota, copilot.fetchQuotaAddon]) {
    const result = await read();
    assert.equal(result.planLabel, 'Copilot Pro+');
    print(result);
  }
  enterpriseUrl = 'https://other.example.org/path';
  assert.match((await copilot.fetchQuota()).error, /Invalid GitHub/);
  await assert.rejects(cursor.importCursorCredential(), /unavailable/);
  credentials.writeManagedCredential('cursor', { accessToken: 'expired', refreshToken: 'sample' });
  const personal = await cursor.fetchQuota();
  assert(personal.ok);
  assert.equal(credentials.readManagedCredential('cursor').accessToken, 'fresh');
  process.env.CURSOR_TOKEN = 'override';
  individual = false;
  const team = await cursor.fetchQuota();
  assert(team.ok);
  assert.equal(calls.filter(([url]) => url.endsWith('oauth/token')).length, 1);
  print({ personal, team, calls });
  summaryOnly = true;
  process.env.CURSOR_TOKEN = `sample.${Buffer.from('{"sub":"user|demo"}').toString('base64url')}.fixture`;
  const summary = await cursor.fetchQuota();
  assert.equal(summary.usage.windows.billing_cycle.usedPercent, 50);
  assert.equal(summary.usage.windows.credits.valueLabel, '$3.20');
  print(summary);
} finally { await rm(root, { recursive: true, force: true }); }
