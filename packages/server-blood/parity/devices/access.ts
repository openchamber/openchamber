// What the owner and a phone could open at the old server and lost for a while: many sign-ins, and sockets through a tunnel.
import { PASSWORD, TUNNEL_HOST } from '../fixtures.ts';
import { scene, type Ask, type Run } from './scene.ts';

const post = (path: string, body: unknown, as?: string): Ask => ({ method: 'POST', path, body, ...(as ? { as } : {}) });
const signIn: Ask = post('/auth/session', { password: PASSWORD }, 'page');
const cookieOf = (answer: { headers: { 'set-cookie'?: string[] | undefined } }) => (answer.headers['set-cookie'] ?? []).map((value) => value.split(';')[0] ?? '').find((value) => value.includes('=')) ?? '';

// Each command with the password signs in once. The page beside them goes on.
scene({ name: 'access, many sign-ins', steps: async (run) => {
  const page = await run.open('/api/openchamber/events', 'owner');
  const first = cookieOf(await run.ask(signIn));
  const said: Record<string, number> = {};
  for (let i = 0; i < 1100; i += 1) {
    const { status } = await run.ask(signIn);
    said[status] = (said[status] ?? 0) + 1;
    if (i % 50 === 0) await run.ask({ path: '/auth/session' });
  }
  run.note('answers', said);
  run.note('the page beside them', { status: page.status, ended: page.ended });
  await run.step('the page asks again', { path: '/auth/session' });
  await run.step('the first command of all', { path: '/api/client-auth/clients', as: 'none', headers: { cookie: first } });
  await run.step('a wrong password', post('/auth/session', { password: 'wrong' }, 'page'));
  page.close();
} });

const sockets = ['/api/event/ws', '/api/global/event/ws', '/api/terminal/ws', '/api/dictation/ws', '/api/terminal/ws?directory=%2Fnodes%2Fbbbbbbbbbbbb%2Fp%2Fproject', '/api/event/ws?directory=%2Fnodes%2Fbbbbbbbbbbbb%2Fp%2Fproject', '/api/dev-tunnel?port=4999'];
const site = { host: TUNNEL_HOST, 'x-forwarded-proto': 'https', 'cf-connecting-ip': '203.0.113.9', 'x-forwarded-for': '203.0.113.9', origin: `https://${TUNNEL_HOST}`, 'sec-fetch-site': 'same-origin' };
const open = async (run: Run, label: string, headers: Record<string, string>, query = '') => {
  const said: Record<string, number> = {};
  for (const path of sockets) { const one = await Promise.race([run.open(path.includes('?') ? path + query.replace('?', '&') : path + query, 'none', { socket: true, headers: { ...site, ...headers } }), Bun.sleep(4000)]); said[path] = one?.status ?? 0; one?.close(); }
  run.note(label, said);
};
const tunnel = (run: Run, label: string) => run.step(label, post('/api/openchamber/tunnel/start', { provider: 'cloudflare', mode: 'quick' }));
const look = async (run: Run, label: string, headers: Record<string, string>, query = '') => {
  for (const path of ['/auth/session', '/api/client-auth/clients', '/api/client-auth/pairing/transports', '/api/session', '/api/config/settings', '/api/passkeys']) {
    await run.step(`${label}: ${path}`, { path: path + query, as: 'none', headers: { ...site, ...headers } });
  }
  await run.step(`${label}: agents switch`, { method: 'PATCH', path: `/api/client-auth/clients/client-phone${query}`, as: 'none', body: { agentsOff: true }, headers: { ...site, ...headers } });
  await run.step(`${label}: link`, { ...post('/api/client-auth/pairing/sessions', { label: 'Lab', clientName: 'My phone', allowedClientKinds: ['mobile'] }, 'none'), headers: { ...site, ...headers } });
};
const token = async (run: Run, as: string) => `?oc_url_token=${encodeURIComponent((JSON.parse((await run.ask(post('/auth/url-token', {}, as))).body) as { token?: string }).token ?? '')}`;

scene({ name: 'access, tunnel', steps: async (run) => {
  const before = { cookie: `oc_ui_session=${run.cookie().split('=')[1] ?? ''}` };
  await tunnel(run, 'start');
  for (const as of ['phone', 'owner']) {
    const query = await token(run, as);
    await open(run, `token of the ${as}`, {}, query);
    await look(run, `token of the ${as}`, {}, query);
  }
  const phone = { authorization: `Bearer ${run.keys.phone ?? ''}` };
  await open(run, 'key of the phone', phone);
  await look(run, 'key of the phone', phone);
  await open(run, 'an invented token', {}, '?oc_url_token=oc_url_invented');
  await open(run, 'nothing', {});
  const elsewhere = await token(run, 'phone');
  await open(run, 'a token from a foreign page', { origin: 'https://elsewhere.invalid' }, elsewhere);
  await run.stop();
  await run.start();
  await tunnel(run, 'start again');
  // The server has not met this session since its start.
  await open(run, 'an earlier session', before);
  await run.stop();
  await run.start();
  await tunnel(run, 'start once more');
  await look(run, 'an earlier session', before);
  await open(run, 'a forged session', { cookie: 'oc_ui_session=invented.invented.invented' });
  await look(run, 'a forged session', { cookie: 'oc_ui_session=invented.invented.invented' });
} });
