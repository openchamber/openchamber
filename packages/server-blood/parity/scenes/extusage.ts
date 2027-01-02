// Usage that extensions report: the list, the reads, what their service is asked, and what windows hear of it.
import { scene, type Json, type Scene, type Step } from '../scm/build.ts';
import { dropped, granted, installed, type Guest, type Rule } from '../scm/guest.ts';
import { credentials } from './providers.ts';

// Answers from a table and keeps what it was asked beside itself.
const program = `
import http from 'node:http';
import fs from 'node:fs';
const near = (name) => new URL('./' + name, import.meta.url);
const rule = JSON.parse(fs.readFileSync(near('answers.json'), 'utf8'))['usage.read'] ?? {};
http.createServer(async (req, res) => {
  const parts = [];
  for await (const part of req) parts.push(part);
  const end = (status, value) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(typeof value === 'string' ? value : JSON.stringify(value)); };
  if (req.url === '/health') return end(200, { ok: true });
  const { requestId, ...ask } = JSON.parse(Buffer.concat(parts).toString());
  fs.appendFileSync(near('asked.txt'), JSON.stringify({ method: req.method, url: req.url, accept: req.headers.accept, type: req.headers['content-type'], locale: req.headers['x-openchamber-locale'] ?? null, named: typeof requestId, ask }) + '\\n');
  if (rule.raw !== undefined) return end(rule.status ?? 200, rule.raw);
  end(rule.status ?? 200, rule.error ? { ok: false, error: rule.error } : { ok: true, data: rule.data });
}).listen(Number(process.env.OPENCHAMBER_SERVICE_PORT), '127.0.0.1');
`;
const usage = (windows: Record<string, Json>, more: Record<string, Json> = {}, beside: Record<string, Json> = {}): Json => ({ ok: true, configured: true, usage: { windows, ...beside }, ...more });
const week = { usedPercent: 40, windowSeconds: 604800, resetAt: 1798900000000, valueLabel: '40 of 100' };
const good = usage({ weekly: week });
const guest = (rule: Rule = { data: good }, more: Partial<Guest> & { providers?: string[] } = {}): Guest => {
  const { providers = ['acme'], ...rest } = more;
  return { id: 'acmeuse', name: 'Acme Use', provides: ['quota'], contributes: { quota: { providers } }, rules: { 'usage.read': rule }, ...rest };
};
const key = (id: string, value: Json, more: Record<string, Json> = {}): Json => ({ id: `cred_${id}`, integrationID: id, label: 'Work', active: true, value, ...more });
const acme = key('acme', { type: 'key', key: 'invented-key', metadata: { plan: 'big' } });
const get = (path: string): Step => ({ target: path });
const send = (method: string, path: string, body?: Json): Step => ({ method, target: path, ...(body === undefined ? {} : { body }) });
const extensions = get('/api/quota/extensions'), providers = get('/api/quota/providers'), read = get('/api/quota/ext-acmeuse');
const all = [extensions, providers, read];
const enabled = (on: boolean, id = 'acmeuse') => ({ ...send('PUT', `/api/guests/${id}/enabled`, { enabled: on }), settle: 400 });
const out: Scene[] = [];
const add = (name: string, steps: Step[], one: Guest | Guest[] = guest(), more: { logins?: Json[] } = {}) => {
  const guests = Array.isArray(one) ? one : [one];
  const files = installed(...guests);
  for (const { id } of guests) { files[`ext/${id}/service/main.mjs`] = program; files[`ext/${id}/service/asked.txt`] = ''; }
  out.push(scene(`extension usage: ${name}`, [...guests.map((item) => ({ ...granted(item), settle: 400 })), ...steps, ...guests.map((item) => ({ ...dropped(item), settle: 400 }))], {
    files, core: credentials((more.logins ?? [acme]) as Parameters<typeof credentials>[0]), look: guests.map(({ id }) => `ext/${id}/service/asked.txt`),
    listen: { stream: '/api/openchamber/events', only: 'quota-providers' } }));
};
add('offered and read', all);
add('without its permission', all, guest({ data: good }, { grants: [] }));
add('turned off and on', [extensions, enabled(false), ...all, enabled(true), ...all]);
add('removed', [extensions, { ...send('DELETE', '/api/guests/acmeuse'), settle: 400 }, ...all]);
add('two of them', [extensions, providers, read, get('/api/quota/ext-beta'), enabled(false, 'beta'), extensions], [guest(), guest({ data: usage({}) }, { id: 'beta', name: 'Beta', providers: [] })], { logins: [] });
add('a service that is no usage', all, guest({ data: good }, { provides: ['tracker'], contributes: {} }));
add('not signed in', all, guest(), { logins: [] });
add('an inactive login', all, guest(), { logins: [key('acme', { type: 'key', key: 'invented-key' }, { active: false })] });
add('logins of its providers only', [providers, read], guest({ data: good }, { providers: ['acme', 'other', 'third'] }), { logins: [acme, key('secret', { type: 'key', key: 'invented-secret' }),
  key('other', { type: 'oauth', methodID: 'browser', access: 'invented-access', refresh: 'invented-refresh', expires: 1999999999000, metadata: { accountID: 'acc', enterpriseUrl: 'https://e.example.com', server: 's', orgID: 'org_1', odd: 'no' } }),
  key('third', { type: 'oauth', methodID: 'device', access: '', refresh: 'invented-refresh', expires: 0 })] });
