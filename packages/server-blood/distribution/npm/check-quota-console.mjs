import assert from 'node:assert/strict';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { inspect } from 'node:util';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = mkdtempSync(join(tmpdir(), 'quota-console-'));
process.env.OPENCHAMBER_DATA_DIR = root;
process.on('exit', () => rmSync(root, { recursive: true, force: true }));
const load = name => import(pathToFileURL(resolve(process.argv[2], `lib/quota/providers/${name}.js`)));
const print = data => console.log(inspect(data, { depth: null, sorted: true, breakLength: Infinity }));
Date.now = () => Date.UTC(2026, 8, 7, 12);
const go = await load('opencode-go');
const resetsAt = Date.now() + 7200000;
const consoleData = { product: 'go', access: { meters: { week: { limitMicroCents: 20, usedMicroCents: 5, resetsAt } } } };
const keyData = { usage: { monthly: { percent: 26, resetsAt } } };
print([go.parseConsoleGoUsage(consoleData), go.parseOpenCodeGoUsage(keyData),
  go.parseConsoleBillingBalance({ availableMicroCents: 123000000 })]);
const login = { type: 'oauth', server: 'https://opencode.ai/console', access: 'test', orgID: 'org_12', label: 'team' };
const fallback = { type: 'api', key: 'fallback', label: 'individual' };
for (const [auth, fail] of [
  [{ opencode: login }, false],
  [{ opencode: login, 'opencode-go': fallback }, true],
  [{ opencode: { ...login, expires: Date.now() - 1 }, 'opencode-go': fallback }, true],
  [{ opencode: { key: 'console' }, 'opencode-go': fallback }, true],
  [{}, false],
]) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push([url, init.headers, init.redirect]);
    if (url.includes('billing')) return Response.json({ availableMicroCents: 250000000 });
    if (url.includes('console')) return fail ? Response.json({}, { status: 403 }) : Response.json(consoleData);
    if (init.headers.Authorization === 'Bearer console') return Response.json({}, { status: 403 });
    return Response.json(keyData);
  };
  print([go.isConfigured(auth), await go.fetchQuota({ readAuth: async () => auth, fetchImpl, readBudgets: () => null }), calls]);
}
await assert.rejects(go.fetchOpenCodeGoUsage('test', async () => Response.json({ error: { code: 'api_key_expired' } }, { status: 401 })), /key expired/);
const windows = await load('zhipuai-windows');
const team = await load('zhipuai-team-quota');
const credit = { type: 'TOKENS_LIMIT', currentValue: 2000, usage: 8000, remaining: 6000, unit: 3, number: 5 };
const data = { level: ' Pro ', limits: [credit, { type: 'TIME_LIMIT', percentage: 90 }] };
for (const row of [credit, { currentValue: -1, usage: 0 }, {}, null]) {
  print([windows.creditAmounts(row), windows.formatCreditValueLabel(row), windows.isCreditLimit(row), windows.isTimeLimit(row)]);
}
print([windows.usageWindowsFrom({ data }), windows.planLabelFrom({ data }), windows.envelopeError({ code: 400 })]);
const calls = [];
globalThis.fetch = async (url, init) => {
  calls.push([url, init.headers]);
  const organizations = [{ organizationId: 'org', projects: [{ projectType: 2, projectId: 'project' }] }];
  return Response.json({ code: 200, data: url.includes('Customer') ? { organizations } : data });
};
for (let i = 0; i < 2; i++) print(await team.readTeamQuotaAfterFailure('test', { code: 500, msg: 'no coding plan' }, 'missing'));
assert.equal(calls.length, 3);
print(calls);
assert((await load('zhipuai-coding-plan')).isConfigured({ zhipu: { key: 'sample' } }));
assert((await load('zai')).isConfigured({ 'z.ai': 'example' }));
