// Development servers, the tunnel to them, control of a page and images of an answer.
import { roles } from './roles.ts';
import type { Ask, Content, Scene, Step } from './scenes.ts';

const everyone = (step: Ask): Ask[] => [step, ...roles.map((as) => ({ ...step, as }))];
const servers: Ask = { path: '/api/dev-servers' };
const TUNNEL = '/api/dev-tunnel';
const tunnel = (name: string, to: string, more: Record<string, unknown> = {}): Step[] => [{ open: name, to, ...more }, { hear: name, ms: 60 }];

const browser = (path: string, body?: unknown, more: Partial<Ask> = {}): Ask => ({ path: `/api/browser-control/${path}`, method: 'POST', ...(body === undefined ? {} : { body }), ...more });
const EVENTS = '/api/openchamber/events';
// What an agent asks of the page. It waits for the window, so its answer is read later.
const agent = (action: string, input: Record<string, unknown> = {}, more: Partial<Ask> = {}): Ask => ({ path: '/api/openchamber/control', method: 'POST', body: { action, input, contextDirectory: '/p/project' }, ...more });
const window: Step[] = [{ stream: 'page', to: `${EVENTS}?browser=1` }, { take: 'page', keep: { connection: 'properties.connectionId' } }];
const request: Step = { take: 'page', keep: { request: 'properties.requestId' }, type: 'openchamber:browser-control-request' };

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const png: Content = { base64: PNG };
const clip: Content = { base64: Buffer.from('\0\0\0\x18ftypmp42\0\0\0\0', 'latin1').toString('base64') };
const pictures: Record<string, Content> = {
  ...Object.fromEntries(['with space', 'pic(1)', 'escaped', 'reference', 'short', 'bare', 'fenced', 'code', 'made', 'shot'].map((name) => [`project/docs/${name}.png`, png])),
  'project/docs/fake.png': 'not an image', 'project/docs/clip.mp4': clip, 'project/docs/link.png': { link: '/p/out/outside.png' },
  'out/outside.png': png, 'out/clip.webm': { base64: Buffer.from([26, 69, 223, 163, 0, 0]).toString('base64') },
};
const images = (messageId: unknown, sources: unknown, more: Record<string, unknown> = {}, ask: Partial<Ask> = {}): Ask => ({
  path: '/api/openchamber/sessions/ses_images/markdown-image-grants', method: 'POST', body: { messageId, sources, directory: '/p/project', ...more }, ...ask });
const written = ['docs/pic.png', 'docs/with space.png', 'docs/with%20space.png', 'docs/pic(1).png', '/p/out/outside.png', 'file:///p/project/docs/pic.png', 'docs/fake.png', 'docs/not-there.png', '../out/outside.png',
  'docs/link.png', 'docs/clip.mp4', 'docs/reference.png', 'docs/short.png', 'docs/bare.png', 'docs/escaped.png', 'docs/pic.png?x=1#y', 'docs', 'docs/noext', 'docs/fenced.png', 'docs/code.png', 'https://example.invalid/a.png', 'src/app.ts', '/etc/passwd'];

