// Every address of the group, for the owner, a paired device, another computer and a stranger, with
// values it takes and values it refuses. Scenes show what the addresses do, this shows who they answer.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Json } from '../model.ts';
import type { Play } from './play.ts';

type Body = { [field: string]: Json };
const ids = { directory: '/p/project', missing: 'bbbbbbbbbbbb', uuid: '00000000-0000-4000-8000-000000000000', key: 'A'.repeat(43) };
// What each address takes. A body with every field left out or of a wrong kind follows from it.
const bodies: { [address: string]: Body[] } = {
  'POST node/account-consent/{}': [{ allow: true }], 'POST node/account-consent/request': [{ email: 'a@example.com' }, { email: null }],
  'POST node/account-enrolment-claim': [{ accountId: ids.uuid, nonce: ids.key }], 'PUT node/machine-access': [{ allowAccountHubs: true }, { allowAccountHubs: false }],
  'POST node/projects/register': [{ directory: '/p/project', label: 'Lab' }, { directory: '/p/none' }, { directory: 'relative' }],
  'POST node/secret/answer': [{ sessionId: 'ses_a', callId: 'call_a', sealed: 'x' }], 'POST node/secret/forget-saved': [{ sessionId: 'ses_a', callId: 'call_a', env: 'TOKEN' }],
  'POST node/session-move/v3': [{ action: 'start' }], 'POST nodes': [{ method: 'password', url: 'http://127.0.0.1:9', password: 'x' }, { method: 'pairing', link: 'openchamber://x' }, { method: 'ssh', destination: '-bad', port: 22 }],
  'PATCH nodes/{}': [{ name: 'Renamed' }, { icon: 'laptop' }, { slots: 3 }, { agents: true }, { slots: 65 }], 'POST nodes/{}/guests/{}/call': [{ method: 'get', params: {} }],
  'PUT nodes/{}/guests/{}/chat-permission': [{ allowed: true, storageId: 'a' }, { allowed: null }], 'POST nodes/{}/guests/{}/file': [{ path: 'a.txt', name: 'a.txt' }], 'POST nodes/{}/guests/{}/generate': [{ prompt: 'x' }],
  'POST nodes/{}/guests/{}/start-session': [{ directory: '/p/project', prompt: 'x' }], 'POST nodes/{}/projects/send': [{ directory: '/p/project', files: [], target: { kind: 'clone' } }, { directory: '/p/none', files: [], target: { kind: 'existing', directory: '/p/project' } }],
  'PUT nodes/{}/satellite': [{ directory: '/p/none', files: [] }], 'POST nodes/{}/secret/answer': [{ sessionId: 'ses_a', callId: 'call_a', sealed: 'x' }, { sessionId: 'ses_a', callId: 'call_a', value: 'x' }], 'POST nodes/{}/secret/forget-saved': [{ sessionId: 'ses_a', callId: 'call_a', env: 'TOKEN' }],
  'POST nodes/{}/sessions/{}/move': [{ projectDirectory: '/p/project', push: false }], 'POST nodes/auto': [{ directory: '/p/project', model: null }, { directory: '/p/none' }], 'POST nodes/auto/confirm': [{ directory: '/p/project', selected: { id: 'local', directory: '/p/project' } }],
  'POST nodes/link': [{}, { id: ids.missing }], 'POST nodes/preview-listeners': [{ directory: '/p/project', port: 9 }], 'POST relay/enable': [{ relayUrl: 'not a url' }, { relayUrl: 5 }], 'POST sessions/{}/tool-plan': [{ grant: ids.uuid }],
  'POST spaces': [{ projectDirectory: '/p/none', name: 'x' }], 'POST spaces/{}/apply': [{ as: 'branch', branch: 'x' }], 'POST spaces/{}/grants': [{ kind: 'model', provider: 'stub', upstream: 'https://api.example.com', secret: { kind: 'typed', value: 'x' } }],
  'POST spaces/{}/network/domains': [{ domain: 'example.com' }], 'POST spaces/{}/setup': [{ commands: ['true'] }], 'PUT spaces/{}/task-title': [{ title: 'x' }], 'PUT spaces/idle-stop': [{ enabled: true, hours: 4 }, { enabled: true, hours: 169 }], 'PUT spaces/machine': [{ machine: '' }, { machine: '-x' }],
  'POST spaces/places/local/setup': [{ action: 'invented' }], 'PUT spaces/switch': [{ enabled: false }],
};
const queries: { [address: string]: string[] } = { 'GET nodes': ['?reported=1'], 'GET nodes/{}/projects/match': ['?directory=%2Fp%2Fproject', '?directory=%2Fp%2Fnone'], 'DELETE nodes/{}/satellite': ['?identity=missing'],
  'GET nodes/{}/secret/fields': ['?sessionId=ses_a&callId=call_a', '?sessionId=a%3Ab&callId=x'], 'GET node/secret/fields': ['?sessionId=ses_a&callId=call_a', '?sessionId=a%3Ab&callId=x'], 'GET nodes/{}/sessions/{}/move': ['?source=local', '?source=bbbbbbbbbbbb', '?source=odd'],
  'GET nodes/carry-candidates': ['?directory=%2Fp%2Fproject', '?directory=%2Fp%2Fnone'], 'GET spaces/custom-providers': ['?directory=%2Fp%2Fproject'], 'GET spaces/catalog-providers': ['?directory=%2Fp%2Fproject'], 'DELETE spaces/{}': ['?unsavedChats=delete'] };