add('every field', [read], guest({ data: usage({ a: { usedPercent: null }, b: { usedPercent: 130.5, windowSeconds: null, resetAt: null, valueLabel: null }, c: { ...week, creditsUsed: 0, value: { kind: 'requests', count: 7 } }, d: { usedPercent: 0, resetAt: 0, valueLabel: '', value: { kind: 'spend', spent: 1.5, limit: null } }, e: { usedPercent: 12.25, value: { kind: 'spend', spent: 1.5, limit: 20 } } },
  { planLabel: 'Big', error: 'Partly old' }, { models: { 'm-1': { windows: { day: { usedPercent: 3 } } }, 'm-2': { windows: {} } } }) }));
add('nothing to show', [read], guest({ data: { ok: false, configured: false, error: 'Sign in again', usage: null, planLabel: null } }));
add('a service that refuses', [read], guest({ error: { message: 'The plan ended', code: 'GONE', status: 410 } }));
for (const [name, rule] of Object.entries<Rule>({ 'not JSON': { raw: 'words' }, 'status 500': { raw: { ok: true, data: good }, status: 500 }, 'not an envelope': { raw: { fine: true } }, 'an envelope with more': { raw: { ok: true, data: good, more: 1 } },
  'an odd error': { error: { message: '' } }, 'an odd error code': { error: { message: 'No', code: 'lower' } }, 'no usage field': { data: { ok: true, configured: true } }, 'an unknown field': { data: usage({}, { more: 1 }) }, 'a negative share': { data: usage({ a: { usedPercent: -1 } }) },
  'a window without share': { data: usage({ a: { windowSeconds: 5 } }) }, 'half a second': { data: usage({ a: { usedPercent: 1, windowSeconds: 1.5 } }) }, 'a zero window': { data: usage({ a: { usedPercent: 1, windowSeconds: 0 } }) }, 'an odd value': { data: usage({ a: { usedPercent: 1, value: { kind: 'spend', spent: 1, limit: 0 } } }) },
  'a reserved name': { raw: '{"ok":true,"data":{"ok":true,"configured":true,"usage":{"windows":{"constructor":{"usedPercent":1}}}}}' }, 'a long name': { data: usage({ ['n'.repeat(129)]: { usedPercent: 1 } }) }, 'a long label': { data: usage({}, { planLabel: 'p'.repeat(129) }) },
  'too many windows': { data: usage(Object.fromEntries(Array.from({ length: 33 }, (_, i) => [`w${i}`, { usedPercent: 1 }]))) }, 'too many models': { data: usage({}, {}, { models: Object.fromEntries(Array.from({ length: 65 }, (_, i) => [`m${i}`, { windows: {} }])) }) }, 'a list for windows': { raw: { ok: true, data: { ok: true, configured: true, usage: { windows: [] } } } } }))
  add(`answered ${name}`, [read], guest(rule));
add('a service too large', [read], guest({ raw: 'x'.repeat(1_000_001) }));
export default out;
