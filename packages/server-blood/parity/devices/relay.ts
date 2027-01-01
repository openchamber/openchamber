// A phone that is not in the same network: the tunnel of the real app, a relay of our own, the server behind it.
import { createRelayTunnelClient, type RelayTunnelClient } from '../../../ui/src/lib/relay/tunnel-client.ts';
import { PASSWORD } from '../fixtures.ts';
import { startRelay } from '../machines/world.ts';
import { calm, sorted } from './calm.ts';
import { scene, type Run } from './scene.ts';
import { bearers } from './seed.ts';

type Way = { type: string; relayUrl?: string; serverId?: string; hostEncPubJwk?: JsonWebKey; grant?: string };
type Link = { pairing?: { id: string; secret: string }; server?: { candidates?: Way[] } };
const quick = { reconnectBaseDelayMs: 100, reconnectMaxDelayMs: 400, helloRetryMs: 300, terminalRetryDelayMs: 500 };
const tunnelTo = (way: Way | undefined) => createRelayTunnelClient({ relayUrl: way?.relayUrl ?? '', serverId: way?.serverId ?? '', hostEncPubJwk: way?.hostEncPubJwk ?? {}, ...(way?.grant ? { grant: way.grant } : {}), ...quick });
const say = async (run: Run, label: string, tunnel: RelayTunnelClient, path: string, token: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}) => {
  const answer = await Promise.race([
    tunnel.fetch(path, { method: init.method ?? 'GET', headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(init.body === undefined ? {} : { 'content-type': 'application/json' }), ...init.headers }, ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }) }).then(async (reply) => ({ status: reply.status, body: await reply.text() })),
    Bun.sleep(8000).then(() => ({ status: 0, body: 'no answer' })),
  ]).catch((error: Error) => ({ status: 0, body: error.message }));
  run.note(label, { status: answer.status, body: sorted(calm(answer.body).replaceAll(/ws:\/\/127\.0\.0\.1:\d+/g, 'ws://<relay>')) });
  try { return JSON.parse(answer.body) as Record<string, unknown>; } catch { return {}; }
};
const follow = (run: Run, tunnel: RelayTunnelClient, path: string, token: string) => {
  const stream = { status: 0, ended: false, heard: '' };
  void tunnel.fetch(path, { headers: { authorization: `Bearer ${token}`, accept: 'text/event-stream' } }).then(async (reply) => {
    stream.status = reply.status;
    const reader = reply.body?.getReader();
    for (let part = await reader?.read(); part && !part.done; part = await reader?.read()) stream.heard += new TextDecoder().decode(part.value);
  }).catch(() => {}).finally(() => { stream.ended = true; });
  return stream;
};
const status = async (run: Run, label: string) => {
  const wanted = async () => JSON.parse((await run.ask({ path: '/api/openchamber/relay/status' })).body || '{}') as Record<string, unknown>;
  let seen = await wanted();
  for (let wait = 0; wait < 60 && /connecting/.test(String(seen.state ?? seen.status)); wait += 1) { await Bun.sleep(100); seen = await wanted(); }
  run.note(label, JSON.parse(calm(JSON.stringify(seen)).replaceAll(/ws:\/\/127\.0\.0\.1:\d+/g, 'ws://<relay>')));
};

