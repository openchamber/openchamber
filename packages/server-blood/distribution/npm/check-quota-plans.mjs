import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { inspect } from 'node:util';

const load = name => import(pathToFileURL(resolve(process.argv[2], `lib/quota/${name}.js`)));
const print = data => console.log(inspect(data, { depth: null, sorted: true, breakLength: Infinity }));
const now = Date.UTC(2026, 8, 7, 12);
Date.now = () => now;
const cooldown = await load('utils/cooldown');
const start = (key, header) => cooldown.startCooldown('test', key,
  new Response(null, { headers: { 'Retry-After': header } }), { fallbackMs: 42, maxMs: 90000 });
for (const value of ['0', '50', '200', 'bogus', 'Mon, 07 Sep 2026 12:01:00 GMT',
  'Monday, 07-Sep-26 12:01:00 GMT', 'Mon Sep  7 12:01:00 2026', 'Sun, 31 Feb 2027 00:00:00 GMT']) {
  const record = start('a', value);
  print(record);
  if (record.until > now) assert.equal(cooldown.activeCooldown('test', 'a', now), record);
  assert.equal(cooldown.activeCooldown('test', 'a', record.until), null);
}
for (let i = 0; i < 257; i++) start(String(i), '1');
assert.equal(cooldown.activeCooldown('test', '0'), null);
assert(cooldown.activeCooldown('test', '1'));
cooldown.clearCooldowns('test');
assert.equal(cooldown.activeCooldown('test', '1'), null);
const kimi = await load('providers/kimi');
const calls = [];
const result = await kimi.fetchQuota({
  readAuth: () => ({ kimi: 'first', 'kimi-code-plan-cn': 'first', 'kimi-code-plan-global': 'second' }),
  fetchImpl: async (url, init) => {
    calls.push([url, init.headers.Authorization, init.signal instanceof AbortSignal]);
    return calls.length === 4 ? Response.json({ data: { available_balance: 8.5 } }) : Response.json({}, { status: 401 });
  },
});
assert.equal(calls.length, 4);
assert(result.ok);
print({ calls, result });
for (const file of ['minimax-cn-coding-plan', 'minimax-coding-plan']) {
  const module = await load(`providers/${file}`);
  const requests = [];
  const plan = await module.fetchQuota({
    readAuth: async () => ({ [file]: { key: 'sample' } }),
    fetchImpl: async url => {
      requests.push(url);
      return Response.json(requests.length === 1 ? { base_resp: { status_code: 1004 } } :
        { model_remains: [{ model_name: 'chat', current_interval_remaining_percent: 36 }] });
    },
  });
  assert.equal(requests.length, 2);
  assert(plan.ok);
  print({ requests, plan });
}
const shared = await load('providers/minimax-shared');
const custom = shared.createMiniMaxCodingPlanProvider({ providerId: 'demo', providerName: 'Demo', aliases: ['a'] });
print(await custom.fetchQuota({ readAuth: () => ({ a: 'token' }), fetchImpl: async () => Response.json({ base_resp: { status_code: 1004 } }) }));
const zen = await load('providers/opencode');
assert.equal(zen.parseConsoleBudget, (await load('providers/opencode-zen')).parseConsoleBudget);
for (const orgID of ['wrk_123', 'org_z', 'x', 'org_']) {
  print(zen.isConfigured({ opencode: { type: 'oauth', server: 'https://opencode.ai/console', access: 'a', orgID } }));
}
print(await zen.fetchQuota({ readAuth: () => { throw new Error('test'); } }));
const ollama = await load('providers/ollama-cloud');
print(ollama.toUsageWindows({ included: { allowance_usd: 10, balance_usd: 4, session: { remaining_percent: 72 } }, purchased: { balance_usd: 9 } }));
await assert.rejects(ollama.fetchOllamaCloudUsage('test', async () => Response.json({}, { status: 403 })), /authentication failed/);
assert.equal(await ollama.fetchOllamaCloudPlan('test', async () => Response.json({ Plan: ' Pro ' })), 'Pro');
const claude = await load('providers/claude/transforms');
for (const data of [{}, { five_hour: { utilization: 12 } }, { limits: [
  { kind: 'session', percent: 30 }, { kind: 'weekly_scoped', percent: 20, scope: { model: { display_name: 'Test' } } },
] }]) print(claude.toClaudeUsage(data));
