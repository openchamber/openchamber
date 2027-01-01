// An extension whose service answers from a table, so that both servers hear the same. It asks its
// host for one request first and puts there what it was asked itself: the stand-in writes that down.
import type { Json, Scene } from './build.ts';

const program = `
import http from 'node:http';
import fs from 'node:fs';
const table = JSON.parse(fs.readFileSync(new URL('./answers.json', import.meta.url), 'utf8'));
const base = process.env.OPENCHAMBER_HOST_CALLBACK_URL;
http.createServer(async (req, res) => {
  const parts = [];
  for await (const part of req) parts.push(part);
  const end = (status, value) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(typeof value === 'string' ? value : JSON.stringify(value)); };
  const at = new URL(req.url, 'http://127.0.0.1').pathname;
  if (at === '/health') return end(200, { ok: true });
  let ask; try { ask = JSON.parse(Buffer.concat(parts).toString()); } catch { return end(400, { error: 'body' }); }
  const rule = table[ask.method] ?? { data: {} };
  const { handle, ...session } = ask.session ?? {};
  let heard = { status: 0 };
  if (!rule.still && handle) {
    const saw = JSON.stringify({ v: ask.v, method: ask.method, provider: ask.provider, session, input: ask.input }).slice(0, 2000);
    const answer = await fetch(base + at + '/outbound', { method: 'POST', headers: { authorization: 'Bearer ' + handle, 'content-type': 'application/json' },
      body: JSON.stringify({ method: rule.verb ?? 'GET', path: rule.path ?? '/seen', query: { saw }, ...(rule.verb ? { body: '{"a":1}' } : {}), ...rule.more }) });
    const told = await answer.json();
    heard = answer.ok ? { status: told.status, headers: told.headers } : { status: 0, refused: told.error.code };
  }
  if (rule.raw !== undefined) return end(rule.status ?? 200, rule.raw);
  if (heard.refused) return end(200, { ok: false, error: { message: 'Refused: ' + heard.refused, code: heard.refused, status: 502 } });
  if (heard.status >= 400) return end(200, { ok: false, error: { message: 'The server said ' + heard.status, code: 'HTTP_' + heard.status, status: heard.status } });
  end(200, rule.error ? { ok: false, error: rule.error } : { ok: true, data: rule.data, ...(rule.health ? { health: rule.health } : {}) });
}).listen(Number(process.env.OPENCHAMBER_SERVICE_PORT), '127.0.0.1');
`;
export type Rule = { data?: Json; error?: Json; raw?: Json; status?: number; still?: boolean; verb?: string; path?: string; more?: Json; health?: Json };
export type Guest = { id: string; name?: string; provides: string[]; contributes: Record<string, Json>; rules: Record<string, Rule>; off?: boolean; grants?: string[] };
// The old server takes the service of an extension into use when its permission is given, not when a file says so.
export const granted = (one: Guest) => ({ method: 'PUT', target: `/api/guests/${one.id}/capabilities`, body: { granted: one.grants ?? ['service'], urlSchemes: [] } });
// Ends the service too, so the next scene starts one with its own answers.
export const dropped = (one: Guest) => ({ method: 'PUT', target: `/api/guests/${one.id}/enabled`, body: { enabled: false }, settle: 400 });
export const installed = (...guests: Guest[]): NonNullable<Scene['files']> => {
  const store: Record<string, any> = { paths: [], installedIds: {}, sources: {}, capabilityGrants: {}, storageIds: {} };
  const out: NonNullable<Scene['files']> = {};
  for (const one of guests) {
    const root = `ext/${one.id}`, at = `/p/${root}`;
    store.paths.push(at); store.installedIds[at] = one.id; store.sources[at] = 'zip'; store.capabilityGrants[one.id] = one.grants ?? ['service'];
    store.storageIds[one.id] = `00000000-0000-4000-8000-${Buffer.from(one.id).toString('hex').slice(0, 12).padStart(12, '0')}`;
    if (one.off) (store.disabledGuests ??= {})[one.id] = true;
    out[`${root}/package.json`] = JSON.stringify({ name: `@acme/${one.id}`, version: '1.0.0', type: 'module', openchamber: { apiVersion: 1, contributes: {
      panel: { id: one.id, name: one.name ?? one.id, icon: 'icon.svg', entry: 'index.html' }, service: { entry: 'service/main.mjs', runtime: 'host', provides: one.provides }, ...one.contributes } } });
    out[`${root}/icon.svg`] = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path d="M1 1h14v14H1z"/></svg>\n';
    out[`${root}/index.html`] = '<!doctype html><title>Panel</title>\n';
    out[`${root}/service/main.mjs`] = program;
    out[`${root}/service/answers.json`] = JSON.stringify(one.rules);
  }
  return { ...out, 'data/extensions.json': store as Json, 'data/tracker-accounts.json': null, 'data/tracker-account-health.json': null, 'data/tracker-accounts.json.v1.json': null };
};
