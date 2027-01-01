// What people do with another computer. Every scene leaves the hub without machines.
import type { Play } from './play.ts';
import { password } from './play.ts';

const NODES = '/api/openchamber/nodes';
export type Scene = (play: Play) => Promise<void>;
const nodeOf = (reply: { body: any }): string => reply.body?.node?.id ?? 'aaaaaaaaaaaa';
const remove = async (play: Play, id: string) => { await play.ask('remove', play.hub, 'DELETE', `${NODES}/${id}`); play.file('removed', play.hub, 'nodes/nodes.json'); play.file('removed', play.hub, 'nodes/credentials.json'); play.file('removed on the machine', play.peer, 'remote-clients.json'); };
// Streams and reads that start after an answer.
const settle = () => Bun.sleep(3000);
const online = (id: string) => (body: any) => body?.nodes?.find((node: any) => node.id === id)?.reach === 'online' && body.nodes.find((node: any) => node.id === id).projects !== null;
const invite = async (play: Play, { direct = true, relay = false }) => {
  const made = await play.send(play.peer, 'POST', '/api/client-auth/pairing/sessions', { body: { label: 'Invented invitation', allowedClientKinds: ['hub'], includeRelay: relay, includeDirect: true, serverUrl: play.peer.url } });
  const body = made.body;
  const candidates = [...(direct ? [{ type: 'lan', url: play.door.url, priority: 10 }] : []), ...(body.server?.candidates ?? []).filter((item: any) => item.type === 'relay' && relay)];
  const payload = { v: 2, serverId: body.server?.serverId, pairingId: body.pairing?.id, secret: body.pairing?.secret, label: 'Invented machine', expiresAt: body.pairing?.expiresAt, candidates };
  return { made: body, payload, link: `openchamber://connect?v=2&p=${Buffer.from(JSON.stringify(payload)).toString('base64url')}` };
};

