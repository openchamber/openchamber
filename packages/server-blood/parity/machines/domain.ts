// A dev server of another machine on a domain of the user. The tunnel that leads the domain to this
// computer is played by requests to the fixed port with the name a browser asked for.
import http from 'node:http';
import net from 'node:net';
import type { Json } from '../model.ts';
import { added } from './away.ts';
import type { Scene } from './scenes.ts';
import { PASSWORD } from '../fixtures.ts';
import { freePort } from './world.ts';

const PORT = 49642;
const at = '/api/openchamber/nodes/preview-listeners';
type Reply = { status: number; headers: { [name: string]: string | string[] | undefined }; text: string };
const tunnel = (host: string, path: string, headers: { [name: string]: string } = {}, method = 'GET', body = '') => new Promise<Reply | string>((done) => {
  const ask = http.request({ host: '127.0.0.1', port: PORT, path, method, headers: { host, ...headers } }, (reply) => {
    let text = '';
    reply.on('data', (part) => { text += String(part); });
    reply.on('end', () => done({ status: reply.statusCode ?? 0, headers: reply.headers, text }));
  });
  ask.on('error', (error) => done((error as { code?: string }).code ?? 'failed'));
  ask.end(body);
});
const socket = (host: string, origin: string, cookie: string) => new Promise<string>((done) => {
  const line = net.connect(PORT, '127.0.0.1', () => line.write(`GET /live HTTP/1.1\r\nHost: ${host}\r\nOrigin: ${origin}\r\nCookie: ${cookie}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: AAAAAAAAAAAAAAAAAAAAAA==\r\n\r\n`));
  let text = '';
  line.on('data', (part) => { text += String(part); if (text.includes('hello')) line.write('ping'); if (text.includes('pong')) line.destroy(); });
  line.on('close', () => {
    // Node and Go write the same headers in their own order and case.
    const [first = '', ...rows] = text.split('\r\n\r\n')[0]?.split('\r\n') ?? [];
    const names = rows.filter((row) => !/^date:/i.test(row)).map((row) => row.replace(/^[^:]+/, (name) => name.toLowerCase())).sort();
    done([first, ...names, '', text.split('\r\n\r\n').slice(1).join('|')].join('|'));
  });
  line.on('error', () => {});
  setTimeout(() => line.destroy(), 4000);
});

