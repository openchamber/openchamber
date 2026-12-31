import assert from 'node:assert/strict';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { inspect } from 'node:util';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = mkdtempSync(join(tmpdir(), 'quota-accounts-'));
process.on('exit', () => rmSync(root, { recursive: true, force: true }));
Object.assign(process.env, { HOME: root, OPENCHAMBER_DATA_DIR: root, CODEX_HOME: root });
const load = name => import(pathToFileURL(resolve(process.argv[2], `lib/${name}.js`)));
const print = data => console.log(inspect(data, { depth: null, sorted: true, breakLength: Infinity }));
Date.now = () => Date.UTC(2026, 8, 7, 12);
const [auth, accounts, claude, codex, claudeClaims, codexClaims, errors, claudeAuth] = await Promise.all([
  'opencode/auth', 'quota/accounts', 'quota/providers/claude/index', 'quota/providers/codex',
  'quota/providers/claude/limit-reset-claim', 'quota/providers/codex-limit-reset-claim', 'quota/route-error',
  'quota/providers/claude/auth',
].map(load));
const oauth = (integrationID, methodID, id) => ({ id, integrationID, label: id, active: true,
  value: { type: 'oauth', methodID, access: id, expires: Date.now() + 50000, metadata: { accountID: 'org' } } });
const entries = [oauth('openai', 'chatgpt-browser', 'codex'), oauth('anthropic', 'oauth', 'claude'), oauth('openai', 'other', 'stale')];
entries[2].active = false;
auth.configureOpenCodeCredentials({ list: async () => entries });
claudeAuth.configureClaudeCredentialEnvironment(() => ({}));
let status = 200;
const claims = [];
const calls = [];
const codexData = { account_id: 'org', plan_type: 'demo', rate_limit: { primary_window: { used_percent: 36 } },
  rate_limit_reset_credits: { available_count: 1 } };
const claudeData = { five_hour: { utilization: 23 }, cedar_ember: {
  grants: [{ id: 'test', clears: ['five_hour'], usable_now: true, resets_left: 2 }],
} };
globalThis.fetch = async (url, init) => {
  calls.push([url, init.method, init.redirect, init.headers['ChatGPT-Account-Id']]);
  if (url.endsWith('profile')) return Response.json({ organization: { uuid: 'b6f29924-ec9e-4e96-ab72-f20bd061bb57' } });
  if (url.endsWith('reset_rate_limits')) {
    claims.push(JSON.parse(init.body).request_id);
    return Response.json({ result: claims.length === 1 ? 'unavailable' : 'already_used' });
  }
  if (url.endsWith('consume')) return Response.json({ code: 'nothing_to_reset' });
  if (url.endsWith('reset-credits')) return Response.json({ credits: [] });
  return Response.json(url.includes('anthropic') ? claudeData : codexData, { status, headers: { 'Retry-After': '60' } });
};
const wanted = ['codex', 'claude'];
assert.deepEqual(await accounts.countReadableAccounts(wanted), { claude: 1, codex: 1 });
const [first, second] = await Promise.all([accounts.listAccountUsage(wanted, false), accounts.listAccountUsage(wanted, false)]);
assert.equal(calls.length, 2);
assert.equal(first[0].reading, second[0].reading);
assert.equal(first[1].reading, second[1].reading);
print(first);
const pending = claude.fetchQuota();
assert.equal(claude.fetchQuota(), pending);
const fresh = await pending;
assert(fresh.ok);
const mismatch = await codex.readCodexAccountUsage({ accessToken: 'wrong', accountId: 'wrong' }, AbortSignal.timeout(1000));
assert.equal(mismatch.status, 'unsupported');
codexData.plan_type = 12;
assert.equal((await codex.readCodexAccountUsage({ accessToken: 'wrong', accountId: 'wrong' },
  AbortSignal.timeout(1000))).status, 'transient');
codexData.plan_type = 'demo';
status = 429;
const stale = await claude.fetchQuota();
assert.equal(stale.usage, fresh.usage);
print(await accounts.listAccountUsage(wanted, true));
claude.forgetClaudeUsage();
status = 200;
const list = await claudeClaims.listClaudeLimitResets();
const target = { account: list.account, kind: 'session' };
const rejected = code => error => error instanceof errors.QuotaRouteError && error.code === code;
await assert.rejects(claudeClaims.claimClaudeLimitReset({ ...target, account: 'wrong' }), rejected('RESET_REFUSED'));
await assert.rejects(claudeClaims.claimClaudeLimitReset(target), rejected('RESET_UNCONFIRMED'));
await claudeClaims.claimClaudeLimitReset(target);
assert.equal(claims.length, 2);
assert.equal(claims[0], claims[1]);
const codexList = await codexClaims.listCodexLimitResets();
await assert.rejects(codexClaims.claimCodexLimitReset(codexList.account), rejected('RESET_REFUSED'));
print({ calls, resets: list.limitResets, credits: codexList.limitResets });
