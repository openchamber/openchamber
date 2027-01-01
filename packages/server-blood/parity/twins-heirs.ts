import { readFileSync } from 'node:fs';
import type { Place, Scene, Twin } from './twins.ts';
import { PASSWORD, until } from './twins.ts';
import { both, chat } from './twins-scenes.ts';
import { createRelayTunnelClient } from '../../ui/src/lib/relay/tunnel-client.ts';

// Work one of two servers does for the whole profile. When it is killed the other one goes on with it.
const phone = async (place: Place, signal: 'SIGKILL' | 'SIGTERM', note: (label: string, value: unknown) => void) => {
  const { startRelay } = await import('./machines/world.ts');
  const relay = await startRelay();
  const env = { OPENCHAMBER_RELAY_URL: relay.url };
  const first = await place.start({ env });
  const second = await place.start({ env });
  note('ready', [await first.ready(), await second.ready()]);
  const link = (await first.ask('POST', '/api/client-auth/pairing/sessions', { label: 'Lab', clientName: 'Lab phone', includeRelay: true })).body;
  const way = link?.server?.candidates?.find((one: any) => one.type === 'relay');
  const tunnel = createRelayTunnelClient({ relayUrl: way.relayUrl, serverId: way.serverId, hostEncPubJwk: way.hostEncPubJwk, ...(way.grant ? { grant: way.grant } : {}),
    reconnectBaseDelayMs: 100, reconnectMaxDelayMs: 400, helloRetryMs: 300, terminalRetryDelayMs: 500 } as any);
  const ask = async (at: string, init: RequestInit = {}) => {
    const reply = await Promise.race([tunnel.fetch(at, init), Bun.sleep(4000).then(() => null)]).catch(() => null);
    return { status: reply?.status ?? 0, text: await reply?.text().catch(() => '') ?? '' };
  };
  const made = await ask('/api/client-auth/pairing/redeem', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ pairingId: link.pairing.id, secret: link.pairing.secret, clientKind: 'mobile', deviceName: 'Lab phone' }) });
  const token = JSON.parse(made.text || '{}').clientToken ?? '';
  const answers = async () => (await ask('/api/config/settings', { headers: { authorization: `Bearer ${token}` } })).status === 200;
  note('the phone answers', await until(answers));
  const hosts = () => relay.log.filter((one) => one.role === 'host-control').length;
  await Bun.sleep(3000);
  const before = hosts();
  note('one server holds the relay', before);
  await place.stop(first, signal);
  const gone = Date.now();
  note('the phone answers after it', await until(answers, 90));
  console.error(`  the phone was back after ${Date.now() - gone} ms`);
  note('the other holds the relay', hosts() - before);
  tunnel.close();
};

// The key of the agent tools is in the environment of the OpenCode this server started.
const key = (place: Place, twin: Twin): string => {
  for (const pid of place.programs()) {
    const env = readFileSync(`/proc/${pid}/environ`, 'utf8').split('\0');
    if (!env.some((row) => row.startsWith('OPENCHAMBER_') && row.includes(`:${twin.port}/`))) continue;
    const found = env.find((row) => row.startsWith('OPENCHAMBER_AGENT_TOOL_TOKEN='));
    if (found) return found.slice(found.indexOf('=') + 1);
  }
  return '';
};
const agent = async (place: Place, twin: Twin, sessionID: string, action: string, parameters: Record<string, unknown>) => {
  const answer = await fetch(`${twin.url}/api/openchamber/agent-tool`, { method: 'POST', headers: { authorization: `Bearer ${key(place, twin)}`, 'content-type': 'application/json' },
    body: JSON.stringify({ tool: 'openchamber', input: { action, ...parameters }, sessionID, messageID: 'msg_lab0001', callID: `call_${Date.now()}`, contextDirectory: place.project }) });
  return { status: answer.status, body: await answer.json().catch(() => null) as any };
};

export const heirs: Scene[] = [
  { name: 'relay goes on, first killed', play: (place, note) => phone(place, 'SIGKILL', note) },
  {
    // A chat of the second server handed work on. The first, which watches the results of both, dies meanwhile.
    name: 'agent result goes on, first killed',
    async play(place, note) {
      const [first, second] = await both(place);
      note('ready', [await first.ready(), await second.ready()]);
      // Each OpenCode finds its own server in its own file. The old server had the key in the environment only.
      const own = (name: string) => JSON.stringify(place.json(name) ?? '');
      note('own tools', place.kind === 'old' || own('openchamber-tools-bridge.json').includes(`:${first.port}/`) && own('server-2.openchamber-tools-bridge.json').includes(`:${second.port}/`));
      const parent = await chat(place, second);
      await second.ask('POST', `/api/session/${parent}/prompt`, { text: 'start' });
      const texts = async () => JSON.stringify((await second.ask('GET', `/api/session/${parent}/message`)).body ?? '');
      note('the chat began', await until(async () => (await texts()).includes('Lab answer')));
      place.model.hold = 12_000;
      const made = await agent(place, second, parent, 'session.create', { title: 'Helper', outcome: 'The part is done', authority: 'You decide: all', returnResult: true });
      const child = made.body?.data?.sessionId ?? made.body?.sessionId ?? made.body?.result?.sessionId ?? '';
      note('handed on', [made.status, Boolean(child)]);
      if (!child) console.error(JSON.stringify(made).slice(0, 600));
      await until(() => place.model.asked.some((body: any) => JSON.stringify(body).includes('The part is done')));
      await place.stop(first, 'SIGKILL');
      place.model.hold = 0;
      const heard = () => place.model.asked.filter((body: any) => body?.tools?.length > 0 && JSON.stringify((body.messages ?? []).filter((row: any) => row.role === 'user').at(-1) ?? '').includes(child)).length;
      note('the result came back', await until(() => heard() > 0, 90));
      await Bun.sleep(20_000);
      note('once', heard());
    },
  },
];
