// The browser an extension offers to agents: who answers an action, and when OpenChamber's own one is back.
import { seeds, withFiles, type Files } from './fixtures.ts';
import { del, get, post, put, type Scene, type Step } from './scenes.ts';

const program = `
import http from 'node:http';
const token = process.env.OPENCHAMBER_SERVICE_TOKEN || '';
const server = http.createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const send = (value, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(typeof value === 'string' ? value : JSON.stringify(value)); };
  if (req.url === '/health') return send({ ok: true });
  if (req.url !== '/browser-control') return send({ error: 'missing' }, 404);
  const asked = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  const echo = { ok: true, more: 1, data: { asked, method: req.method, accept: req.headers.accept, type: req.headers['content-type'], known: req.headers.authorization === 'Bearer ' + token } };
  if (asked.action === 'browser.capture') {
    const label = asked.parameters.label;
    if (label === 'blank') return send({ ok: true, data: { mime: 'image/png' } });
    return send({ ok: true, data: { base64: 'iVBORw0KGgo=', mime: 'image/png', url: 'https://example.com/', width: 2, height: 1, extra: true, machineCapture: label === 'machine' } });
  }
  const way = new URL(asked.parameters.url || 'https://example.com/').pathname;
  if (way === '/refused') return send({ ok: false, error: 'The page is gone' });
  if (way === '/long') return send({ ok: false, error: 'x'.repeat(2001) });
  if (way === '/wordless') return send({ ok: false });
  if (way === '/list') return send({ ok: true, data: [] });
  if (way === '/text') return send('hello');
  if (way === '/teapot') return send({ ok: true, data: {} }, 418);
  if (way === '/huge') return send({ ok: true, data: { pad: 'x'.repeat(12000000) } });
  if (way === '/large') return send({ ok: true, data: { size: 'x'.repeat(9000000).length, pad: 'y'.repeat(9000000) } });
  if (way === '/crash') return process.exit(3);
  send(echo);
});
server.listen(Number(process.env.OPENCHAMBER_SERVICE_PORT), '127.0.0.1');
`;
const surf = (more: Parameters<typeof seeds>[0] = []): Files => withFiles(
  seeds([{ id: 'surf', options: { name: 'Surf', service: true, provides: ['browser'] } }, ...more]),
  { 'ext/surf/service/main.mjs': program },
);
const act = (action: string, input: Record<string, unknown> = {}, more: Partial<Step> = {}) => post('/api/openchamber/control', { action, input }, more);
const open = (way: string, more: Partial<Step> = {}) => act('browser.open', { url: `https://example.com/${way}` }, more);
const allow = (id: string, granted: string[] = ['service'], more: Partial<Step> = {}) => put(`/api/guests/${id}/capabilities`, { granted }, more);
const choose = (browserProvider: string) => put('/api/config/settings', { browserProvider }, { settle: 300 });
const heard = { heard: true, settle: 300 };
const hear = 'openchamber:(browser-provider-reset|settings-changed|guests-changed)';

export const browser = (): Scene[] => [
  {
    id: 'browser of an extension answers',
    files: surf(), hear, wait: 1500,
    steps: [
      act('browser.snapshot'),
      choose('surf'),
      act('browser.snapshot', {}, heard),
      allow('surf'),
      choose('surf'),
      act('browser.snapshot', { selector: ' main ', tabId: 't1' }),
      open('page?a=1#b'),
      act('browser.open', { url: 'nonsense' }),
      act('browser.type', { ref: 'e1', value: 'hi', submit: true }),
      act('browser.press', { key: 'Enter' }),
      act('browser.dance'),
      ...['refused', 'long', 'wordless', 'list', 'text', 'teapot', 'huge', 'large'].map((way) => open(way)),
      act('browser.capture', { directory: '/p/project', label: ' The Front page! ' }),
      act('browser.capture', { directory: '/p/project', label: 'blank' }),
      act('browser.capture', { directory: '/p/project', label: 'machine' }),
      act('browser.capture', { label: 'nowhere' }),
      open('crash', { settle: 400 }),
      act('browser.snapshot', {}, heard),
      get('/api/config/settings'),
    ],
  },
  {
    id: 'browser of an extension switched off and removed',
    files: surf([{ id: 'plain', options: { name: 'Plain', service: true } }]), hear, wait: 1500,
    steps: [
      allow('surf'),
      allow('plain', ['service'], heard),
      choose('surf'),
      put('/api/guests/plain/enabled', { enabled: false }, heard),
      put('/api/guests/surf/enabled', { enabled: false }, heard),
      get('/api/config/settings'),
      put('/api/guests/surf/enabled', { enabled: true }, heard),
      choose('surf'),
      allow('surf', [], heard),
      choose('surf'),
      act('browser.press', {}, heard),
      act('browser.snapshot', {}, heard),
      allow('surf', ['service'], heard),
      choose('surf'),
      del('/api/guests/surf', undefined, heard),
      get('/api/config/settings'),
      choose('surf'),
      act('browser.snapshot', {}, heard),
      choose('plain'),
      act('browser.snapshot', {}, heard),
      choose('builtin'),
      act('browser.snapshot', {}, heard),
    ],
  },
];