export const otherScenes: Scene[] = [
  // The first answer leaves out the page that has not replied yet. The second comes from what was learned.
  { id: 'dev-servers', steps: [servers, { sleep: 400 }, ...everyone(servers), { ...servers, method: 'HEAD', loose: ['pid'] }, { path: '/api/dev-servers?directory=/p/out' }, { path: '/api/dev-servers?x=1&x=2' }] },
  { id: 'dev-tunnel-refused', steps: ['', '?port=', '?port=0', '?port=65536', '?port=abc', '?port=-1', '?port=9', '?port=22', '?port={{own port}}', '?port={{echo}}x&x=1', '?port=%20{{echo}}', '?port=1&port={{echo}}', '?port={{echo}}&port=1', '?port={{echo}}&directory=/p/out'].flatMap((query, i) => [...tunnel(`t${i}`, `${TUNNEL}${query}`), { shut: `t${i}` } as Step]) },
  { id: 'dev-tunnel-roles', steps: roles.flatMap((as) => [...tunnel(as, `${TUNNEL}?port={{echo}}`, { as }), { shut: as } as Step]) },
  { id: 'dev-tunnel', steps: [...tunnel('t', `${TUNNEL}?port={{echo}}`), { say: 't', bytes: 'hello' }, { hear: 't', until: 'echo:hello' }, { say: 't', text: 'words' }, { hear: 't', until: 'echo:words' }, { say: 't', bytes: 'lots' }, { hear: 't', ms: 700 }, { say: 't', bytes: 'bye' }, { hear: 't', until: 'end' }] },
  { id: 'dev-tunnel-http', steps: [...tunnel('t', `${TUNNEL}?port={{echo}}`), { say: 't', bytes: 'GET / HTTP/1.1\r\nhost: x\r\n\r\n' }, { hear: 't', until: 'here' }, { shut: 't' }, { hear: 't', ms: 100 }] },
  { id: 'dev-tunnel-plain', steps: [{ path: `${TUNNEL}?port=1`, as: 'none' }] },

  { id: 'browser-active', steps: [...everyone(browser('active', { connectionId: 'nobody' })), browser('active', {}), browser('active'), browser('active', { connectionId: '' }), browser('active', { connectionId: 1 }), browser('active', { connectionId: ' nobody ', previousConnectionId: null }), browser('active', { connectionId: 'nobody', previousConnectionId: '' }), browser('active', { connectionId: 'nobody', previousConnectionId: 1 }), browser('active', []), browser('active', undefined, { raw: '{broken' }), browser('active', undefined, { raw: '{"connectionId":"a"}', type: 'text/plain' }), browser('active', { connectionId: 'x'.repeat(5000) })] },
  { id: 'browser-window', steps: [...window, { stream: 'second', to: `${EVENTS}?browser=1` }, { take: 'second', keep: { other: 'properties.connectionId' } }, { stream: 'shown', to: EVENTS }, { take: 'shown', keep: { display: 'properties.connectionId' } },
    browser('active', { connectionId: '{{connection}}' }), { take: 'page' }, { take: 'second' }, browser('active', { connectionId: '{{display}}' }), browser('active', { connectionId: '{{other}}', previousConnectionId: 'nobody' }), browser('active', { connectionId: '{{other}}', previousConnectionId: '{{connection}}' }), { take: 'page' }, browser('active', { connectionId: '{{connection}}' }, { as: 'device' }), { shut: 'page' }, { shut: 'second' }, { sleep: 100 }, browser('active', { connectionId: '{{connection}}' })] },
  { id: 'browser-claim', steps: [...everyone(browser('claim', { requestId: 'browser-none' })), ...[{}, [], { requestId: 1 }, { requestId: ' ' }].map((body) => browser('claim', body)), browser('claim'), browser('claim', undefined, { raw: '"text"' }), browser('claim', { requestId: 'browser-none', sessionId: 'ses_parity', action: 'browser.click' }, { as: 'hub' }), browser('claim', { requestId: 'x'.repeat(5000) })] },
  ...['result', 'capture-result'].map((path): Scene => ({ id: `browser-${path}`, steps: [...everyone(browser(path, { requestId: 'browser-none', ok: true, data: {} })), ...[{}, [], { requestId: 1 }, { requestId: ' ' }, { requestId: 'browser-none' }, { requestId: 'browser-none', ok: false, error: 'no' }].map((body) => browser(path, body)), browser(path), browser(path, undefined, { raw: '1' }), browser(path, { requestId: 'browser-none', sessionId: 'ses_parity', action: 'browser.capture' }, { as: 'hub' }), browser(path, { requestId: 'browser-none', pad: 'x'.repeat(2 * 1024 * 1024) })] })),
  { id: 'browser-request', steps: [agent('browser.snapshot'), ...window, agent('browser.snapshot', {}, { later: 'one' }), request, browser('claim', { requestId: '{{request}}' }), browser('claim', { requestId: '{{request}}' }), browser('result', { requestId: '{{request}}', ok: true, data: { text: 'page' } }), { answer: 'one' }, browser('result', { requestId: '{{request}}', ok: true }),
    agent('browser.click', { ref: 'e1' }, { later: 'two' }), request, browser('result', { requestId: '{{request}}', ok: false, error: 'No such element' }), { answer: 'two' },
    agent('browser.click', { ref: 'e1' }, { later: 'three' }), request, browser('result', { requestId: '{{request}}', ok: 'yes' }, { as: 'hub' }), browser('result', { requestId: '{{request}}', data: 1 }, { as: 'device' }), { answer: 'three' },
    agent('browser.open', { url: 'HTTP://Example.invalid:80/a b?x=1#y' }, { later: 'four' }), request, browser('result', { requestId: '{{request}}', ok: true, data: null }), { answer: 'four' }, { shut: 'page' }] },
  { id: 'browser-capture', steps: [...window, agent('browser.capture', { label: 'My Page! №1' }, { later: 'one' }), request, browser('capture-result', { requestId: '{{request}}', ok: true, data: { base64: PNG, mime: 'image/png', url: 'http://example.invalid/', title: 'T', width: 1, height: 1 } }, { later: 'sent', pause: 300 }), { answer: 'sent' }, { answer: 'one' },
    agent('browser.capture', {}, { later: 'two' }), request, browser('capture-result', { requestId: '{{request}}', ok: true, data: {} }), { answer: 'two' }, agent('browser.capture', { directory: '/p/out' }, { later: 'three' }), request, browser('result', { requestId: '{{request}}', ok: true, data: { base64: PNG, mime: 'image/webp' } }, { later: 'kept', pause: 300 }), { answer: 'kept' }, { answer: 'three' }, { shut: 'page' }] },
  { id: 'browser-upload', steps: [...window, agent('browser.upload', { ref: 'e1', paths: ['docs/pic.png', 'src/app.ts'] }, { later: 'one' }), { take: 'page', keep: { request: 'properties.requestId', upload: 'properties.parameters.upload.token' }, type: 'openchamber:browser-control-request' },
    ...['0', '1', '2', '-1', 'x', '1.0', '01', '1e0', '%200'].map((index): Ask => ({ path: `/api/browser-control/uploads/{{upload}}/${index}` })), ...everyone({ path: '/api/browser-control/uploads/{{upload}}/0' }), { path: '/api/browser-control/uploads/nothing/0' }, { path: '/api/browser-control/uploads/{{upload}}/1', headers: { range: 'bytes=0-3' } },
    browser('result', { requestId: '{{request}}', ok: true, data: {} }), { answer: 'one' }, agent('browser.upload', { ref: 'e1', paths: ['/p/out/secret.txt'] }), agent('browser.upload', { ref: 'e1', paths: ['link-out-file'] }), agent('browser.upload', { ref: 'e1', paths: ['missing'] }), agent('browser.upload', { ref: 'e1', paths: [] }), agent('browser.upload', { ref: 'e1', paths: ['docs'] }), { shut: 'page' }] },

  { id: 'images', files: pictures, steps: [images('msg_plain', written), ...roles.map((as) => images('msg_plain', ['docs/pic.png'], {}, { as })), images('msg_text', written), images('msg_plain', ['docs/pic.png', ' docs/pic.png ', 'docs/pic.png', 1, null, '']), images('msg_plain', ['/p/out/outside.png'], {}, { keep: { grant: 'results.0.outsideFileGrant' } }),
    { path: '/api/fs/raw?path=/p/out/outside.png&outsideFileGrant={{grant}}' }, { path: '/api/fs/raw?path=/p/out/outside.png&outsideFileGrant={{grant}}', as: 'device' }, { path: '/api/fs/raw?path=/p/out/secret.txt&outsideFileGrant={{grant}}' }] },
  { id: 'images-refused', files: pictures, steps: [...['msg_user', 'msg_odd', 'msg_none', 'msg_broken', 'msg_working', '', ' ', 1, null, '..', 'a/b'].map((id) => images(id, ['docs/pic.png'])), ...[[], 'docs/pic.png', null, {}, [1], ['']].map((sources) => images('msg_plain', sources)), ...['/p/out', '/p/missing', '', null, 1, 'src', '/p/project/src', '/p/project/src/app.ts', '~', '/p/project/'].map((directory) => images('msg_plain', ['docs/pic.png', '/p/out/outside.png', 'pic.png'], { directory })), images('msg_plain', undefined, {}, { raw: '{broken' }), images('msg_plain', ['x'.repeat(262_144)]),
    { path: '/api/openchamber/sessions/ses_else/markdown-image-grants', method: 'POST', body: { messageId: 'msg_plain', sources: ['a.png'], directory: '/p/project' } }, { path: '/api/openchamber/sessions/%20/markdown-image-grants', method: 'POST', body: { messageId: 'msg_plain', sources: ['a.png'], directory: '/p/project' } }] },
  { id: 'images-page', files: pictures, steps: [...['call_page', 'call_flat', 'call_spilled', 'call_inner', 'call_made', 'call_none'].map((callId) => images('msg_page', ['/p/project/docs/pic.png', '/p/out/outside.png', '/p/project/docs/not-there.png', '/p/project/docs/fake.png', 'docs/pic.png'], { callId })), images('msg_page', ['/p/project/docs/pic.png', '/p/project/docs/made.png', '/p/out/outside.png', 'docs/made.png'])] },
  { id: 'images-tools', files: pictures, steps: [images('msg_tools', ['docs/shot.png', '/p/project/docs/made.png', '/p/out/outside.png', 'docs/pic.png', '/p/project/docs/link.png', 'docs/link.png', 'file:///p/project/docs/made.png'])] },
  { id: 'images-saved', files: pictures, steps: ['msg_image', 'msg_images', 'msg_video', 'msg_videos'].flatMap((id) => [images(id, ['/p/project/docs/pic.png', '/p/out/outside.png', '/p/project/docs/clip.mp4', '/p/out/clip.webm', 'docs/pic.png']), images(id, ['/p/out/outside.png'], { callId: 'call_page' })]) },
];
