import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { inspect } from 'node:util';

const load = name => import(pathToFileURL(resolve(process.argv[2], `lib/quota/providers/${name}.js`)));
const print = data => console.log(inspect(data, { depth: null, sorted: true, breakLength: Infinity }));
Date.now = () => Date.UTC(2026, 8, 7, 12);
for (const [file, alias, body] of [
  ['hyper', 'hyper', { balance: 39 }],
  ['kilo', 'kilocode', { balance: '3.2' }],
  ['cline-pass', 'cline-pass', { data: { limits: [{ type: 'weekly', percentUsed: 27 }] } }],
  ['nanogpt', 'nano_gpt', { daily: { used: 12, limit: 32 } }],
  ['zenmux', 'zenmux', { data: { total_credits: 124, used_credits: 24 } }],
  ['deepinfra', 'deep_infra', { checklist: { stripe_balance: '-1.257', recent: 0.13 } }],
  ['wafer', 'wafer.ai'], ['deepseek', 'deepseek'], ['openrouter', 'openrouter'],
  ['neuralwatt', 'neuralwatt'], ['mistral', 'mistral'],
]) {
  const provider = await load(file);
  const auth = { [alias]: { key: ' test ' } };
  const credential = { platformApiKey: ' fixture ' };
  assert(provider.isConfigured(file === 'zenmux' ? () => credential : auth));
  assert(!provider.isConfigured(file === 'zenmux' ? () => null : {}));
  if (!body) continue;
  for (const status of [200, 401, 403, 429, 502, 0]) {
    const calls = [];
    const read = async () => { calls.push('auth'); return auth; };
    const fetchImpl = async (url, init) => {
      calls.push([url, init.method, init.headers, init.signal instanceof AbortSignal]);
      if (!status) throw new Error('test outage');
      return Response.json(body, { status });
    };
    globalThis.fetch = fetchImpl;
    const result = await provider.fetchQuota({ readAuth: read, readCredentials: read, fetchImpl,
      readOpencodeConfig: () => ({ provider: { kilo: { options: { organizationId: 'company' } } } }),
      readCredential: () => credential });
    print({ calls, result });
  }
}
const exe = await load('exe-dev');
const payload = { monthly_allowance_usd: 100, total_cost_usd: 27, period_end: '2026-10-01T00:00:00Z' };
const monthly = exe.parseExeDevUsage(payload);
assert.equal(monthly.monthly.usedPercent, 27);
assert.deepEqual(await exe.fetchExeDevUsage({ usageToken: 'fixture' }, async (url, init) => {
  print([url, init.method, init.body, init.headers]);
  return Response.json(payload);
}), monthly);
assert.equal(exe.parseExeDevUsage({}), null);
await assert.rejects(exe.fetchExeDevUsage({ usageToken: 'fixture' }, async () => Response.json({}, { status: 401 })), /authentication failed/);
print(monthly);
const router = await load('openrouter');
print(['daily', 'weekly', 'monthly', 'never'].map(period => router.resolveResetAt(period, Date.now())));
