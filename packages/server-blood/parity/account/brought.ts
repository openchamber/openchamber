// One computer brings another one into the account of its person: it asks there first, signs it in,
// lets it into the encrypted storage and then finds it among the machines of the account.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Json } from '../model.ts';
import { PASSWORD } from '../fixtures.ts';
import type { Machine, Play } from './play.ts';

const NODES = '/api/openchamber/nodes';
const OWN = '/api/openchamber/node';
const CONSENT = `${OWN}/account-consent`;
const ACCESS = `${OWN}/machine-access`;
type Job = { state?: string; awaitingConsent?: boolean; awaitingMatch?: boolean; signIn?: { userCode: string } | null } | null;
const nodeOf = async (play: Play) => ((await play.send(play.a, 'GET', NODES)).body?.nodes?.[0]?.id ?? 'aaaaaaaaaaaa') as string;
const job = async (play: Play, step: string, id: string, fits: (job: Job) => boolean) => play.until(step, play.a, `${NODES}/${id}/account`, (body) => fits(body?.job ?? null), 20);
const asked = async (play: Play) => { const reply = await play.until('', play.b, CONSENT, (body) => JSON.stringify(body).includes('"id"'), 15); return /"id":"([^"]+)"/.exec(JSON.stringify(reply.body))?.[1] ?? 'none'; };
// A computer paired before its way of signing in was written down. Such a one has to ask the person there.
const long = async (play: Play) => {
  const file = path.join(play.b.server.dir, 'data/remote-clients.json');
  const saved = JSON.parse(readFileSync(file, 'utf8')) as { clients: { authMethod?: string | null }[] };
  for (const client of saved.clients) client.authMethod = null;
  writeFileSync(file, JSON.stringify(saved, null, 2));
};
const keys = new WeakMap<Play, { hub: string; phone: string }>();
const key = async (play: Play, at: Machine, label: string, more: { [name: string]: Json } = {}) => (await play.send(at, 'POST', '/api/client-auth/clients', { body: { label, ...more } })).body?.token as string;