export const scenes: { [name: string]: Scene } = {
  'status of this computer': async (play) => {
    await play.until('owner', play.hub, '/api/openchamber/node/status', (body) => Boolean(body?.icon));
    await play.ask('no machines', play.hub, 'GET', NODES);
    const made = await play.send(play.hub, 'POST', '/api/client-auth/clients', { body: { label: 'Other', clientKind: 'hub', hubServerId: play.peer.serverId } });
    await play.ask('another computer', play.hub, 'GET', '/api/openchamber/node/status', { who: made.body.token });
    await play.ask('its projects', play.hub, 'GET', '/api/openchamber/node/projects', { who: made.body.token });
    await play.send(play.hub, 'DELETE', `/api/client-auth/clients/${made.body.client?.id}`);
  },
  'add with a password': async (play) => {
    const added = await play.ask('add', play.hub, 'POST', NODES, { body: { method: 'password', url: play.door.url, password } });
    const id = nodeOf(added);
    await play.until('list', play.hub, NODES, online(id));
    await settle();
    play.passed('added');
    play.file('added', play.hub, 'nodes/nodes.json');
    play.file('added', play.hub, 'nodes/credentials.json');
    play.file('added', play.peer, 'remote-clients.json');
    await play.ask('add again', play.hub, 'POST', NODES, { body: { method: 'password', url: play.door.url, password } });
    await play.ask('rename', play.hub, 'PATCH', `${NODES}/${id}`, { body: { name: 'Renamed', auto: false, agents: false } });
    await play.ask('slots', play.hub, 'PATCH', `${NODES}/${id}`, { body: { slots: 3 } });
    await play.ask('icon', play.hub, 'PATCH', `${NODES}/${id}`, { body: { icon: 'laptop' } });
    await play.until('changed list', play.hub, NODES, (body) => online(id)(body) && body.nodes.find((node: any) => node.id === id).last?.icon === 'laptop');
    await settle();
    await play.ask('retry', play.hub, 'POST', `${NODES}/${id}/retry`);
    await play.ask('link', play.hub, 'POST', `${NODES}/link`, { body: { id } });
    await remove(play, id);
    play.passed('the rest');
  },
  'refusals when adding': async (play) => {
    const add = (step: string, body: any) => play.ask(step, play.hub, 'POST', NODES, { body });
    await add('wrong password', { method: 'password', url: play.door.url, password: 'wrong-invented' });
    await add('no password', { method: 'password', url: play.door.url });
    await add('itself', { method: 'password', url: play.hub.url, password });
    await add('public http', { method: 'password', url: 'http://203.0.113.9:3000', password });
    await add('ftp', { method: 'password', url: 'ftp://127.0.0.1', password });
    await add('no address', { method: 'password', url: 'nothing', password });
    await add('bad link', { method: 'pairing', link: 'openchamber://connect?v=2&p=bm9wZQ' });
    await add('bad destination', { method: 'ssh', destination: '-oProxyCommand=x', port: 3000 });
    await add('bad command', { method: 'ssh', destination: 'box', port: 3000, command: 'a;b' });
    await add('ssh that fails', { method: 'ssh', destination: 'me@box:2222', port: 3000 });
    play.calls('ssh that fails', play.hub, 'ssh');
    await add('unknown method', { method: 'telepathy' });
    for (const mode of ['closed', 'not openchamber', 'refusing'] as const) { play.door.set(mode); await add(mode, { method: 'password', url: play.door.url, password }); }
    play.door.set('open');
    await play.ask('unknown machine', play.hub, 'PATCH', `${NODES}/aaaaaaaaaaaa`, { body: { name: 'x' } });
    await play.ask('unknown retry', play.hub, 'POST', `${NODES}/aaaaaaaaaaaa/retry`);
    await play.ask('unknown remove', play.hub, 'DELETE', `${NODES}/aaaaaaaaaaaa`);
    await play.ask('empty link', play.hub, 'POST', `${NODES}/link`, { body: {} });
    play.file('after refusals', play.hub, 'nodes/nodes.json');
    play.passed('refusals');
  },
  'pair by a link': async (play) => {
    const { link, made } = await invite(play, {});
    play.note('invitation', made);
    const added = await play.ask('add', play.hub, 'POST', NODES, { body: { method: 'pairing', link } });
    const id = nodeOf(added);
    await play.ask('used link', play.hub, 'POST', NODES, { body: { method: 'pairing', link } });
    await play.until('list', play.hub, NODES, online(id));
    await settle();
    play.passed('paired');
    play.file('paired', play.hub, 'nodes/nodes.json');
    await remove(play, id);
  },
  'a machine that goes away': async (play) => {
    const id = nodeOf(await play.send(play.hub, 'POST', NODES, { body: { method: 'password', url: play.door.url, password } }));
    await play.until('online', play.hub, NODES, online(id));
    for (const mode of ['closed', 'other server', 'old server', 'refusing'] as const) {
      play.door.set(mode);
      await Bun.sleep(2100);
      await play.ask(`retry ${mode}`, play.hub, 'POST', `${NODES}/${id}/retry`);
      await play.ask(`list ${mode}`, play.hub, 'GET', NODES);
    }
    play.door.set('open');
    await Bun.sleep(2100);
    await play.ask('retry open', play.hub, 'POST', `${NODES}/${id}/retry`);
    await play.until('back', play.hub, NODES, online(id));
    await settle();
    play.passed('away', (item) => item.path !== '/health');
    await remove(play, id);
  },
  'events of another computer': async (play) => {
    const id = nodeOf(await play.send(play.hub, 'POST', NODES, { body: { method: 'password', url: play.door.url, password } }));
    await play.until('online', play.hub, NODES, online(id));
    await settle();
    const stream = await play.listen(play.hub, '/api/openchamber/events');
    play.note('stream', stream.status);
    await play.send(play.peer, 'PUT', '/api/config/settings', { body: { nodeIcon: 'laptop' } });
    await Bun.sleep(3000);
    play.note('events after an icon', [...new Set(stream.events.map((event: any) => String(event?.type)))].sort());
    await play.until('list after an icon', play.hub, NODES, (body) => body?.nodes?.find((node: any) => node.id === id)?.icon === 'laptop');
    await play.send(play.peer, 'PUT', '/api/config/settings', { body: { nodeIcon: 'server' } });
    play.passed('events', (item) => /event/.test(item.path));
    await remove(play, id);
  },
  'pair through the relay only': async (play) => {
    await play.ask('relay before', play.peer, 'GET', '/api/openchamber/relay/status');
    await play.ask('relay on', play.peer, 'POST', '/api/openchamber/relay/enable', { body: {} });
    await play.until('relay ready', play.peer, '/api/openchamber/relay/status', (body) => body.state === 'connected');
    const { link, made } = await invite(play, { direct: false, relay: true });
    play.note('invitation', made);
    const added = await play.ask('add', play.hub, 'POST', NODES, { body: { method: 'pairing', link } });
    const id = nodeOf(added);
    await play.until('list', play.hub, NODES, online(id));
    play.file('paired', play.hub, 'nodes/nodes.json');
    play.relay.down();
    await Bun.sleep(2500);
    await play.ask('retry without the relay', play.hub, 'POST', `${NODES}/${id}/retry`);
    play.relay.up();
    await play.until('relay came back', play.peer, '/api/openchamber/relay/status', (body) => body.state === 'connected', 60);
    await Bun.sleep(2100);
    await play.ask('retry with the relay', play.hub, 'POST', `${NODES}/${id}/retry`);
    await remove(play, id);
    await play.ask('relay off', play.peer, 'POST', '/api/openchamber/relay/disable', { body: {} });
    play.file('relay off', play.peer, 'settings.json', 'privateRelay');
  },
};
