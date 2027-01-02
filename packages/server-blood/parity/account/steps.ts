import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Machine, Play } from './play.ts';
import type { Phone } from './core.ts';

export type Scene = (play: Play) => Promise<void>;
export type Chain = { [name: string]: Scene };
export const ACCOUNT = '/accounts/acc_first';
export const settle = (ms = 1500) => Bun.sleep(ms);
export const data = (at: Machine, name: string) => path.join(at.server.dir, 'data', name);
export const mine = (body: any, account = 'acc_first') => body?.accounts?.find((item: any) => item.accountId === account);
export const store = (play: Play, step: string, at: Machine) => { play.file(step, at, 'openchamber-account.json'); play.file(step, at, 'account-keys.json'); };
export const client = async (play: Play, at: Machine, body: any) => (await play.send(at, 'POST', '/api/client-auth/clients', { body })).body?.token ?? 'none';
export const all: [string, string, any?][] = [
  ['GET', '/status'], ['POST', '/refresh', {}], ['POST', '/sign-in', {}], ['DELETE', '/sign-in'], ['GET', '/keys'], ['POST', '/keys/refresh', {}], ['GET', '/sign-ins'],
  ['GET', `${ACCOUNT}/avatar`], ['GET', `${ACCOUNT}/machines`], ['POST', `${ACCOUNT}/connect-grant`, { instanceId: 'inst_0001', machineDeviceId: 'device-invented-0001' }], ['POST', '/wake', { instanceId: 'inst_0001' }],
  ['POST', `${ACCOUNT}/sign-out`, {}], ['POST', `${ACCOUNT}/keys/setup`, {}], ['POST', `${ACCOUNT}/keys/new-kit`, {}], ['GET', `${ACCOUNT}/keys/draft`], ['DELETE', `${ACCOUNT}/keys/draft`],
  ['POST', `${ACCOUNT}/keys/draft/confirm`, { check: 'AAAA' }], ['POST', `${ACCOUNT}/keys/enrol`, {}], ['DELETE', `${ACCOUNT}/keys/enrol`], ['POST', `${ACCOUNT}/keys/enrol/match-seen`, {}],
  ['POST', `${ACCOUNT}/keys/invitation`, {}], ['DELETE', `${ACCOUNT}/keys/invitation`], ['POST', `${ACCOUNT}/keys/restore`, { kit: 'nonsense' }], ['POST', `${ACCOUNT}/keys/rejoin`, {}],
  ['POST', `${ACCOUNT}/keys/enrolments/one/approve`, { code: 'AAAA-AAAA-AAAA' }], ['POST', `${ACCOUNT}/keys/enrolments/one/check`, { code: 'AAAA-AAAA-AAAA' }], ['POST', `${ACCOUNT}/keys/enrolments/one/match`, {}],
  ['POST', `${ACCOUNT}/keys/enrolments/one/match/confirm`, { code: '123456' }], ['POST', `${ACCOUNT}/keys/enrolments/one/deny`, {}],
  ['GET', '/sync/status'], ['PUT', '/sync/kinds', { snippets: true }], ['POST', '/sync/first-sync', { choice: 'local' }], ['POST', '/sync/resolve', { namespace: 'snippets', key: 'x', token: 'y' }],
  ['POST', '/sync/retire', { namespace: 'snippets', retired: true }], ['POST', '/sync/confirm-deletes', { namespace: 'snippets', token: 'x' }], ['GET', '/sync/conflict?namespace=snippets&key=x'],
  ['GET', '/sync/plan-conflict?key=x'], ['POST', '/sync/plan-resolve', { key: 'x', token: 'y', local: 'z', text: 'w' }], ['POST', '/sync/now', {}], ['POST', '/sync/export', { includeSecrets: false }],
];
export const snippets = (at: Machine) => path.join(at.server.dir, 'home/.config/opencode/snippet');
export const seed = (at: Machine, files: { [name: string]: string }) => { for (const [name, text] of Object.entries(files)) { const file = path.join(at.server.dir, 'home/.config/opencode', name); mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(file, text); } };
export const synced = (play: Play, at: Machine, seconds = 30) => play.until('', at, '/sync/status', (body) => body.configured && body.status.state === 'idle' && Object.values(body.status.namespaces).every((item: any) => item.lastSyncedAt !== null || ['disabled', 'retired', 'needs-choice', 'blocked-by-policy'].includes(item.state)), seconds);
export const board = (play: Play, step: string, at: Machine) => play.ask(step, at, 'GET', '/sync/status', {}, (body) => !body?.configured
  || body.status.state !== 'syncing' && Object.values(body.status.namespaces).every((item: any) => item.state !== 'syncing'));
export const held = async (play: Play, step: string, phone: Phone, named = true) => {
  const out = new Map<string, any[]>();
  for (const name of [...play.service.keysOf('acc_first').spaces.keys()].sort()) out.set(name, (await play.core.items(play.service, phone, name)).map((item: any) =>
    (item?.body?.objects ? { ...item, body: { ...item.body, objects: Object.values(item.body.objects).map(([q]: any) => q).sort() } } : item)));
  if (!named) for (const item of [...out.values()].flat()) if (Object(item) === item) delete item.device;
  play.note(`${step}: what the account holds`, Object.fromEntries(out));
};
export const text = (file: string) => { try { return readFileSync(file, 'utf8'); } catch { return '<missing>'; } };