// A machine list that is being looked at changes by itself, and a new identity ends the stand.
const last = ['DELETE nodes/{}', 'POST relay/reset-identity'];

export const addresses = readFileSync(path.join(import.meta.dir, '../../lab/routes/old-server.tsv'), 'utf8').split('\n').filter((line) => line.startsWith('13 '))
  .map((line) => { const [, method = '', address = ''] = line.split('\t'); return { method, address, key: `${method} ${address.replace('/api/openchamber/', '')}` }; }).filter((route) => route.method !== 'WS');

const variants = (good: Body): [string, Json][] => [['', good], ...Object.keys(good).flatMap((name): [string, Json][] => [[` without ${name}`, Object.fromEntries(Object.entries(good).filter(([key]) => key !== name))], [` ${name} 7`, { ...good, [name]: 7 }], [` ${name} empty`, { ...good, [name]: '' }]])];

export const sweep = async (play: Play, node: string) => {
  const key = async (body: Json) => String((await play.send(play.hub, 'POST', '/api/client-auth/clients', { body })).body.token);
  // A hub of its own: an earlier scene takes the access of the second computer away for good.
  const device = await key({ label: 'Phone' }); const other = await key({ label: 'Hub', clientKind: 'hub', hubServerId: 'InventedHub'.padEnd(43, 'A') });
  if (other === 'undefined') throw new Error('the other machine got no key');
  const fill = (address: string, first: string) => { let n = 0; return address.replace(/\{\}/g, () => (n++ === 0 ? first : 'ses_invented0000001')); };
  const one = async (who: string, token: string, route: (typeof addresses)[number], target: string, name: string, body?: Json, raw?: string) => {
    const reply = await play.send(play.hub, route.method, target, { who: token, ...(raw === undefined ? {} : { raw }), ...(body === undefined ? {} : { body }) }).catch((error) => ({ status: 0, headers: {}, body: String(error) }));
    if (route.key === 'POST relay/reset-identity' && typeof (reply.body as Body)?.serverId === 'string') reply.body = { ...(reply.body as Body), serverId: '<a new id>' };
    play.note(`${route.key} ${who} ${name}`, { status: reply.status, headers: { 'content-type': (reply.headers as Body)['content-type'] ?? '', 'cache-control': (reply.headers as Body)['cache-control'] ?? '' }, body: reply.body });
  };
  for (const route of [...addresses.filter((item) => !last.includes(item.key)), ...addresses.filter((item) => last.includes(item.key))]) {
    const own = route.address.includes('/nodes/') ? node : route.address.includes('/places/') ? 'docker' : ids.missing;
    const given = bodies[route.key] ?? [];
    const plain = /GET|DELETE/.test(route.method) ? undefined : given[0] ?? {};
    for (const [who, token] of [['stranger', 'none'], ['other machine', other], ['device', device], ['owner', 'owner']] as const) await one(who, token, route, fill(route.address, own), 'asks', plain);
    if (route.address.includes('{}')) for (const id of [ids.missing, 'NOT an id']) await one('owner', 'owner', route, fill(route.address, encodeURIComponent(id)), `id ${id}`, plain);
    for (const query of queries[route.key] ?? []) await one('owner', 'owner', route, fill(route.address, own) + query, query, plain);
    if (!/GET|DELETE/.test(route.method)) for (const [name, raw] of [['broken', '{"a":'], ['text', '"text"'], ['list', '[1]'], ['nothing', '']] as const) await one('owner', 'owner', route, fill(route.address, own), `body ${name}`, undefined, raw);
    for (const [n, good] of given.entries()) for (const [name, body] of variants(good)) if (n > 0 || name) await one('owner', 'owner', route, fill(route.address, own), `body ${n + 1}${name}`, body);
  }
};