scene({ name: 'a phone through the relay', start: false, steps: async (run) => {
  const relay = await startRelay();
  const env = { OPENCHAMBER_RELAY_URL: relay.url };
  run.note('started', await run.start([], env));
  const link = JSON.parse((await run.ask({ method: 'POST', path: '/api/client-auth/pairing/sessions', body: { label: 'Lab', clientName: 'Far phone', includeRelay: true } })).body) as Link;
  const way = link.server?.candidates?.find((one) => one.type === 'relay');
  run.note('ways in the link', link.server?.candidates?.map((one) => [one.type, Object.keys(one).sort()]));
  await status(run, 'relay with a link');
  const tunnel = tunnelTo(way);
  await say(run, 'nobody yet', tunnel, '/api/session', '');
  await say(run, 'the password over the relay', tunnel, '/auth/session', '', { method: 'POST', body: { password: PASSWORD } });
  await say(run, 'a phone connected without the relay', tunnel, '/auth/session', bearers.phone ?? '');
  const made = await say(run, 'joined', tunnel, '/api/client-auth/pairing/redeem', '', { method: 'POST', body: { pairingId: link.pairing?.id, secret: link.pairing?.secret, clientKind: 'mobile', deviceName: 'Pixel' } });
  const token = String(made.clientToken ?? '');
  const id = String((made.client as { id?: string } | undefined)?.id ?? '');
  for (const path of ['/auth/session', '/api/session', '/api/config/settings', '/api/client-auth/clients', '/api/client-auth/connection/candidates', '/api/terminal/sessions', '/api/dictation/status', '/api/fs/list?path=%2Fp%2Fproject', '/api/openchamber/relay/status']) await say(run, `phone: ${path}`, tunnel, path, token);
  await say(run, 'phone: a setting', tunnel, '/api/config/settings', token, { method: 'PUT', body: { showReasoningTraces: true } });
  await say(run, 'phone: another link', tunnel, '/api/client-auth/pairing/sessions', token, { method: 'POST', body: { label: 'More' } });
  const events = follow(run, tunnel, '/api/event', token);
  const grant = await say(run, 'phone: address key', tunnel, '/auth/url-token', token, { method: 'POST', body: {} });
  const sockets = Object.fromEntries(['/api/event/ws', '/api/terminal/ws', '/api/dictation/ws'].map((path) => {
    const socket = tunnel.openWebSocket(`${path}?oc_url_token=${encodeURIComponent(String(grant.token ?? ''))}`);
    const seen = { state: 'asked' };
    socket.onopen = () => { seen.state = 'open'; };
    socket.onclose = () => { seen.state = seen.state === 'open' ? 'ended' : 'refused'; };
    return [path, seen];
  }));
  await run.until(() => events.status !== 0 && Object.values(sockets).every((one) => one.state !== 'asked'), 8);
  run.note('open over the relay', { events: events.status, sockets: Object.fromEntries(Object.entries(sockets).map(([path, one]) => [path, one.state])) });
  run.say([{ id: 'evt_lab1', type: 'session.updated', location: { directory: '/p/project' }, data: { sessionID: 'ses_parity', title: 'Told far away' } }]);
  run.note('hears the chat', await run.until(() => events.heard.includes('Told far away'), 6));
  // The server restarts, and the phone comes back by itself with the same key.
  await run.stop();
  await run.start([], env);
  run.note('comes back', await run.until(async () => (await Promise.race([tunnel.fetch('/auth/session', { headers: { authorization: `Bearer ${token}` } }).then((reply) => reply.status, () => 0), Bun.sleep(1500).then(() => 0)])) === 200, 20));
  const again = follow(run, tunnel, '/api/event', token);
  await run.until(() => again.status !== 0, 8);
  run.note('events after the restart', again.status);
  await run.step('revoked', { method: 'DELETE', path: `/api/client-auth/clients/${id}` });
  run.note('its stream ended', await run.until(() => again.ended, 6));
  const after = await Promise.race([tunnel.fetch('/auth/session', { headers: { authorization: `Bearer ${token}` } }).then((reply) => reply.status, () => 0), Bun.sleep(3000).then(() => 0)]);
  run.note('gets in after that', after === 200);
  await Bun.sleep(1500);
  await status(run, 'relay without devices');
  tunnel.close();
  run.note('the relay could read', ['Told far away', token, PASSWORD].filter((text) => text && relay.seen().plain.includes(text)).length);
  relay.stop();
} });
// Everybody on this computer may come in without a password. A stranger from the relay still needs a key of a device.
scene({ name: 'a stranger through the relay of a server without a password', start: false, env: { OPENCHAMBER_UI_PASSWORD: '' }, steps: async (run) => {
  const relay = await startRelay();
  run.note('started', await run.start([], { OPENCHAMBER_RELAY_URL: relay.url, OPENCHAMBER_UI_PASSWORD: '' }));
  const link = JSON.parse((await run.ask({ method: 'POST', path: '/api/client-auth/pairing/sessions', body: { label: 'Lab', clientName: 'Far phone', includeRelay: true } })).body) as Link;
  await status(run, 'relay with a link');
  const tunnel = tunnelTo(link.server?.candidates?.find((one) => one.type === 'relay'));
  for (const [who, token, headers] of [['nobody', '', {}], ['an invented key', `oc_client_${'x'.repeat(43)}`, {}], ['a cookie', '', { cookie: 'oc_ui_session_4500=invented' }]] as const) {
    for (const path of ['/auth/session', '/api/fs/home', '/api/config/settings', '/api/client-auth/clients', '/api/client-auth/pairing/transports', '/api/client-auth/connection/candidates', '/api/openchamber/nodes', '/api/openchamber/events', '/api/system/info']) await say(run, `${who}: ${path}`, tunnel, path, token, { headers });
    await say(run, `${who}: a link for another device`, tunnel, '/api/client-auth/pairing/sessions', token, { method: 'POST', headers, body: { label: 'More' } });
    await say(run, `${who}: a setting`, tunnel, '/api/config/settings', token, { method: 'PUT', headers, body: { showReasoningTraces: true } });
  }
  const sockets = Object.fromEntries(['/api/event/ws', '/api/terminal/ws', '/api/dictation/ws'].map((path) => {
    const socket = tunnel.openWebSocket(path);
    const seen = { state: 'asked' };
    socket.onopen = () => { seen.state = 'open'; };
    socket.onclose = () => { seen.state = seen.state === 'open' ? 'open, then closed' : 'refused'; };
    return [path, { socket, seen }];
  }));
  await Bun.sleep(1500);
  run.note('sockets without a key', Object.fromEntries(Object.entries(sockets).map(([path, { seen }]) => [path, seen.state])));
  tunnel.close();
  relay.stop();
} });

scene({ name: 'the organization closes the relay', start: false, steps: async (run) => {
  const relay = await startRelay();
  await run.start([], { OPENCHAMBER_RELAY_URL: relay.url });
  const link = JSON.parse((await run.ask({ method: 'POST', path: '/api/client-auth/pairing/sessions', body: { label: 'Lab', includeRelay: true } })).body) as Link;
  const tunnel = tunnelTo(link.server?.candidates?.find((one) => one.type === 'relay'));
  const made = await say(run, 'joined', tunnel, '/api/client-auth/pairing/redeem', '', { method: 'POST', body: { pairingId: link.pairing?.id, secret: link.pairing?.secret, clientKind: 'mobile' } });
  const token = String(made.clientToken ?? '');
  await say(run, 'before', tunnel, '/auth/session', token);
  const events = follow(run, tunnel, '/api/event', token);
  await run.until(() => events.status !== 0, 8);
  run.policy({ enterpriseMode: true });
  run.note('the relay lost the server', await run.until(() => relay.hosts().length === 0, 25));
  run.note('its stream ended', await run.until(() => events.ended, 5));
  await status(run, 'status');
  await run.step('the key here', { path: '/auth/session', as: token });
  run.policy({ enterpriseMode: true, relayUrl: relay.url });
  run.note('the relay of the organization', await run.until(() => relay.hosts().length === 1, 25));
  await say(run, 'again', tunnel, '/auth/session', token);
  tunnel.close();
  relay.stop();
} });