export const brought: { [scene: string]: (play: Play) => Promise<void> } = {
  'nobody signed in': async (play) => {
    await play.ask('machines of no account', play.a, 'GET', `${NODES}/account-machines`);
    const added = await play.send(play.a, 'POST', NODES, { body: { method: 'password', url: play.b.server.url, password: PASSWORD } });
    play.note('added', added.status);
    const id = await nodeOf(play);
    await play.ask('no job', play.a, 'GET', `${NODES}/${id}/account`);
    await play.ask('nothing to cancel', play.a, 'DELETE', `${NODES}/${id}/account`);
    await play.ask('no numbers to confirm', play.a, 'POST', `${NODES}/${id}/account/match-seen`);
    await play.ask('unknown machine', play.a, 'POST', `${NODES}/bbbbbbbbbbbb/account`);
    await play.ask('nobody asks', play.b, 'GET', CONSENT);
    await play.ask('access', play.b, 'GET', ACCESS);
    for (const body of [{}, { allowAccountHubs: 'yes' }, { allowAccountHubs: false }, { allowAccountHubs: true }] as Json[]) await play.ask(`access ${JSON.stringify(body)}`, play.b, 'PUT', ACCESS, { body });
    play.file('access', play.b, 'machine-work/machine-access.json');
    const hub = await key(play, play.b, 'Hub', { clientKind: 'hub', hubServerId: 'H'.repeat(43) });
    await play.ask('asks with a fresh key', play.b, 'POST', `${CONSENT}/request`, { who: hub, body: { email: 'sam@example.com' } });
    keys.set(play, { hub, phone: await key(play, play.b, 'Phone') });
    await long(play);
  },
  'a computer that asks by itself': async (play) => {
    const { hub = '', phone = '' } = keys.get(play) ?? {};
    for (const [name, who] of [['hub', hub], ['phone', phone], ['owner', 'owner'], ['nobody', 'none']] as const) {
      await play.ask(`${name}: asks`, play.b, 'POST', `${CONSENT}/request`, { who, body: { email: 'sam@example.com' } });
      await play.ask(`${name}: asks again`, play.b, 'POST', `${CONSENT}/request`, { who, body: { email: null } });
      await play.ask(`${name}: asks badly`, play.b, 'POST', `${CONSENT}/request`, { who, body: { email: '' } });
      await play.ask(`${name}: looks`, play.b, 'GET', `${CONSENT}/request`, { who });
      await play.ask(`${name}: list`, play.b, 'GET', CONSENT, { who });
      await play.ask(`${name}: answers`, play.b, 'POST', `${CONSENT}/unknown`, { who, body: { allow: true } });
      await play.ask(`${name}: signs in`, play.b, 'GET', '/status', { who });
      await play.ask(`${name}: access`, play.b, 'GET', ACCESS, { who });
      await play.ask(`${name}: closes access`, play.b, 'PUT', ACCESS, { who, body: { allowAccountHubs: true } });
      await play.ask(`${name}: claims`, play.b, 'POST', `${OWN}/account-enrolment-claim`, { who, body: { accountId: 'acc_first', nonce: 'A'.repeat(43) } });
      await play.ask(`${name}: takes it back`, play.b, 'DELETE', `${CONSENT}/request`, { who });
    }
    await play.ask('list after', play.b, 'GET', CONSENT);
    await play.told('asked', play.b, /account-consent/);
  },
  'declined there': async (play) => {
    await play.signIn(play.a);
    await play.setUp(play.a);
    const id = await nodeOf(play);
    await play.send(play.a, 'POST', `${NODES}/${id}/account`);
    await job(play, 'waits for an answer', id, (one) => one?.awaitingConsent === true || one?.state !== 'running');
    const ask = await asked(play);
    await play.ask('asked there', play.b, 'GET', CONSENT);
    await play.ask('not an answer', play.b, 'POST', `${CONSENT}/${ask}`, { body: {} });
    await play.ask('declined', play.b, 'POST', `${CONSENT}/${ask}`, { body: { allow: false } });
    await play.ask('answered again', play.b, 'POST', `${CONSENT}/${ask}`, { body: { allow: true } });
    await job(play, 'ended', id, (one) => one?.state !== 'running');
    await play.ask('nobody asks any more', play.b, 'GET', CONSENT);
  },
  'taken back here': async (play) => {
    const id = await nodeOf(play);
    await play.send(play.a, 'POST', `${NODES}/${id}/account`);
    await asked(play);
    await play.ask('started twice', play.a, 'POST', `${NODES}/${id}/account`);
    await play.ask('cancelled', play.a, 'DELETE', `${NODES}/${id}/account`);
    await job(play, 'ended', id, (one) => one?.state !== 'running');
    await play.until('gone there too', play.b, CONSENT, (body) => !JSON.stringify(body).includes('"id"'), 10);
  },
  'brought into the account': async (play) => {
    const id = await nodeOf(play);
    await play.ask('machines before', play.a, 'GET', `${NODES}/account-machines`);
    await play.send(play.a, 'POST', `${NODES}/${id}/account`);
    await play.ask('allowed', play.b, 'POST', `${CONSENT}/${await asked(play)}`, { body: { allow: true } });
    const shown = await job(play, 'sign in there', id, (one) => Boolean(one?.signIn) || one?.state !== 'running');
    play.service.answer(shown.body?.job?.signIn?.userCode, 'acc_first');
    const waits = await job(play, '', id, (one) => one?.awaitingMatch === true || one?.state !== 'running');
    play.note('numbers to confirm', waits.body?.job?.awaitingMatch ?? null);
    if (waits.body?.job?.awaitingMatch) await play.ask('confirmed', play.a, 'POST', `${NODES}/${id}/account/match-seen`);
    await job(play, 'done', id, (one) => one?.state !== 'running');
    await play.keysAre(play.b, 'ready');
    await play.ask('keys there', play.b, 'GET', '/keys');
    await play.ask('cancelled too late', play.a, 'DELETE', `${NODES}/${id}/account`);
  },
  'machines of the account': async (play) => {
    const there = play.b.server.serverId;
    await play.until('both', play.a, `${NODES}/account-machines`, (body) => JSON.stringify(body).includes(there), 30);
    for (const [name, target] of [['this one', play.a.server.serverId], ['the other one', there], ['unknown', 'A'.repeat(43)], ['bad name', 'a.b']] as const) await play.ask(`connect ${name}`, play.a, 'POST', `${NODES}/account-machines/${encodeURIComponent(target)}/connect`);
    await play.ask('remove it', play.a, 'DELETE', `${NODES}/${await nodeOf(play)}`);
    // The old server keeps what it knew about its machines for two seconds.
    await Bun.sleep(2500);
    play.file('removed', play.a, 'nodes/nodes.json');
    await play.ask('connect after it was removed', play.a, 'POST', `${NODES}/account-machines/${there}/connect`);
    // The other computer tells the service once its relay is open. Which reads of the keys a check takes is left
    // to each server.
    const device = (play.read(play.b, 'openchamber-account.json')?.accounts ?? [])[0]?.deviceId as string;
    play.note('its relay was told', await play.wait(() => play.service.beat(device)?.endpoints?.relay === true, 10));
    play.passed('connect after it was removed', (item) => !/sync|keys/.test(item.path));
    await play.until('connected again', play.a, `${NODES}/account-machines`, (body) => JSON.stringify(body).includes(there), 10);
    play.service.fail(/GET \/v1\/instances/, { status: 503 });
    await play.ask('the service is away', play.a, 'GET', `${NODES}/account-machines`);
    play.service.heal();
  },
  // Nobody brings it here: it signs in by itself, and the computer it is paired with vouches for it.
  'a paired computer that signs in by itself': async (play) => {
    const device = (play.read(play.b, 'openchamber-account.json')?.accounts ?? [])[0]?.deviceId as string;
    // Removed while it can still be reached: a computer that is away holds the answer until the relay gives up.
    await play.send(play.a, 'DELETE', `${NODES}/${await nodeOf(play)}`);
    await play.send(play.b, 'POST', '/accounts/acc_first/sign-out', { body: {} });
    const added = await play.send(play.a, 'POST', NODES, { body: { method: 'password', url: play.b.server.url, password: PASSWORD } });
    play.note('added', added.status);
    await play.ask('allowed for good', play.b, 'PUT', ACCESS, { body: { allowAccountHubs: true } });
    const own = await play.signIn(play.b);
    play.note('a new device', own !== device);
    await play.keysAre(play.b, 'needs-enrolment');
    await play.ask('asks for the keys', play.b, 'POST', '/accounts/acc_first/keys/enrol');
    await play.keysAre(play.b, 'ready');
    await play.ask('let in', play.b, 'GET', '/keys');
    await play.ask('nobody waits', play.a, 'GET', '/keys');
  },
};