export const domainScenes: { [name: string]: Scene } = {
  'a dev server on a domain': async (play) => {
    const { id, end } = await added(play);
    const port = await freePort();
    const site = http.createServer((req, res) => {
      const seen = Object.fromEntries(Object.entries(req.headers).filter(([name]) => !['connection', 'keep-alive', 'transfer-encoding', 'content-length'].includes(name)).map(([name, value]) => [name, String(value).replace(/:\d+$/, ':<port>')]));
      res.writeHead(req.url === '/gone' ? 404 : 200, [['Set-Cookie', 'a=1; Domain=localhost; Path=/; HttpOnly; SameSite=Lax'], ['Set-Cookie', '__Host-oc-preview=theirs; Path=/'], ['Set-Cookie', 'b=2; Secure'],
        ['Clear-Site-Data', '"cookies"'], ['Service-Worker-Allowed', '/'], ['Referrer-Policy', 'origin'], ['X-Site', 'lab']].flat());
      let body = '';
      req.on('data', (part) => { body += String(part); });
      req.on('end', () => res.end(JSON.stringify({ method: req.method, url: req.url, seen, body })));
    });
    site.on('upgrade', (req, line) => {
      line.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSet-Cookie: w=1; Domain=x\r\nX-Cookie: ${req.headers.cookie ?? 'none'}\r\n\r\nhello`);
      line.on('data', () => line.write('pong'));
      line.on('error', () => {});
    });
    site.listen(port, '127.0.0.1');
    const folder = `/nodes/${id}/p/project`;
    // A window elsewhere signs in at the address it knows; a refusal at the door would prove nothing.
    const outside = { 'x-forwarded-for': '203.0.113.5', 'x-forwarded-proto': 'https' };
    const login = await fetch(`${play.hub.url}/auth/session`, { method: 'POST', body: JSON.stringify({ password: PASSWORD }), headers: { ...outside, 'x-forwarded-host': 'hub.example.org', origin: 'https://hub.example.org', 'content-type': 'application/json' } });
    const signed = login.headers.getSetCookie().map((row) => row.split(';')[0]).join('; ');
    play.note('sign in', login.status);
    const away = (body: Json = { directory: folder, port }, name = 'hub.example.org') => ({ body, headers: { ...outside, 'x-forwarded-host': name, origin: `https://${name}`, cookie: signed } });
    await play.ask('no domain', play.hub, 'POST', at, away());
    for (const domain of ['http://previews.example.net', 'https://previews', 'https://a:b@previews.example.net', 'https://previews.example.net/x', 'https://hub.example.org', 'https://deep.example.org']) {
      await play.send(play.hub, 'PUT', '/api/config/settings', { body: { machinePreviewDomain: domain } });
      await play.ask(`domain ${domain}`, play.hub, 'POST', at, away());
    }
    await play.send(play.hub, 'PUT', '/api/config/settings', { body: { machinePreviewDomain: 'https://Previews.Example.net' } });
    for (const [name, body] of [['odd port', { directory: folder, port: 0 }], ['no machine', { directory: '/p/project', port }], ['unknown machine', { directory: '/nodes/bbbbbbbbbbbb/p', port }]] as [string, Json][]) await play.ask(name, play.hub, 'POST', at, away(body));
    const shown = (step: string, reply: Reply | string) => play.note(step, typeof reply === 'string' ? reply : { ...reply, headers: Object.fromEntries(Object.entries(reply.headers).filter(([name]) => !['date', 'connection', 'keep-alive', 'transfer-encoding', 'content-length'].includes(name)).map(([name, value]) => [name, String(value).replace(/preview=[\w-]{32}/, 'preview=<secret>')])), text: (() => { try { return JSON.parse(reply.text) as Json; } catch { return reply.text; } })() });
    const open = async (step: string) => {
      const reply = await play.send(play.hub, 'POST', at, away());
      const link = String(reply.body?.launchUrl ?? 'https://none/.openchamber-preview/none');
      const url = new URL(link);
      play.note(step, { status: reply.status, body: JSON.parse(JSON.stringify(reply.body).replace(/[\w-]{32}"/, '<ticket>"')) as Json, host: url.host.replace(/^[0-9a-f]{32}/, '<label>') });
      return url;
    };
    const first = await open('open');
    shown('another name', await tunnel('other.previews.example.net', first.pathname));
    shown('wrong ticket', await tunnel(first.host, '/.openchamber-preview/none'));
    shown('no cookie', await tunnel(first.host, '/'));
    shown('from a near site', await tunnel(first.host, first.pathname, { 'sec-fetch-site': 'same-site' }));
    shown('by POST', await tunnel(first.host, first.pathname, {}, 'POST', 'x'));
    const launched = await tunnel(first.host, `${first.pathname}?to=${encodeURIComponent('/a b?x=1#y')}`);
    shown('launch', launched);
    shown('launch again', await tunnel(first.host, first.pathname));
    const cookie = typeof launched === 'string' ? '' : String(launched.headers['set-cookie'] ?? '').split(';')[0] ?? '';
    shown('page', await tunnel(first.host, '/page?x=1&y=%20', { cookie: `mine=1; ${cookie}; z=2`, authorization: 'Bearer x', 'x-forwarded-for': '1.2.3.4', 'x-openchamber-key': 'x', forwarded: 'for=1', accept: 'text/html', origin: `https://${first.host}` }));
    shown('post', await tunnel(first.host, '/gone', { cookie, 'content-type': 'text/plain' }, 'POST', 'sent body'));
    shown('service worker', await tunnel(first.host, '/sw.js', { cookie, 'service-worker': 'script' }));
    play.note('socket', await socket(first.host, `https://${first.host}`, `${cookie}; own=1`));
    play.note('socket of another page', await socket(first.host, 'https://evil.example', cookie));
    const second = await open('open again');
    shown('away from the site', await tunnel(second.host, `${second.pathname}?to=https%3A%2F%2Fevil.example%2F`, { cookie }));
    shown('still open', await tunnel(first.host, '/still', { cookie }));
    site.close(); site.closeAllConnections();
    await Bun.sleep(300);
    shown('site is down', await tunnel(first.host, '/down', { cookie }));
    await play.send(play.hub, 'PUT', '/api/config/settings', { body: { machinePreviewDomain: '' } });
    await Bun.sleep(1500);
    shown('domain taken away', await tunnel(first.host, '/', { cookie }));
    await end();
  },
};
