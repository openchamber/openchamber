// The role table of every extension address, unknown and disabled extensions, and broken bodies.
import { full, seedFiles, withFiles, pluginKeyFile } from './fixtures.ts';
import { everyone, get, post, put, patch, del, send, transferFrame, type Scene, type Step } from './scenes.ts';

const ID = '11111111-1111-4111-8111-111111111111';
export const GRANTS = ['prompt', 'sessions', 'files', 'model', 'workflows', 'microphone', 'notify', 'service', 'network', 'filesystem', 'origins', 'urlSchemes', 'transcript', 'opencodePlugin', 'inlineWidgets', 'marks'];
const widgetRaw = '{"name":"RunCard","args":{"id":"7"},"installation":{"storageId":"' + ID + '","version":"1.0.0","revision":{{rev}}}}';

type Address = { method: string; target: string; body?: Record<string, unknown>; bytes?: string; raw?: string; headers?: Record<string, string>; extra?: Step[]; noApprove?: boolean };
const addressList = (): Record<string, Address> => {
  const keepRev: Step = get('/api/guests', { keep: { rev: 'guests.0.revision|0' } });
  return {
  'GET /api/guest-files/{}/{}': { method: 'GET', target: '/api/guest-files/{{grant}}/index.html', extra: [post('/api/guests/full/frame-grant', undefined, { keep: { grant: 'grant' } })] },
  'GET /api/guests': { method: 'GET', target: '/api/guests' },
  'POST /api/guests': { method: 'POST', target: '/api/guests', body: { path: 'relative' } },
  'DELETE /api/guests/{}': { method: 'DELETE', target: '/api/guests/full' },
  'GET /api/guests/{}/{}': { method: 'GET', target: '/api/guests/full/logo.svg' },
  'PUT /api/guests/{}/capabilities': { method: 'PUT', target: '/api/guests/full/capabilities', body: { granted: GRANTS, urlSchemes: ['slack'] }, noApprove: true },
  'PUT /api/guests/{}/enabled': { method: 'PUT', target: '/api/guests/full/enabled', body: { enabled: false } },
  'POST /api/guests/{}/files': { method: 'POST', target: '/api/guests/full/files', body: { op: 'read', path: 'hello.txt' } },
  'PUT /api/guests/{}/folders': { method: 'PUT', target: '/api/guests/full/folders', body: { folders: ['/p/home'] } },
  'POST /api/guests/{}/frame-grant': { method: 'POST', target: '/api/guests/full/frame-grant' },
  'POST /api/guests/{}/generate': { method: 'POST', target: '/api/guests/full/generate', body: { prompt: 'hello', system: 'Be brief', maxOutputTokens: 16 } },
  'POST /api/guests/{}/inline-widgets/action': { method: 'POST', target: '/api/guests/full/inline-widgets/action', raw: widgetRaw.slice(0, -1) + ",\"path\":\"/rerun\",\"body\":{\"id\":\"7\"}}", extra: [keepRev] },
  'POST /api/guests/{}/inline-widgets/content': { method: 'POST', target: '/api/guests/full/inline-widgets/content', raw: widgetRaw, extra: [keepRev] },
  'POST /api/guests/{}/mentions/resolve': { method: 'POST', target: '/api/guests/full/mentions/resolve', body: { id: 'row-1' } },
  'POST /api/guests/{}/notify': { method: 'POST', target: '/api/guests/full/notify', body: { title: 'Heads up', body: 'Something finished', tag: 'done' } },
  'PUT /api/guests/{}/notify-enabled': { method: 'PUT', target: '/api/guests/full/notify-enabled', body: { enabled: true } },
  'DELETE /api/guests/{}/oauth': { method: 'DELETE', target: '/api/guests/full/oauth' },
  'GET /api/guests/{}/oauth/callback': { method: 'GET', target: '/api/guests/full/oauth/callback?state=bad&code=x' },
  'PUT /api/guests/{}/oauth/client': { method: 'PUT', target: '/api/guests/full/oauth/client', body: { clientId: 'client-1', clientSecret: 'secret-1' } },
  'POST /api/guests/{}/oauth/start': { method: 'POST', target: '/api/guests/full/oauth/start', extra: [put('/api/guests/full/oauth/client', { clientId: 'client-1', clientSecret: 'secret-1' })], noApprove: false },
  'GET /api/guests/{}/oauth/status': { method: 'GET', target: '/api/guests/full/oauth/status' },
  'POST /api/guests/{}/opencode-plugin/global-config': { method: 'POST', target: '/api/guests/full/opencode-plugin/global-config' },
  'GET /api/guests/{}/opencode-plugin/options': { method: 'GET', target: '/api/guests/full/opencode-plugin/options' },
  'PUT /api/guests/{}/opencode-plugin/options': { method: 'PUT', target: '/api/guests/full/opencode-plugin/options', body: { options: { verbose: true } } },
  'POST /api/guests/{}/request': { method: 'POST', target: '/api/guests/full/request', body: { method: 'GET', path: '/ext/echo' } },
  'GET /api/guests/{}/service/failure': { method: 'GET', target: '/api/guests/full/service/failure' },
  'POST /api/guests/{}/service/request': { method: 'POST', target: '/api/guests/full/service/request', body: { method: 'GET', path: '/echo' } },
  'PUT /api/guests/{}/service/sockets': { method: 'PUT', target: '/api/guests/full/service/sockets', body: { id: 'named-sock', path: '/p/tmp/over.sock' } },
  'GET /api/guests/{}/service/status': { method: 'GET', target: '/api/guests/full/service/status' },
  'POST /api/guests/{}/service/transfer': { method: 'POST', target: '/api/guests/full/service/transfer', bytes: transferFrame({ method: 'GET', path: '/echo', responseType: 'bytes' }) },
  'PATCH /api/guests/{}/settings': { method: 'PATCH', target: '/api/guests/full/settings', body: { id: 'title', value: 'Board', secret: false } },
  'PUT /api/guests/{}/settings': { method: 'PUT', target: '/api/guests/full/settings', body: { title: 'Board', password: 'hidden-value' } },
  'POST /api/guests/{}/storage': { method: 'POST', target: '/api/guests/full/storage', body: { op: 'get', key: 'k', scope: 'instance' } },
  'WS /api/guests/{}/surface/ws': { method: 'WS', target: '/api/guests/full/surface/ws' },
  'POST /api/guests/{}/sync-removal/keep': { method: 'POST', target: '/api/guests/full/sync-removal/keep' },
  'PUT /api/guests/{}/token': { method: 'PUT', target: '/api/guests/full/token', body: { token: 'pasted' } },
  'POST /api/guests/{}/update': { method: 'POST', target: '/api/guests/full/update' },
  'POST /api/guests/{}/workflow-reads': { method: 'POST', target: '/api/guests/full/workflow-reads', body: { storageId: ID, operation: 'list', sessionId: 'ses_parity' } },
  'GET /api/guests/marks': { method: 'GET', target: '/api/guests/marks' },
  'POST /api/guests/mentions/search': { method: 'POST', target: '/api/guests/mentions/search', body: { query: 'rel', directory: '/p/project' } },
  'GET /api/guests/sync-removals': { method: 'GET', target: '/api/guests/sync-removals' },
  'POST /api/guests/updates/check': { method: 'POST', target: '/api/guests/updates/check', body: {} },
  'POST /api/guests/upload': { method: 'POST', target: '/api/guests/upload', bytes: Buffer.from('not a zip').toString('base64') },
  };
};

const seededFull = (more: Record<string, unknown> = {}) => withFiles(
  seedFiles('full', {
    name: 'Full', capabilities: ['prompt', 'sessions', 'files', 'model', 'workflows', 'microphone', 'notify'],
    service: true, surface: true, marks: true, mentions: true, inlineWidgets: true, opencodePlugin: true, sessionEvents: true,
    integration: 'oauth', settings: true, filesystem: ['/p/home/files/**', '~/.config/guest/**'], origins: ['https://fonts.example.com'], urlSchemes: ['slack'],
    page: true, status: true, attach: true, background: true,
  }, { 'project/hello.txt': 'hi\n' }, { grants: [], storageId: ID, notifyEnabled: true, ...more }),
  pluginKeyFile(),
);

export const access = (): Scene[] => {
  const approval: Step = put('/api/guests/full/capabilities', { granted: GRANTS, urlSchemes: ['slack'] });
  const addresses = addressList();
  const idAddresses = Object.keys(addresses).filter((key) => key.includes('{}'));
  return [
  ...Object.entries(addresses).map(([name, address]): Scene => {
    const step: Step = { method: address.method, target: address.target, ...(address.body !== undefined ? { body: address.body } : {}), ...(address.bytes !== undefined ? { bytes: address.bytes } : {}), ...(address.raw !== undefined ? { raw: address.raw } : {}), ...(address.headers ? { headers: address.headers } : {}) };
    return {
      id: `access roles ${name}`,
      files: seededFull(),
      steps: [...(address.noApprove ? [] : [approval]), ...(address.extra ?? []), ...everyone(step)],
    };
  }),
  {
    id: 'access unknown extensions',
    files: withFiles(full(), pluginKeyFile()),
    steps: idAddresses.map((name) => {
      const address = addresses[name] as Address;
      const target = address.target.replace('full', 'ghost').replace('{{grant}}', 'a'.repeat(32));
      return { method: address.method, target, ...(address.body !== undefined ? { body: address.body } : {}), ...(address.bytes !== undefined ? { bytes: address.bytes } : {}) } as Step;
    }),
  },
  {
    id: 'access links out of a package',
    files: withFiles(seedFiles('linked', { name: 'Linked' }), { 'home/private.css': 'b{}', 'ext/linked/out.css': '-> /p/home/private.css', 'ext/linked/folder': '-> /p/home', 'ext/linked/in.js': '-> /p/ext/linked/main.js' }),
    steps: [
      post('/api/guests/linked/frame-grant', undefined, { keep: { grant: 'grant' } }),
      ...['out.css', 'folder/private.css', 'in.js', '../../home/private.css', '%2e%2e/%2e%2e/home/private.css', 'index.html'].map((name) => get(`/api/guest-files/{{grant}}/${name}`)),
    ],
  },
  {
    id: 'access disabled extensions',
    files: seededFull({ disabled: true, grants: GRANTS, folders: ['/p/home'], pendingRemoval: true }),
    steps: [
      post('/api/guests/full/frame-grant', undefined, { keep: { grant: 'grant' } }),
      get('/api/guest-files/{{grant}}/index.html'),
      ...idAddresses.flatMap((name) => {
        const address = addresses[name] as Address;
        if (!address.target.includes('/api/guests/')) return [];
        if (address.target.endsWith('/capabilities')) return [];
        const target = address.target;
        return [{ method: address.method, target, ...(address.body !== undefined ? { body: address.body } : {}), ...(address.bytes !== undefined ? { bytes: address.bytes } : {}) } as Step];
      }),
      get('/api/guests'),
    ],
  },
  {
    id: 'access broken small json',
    files: seededFull({ grants: GRANTS }),
    steps: [
      post('/api/guests/full/capabilities', undefined, { raw: '{' }),
      post('/api/guests/full/capabilities', undefined, { raw: '"text"' }),
      post('/api/guests/full/capabilities', undefined, { rawRepeat: ['x', 20_000] }),
      post('/api/guests/full/capabilities', undefined, { raw: '{}', contentType: 'text/plain' }),
      send('PATCH', '/api/guests/full/settings', { raw: '{' }),
      send('PATCH', '/api/guests/full/settings', { raw: '[]' }),
      send('PATCH', '/api/guests/full/settings', { rawRepeat: ['x', 20_000] }),
      send('PATCH', '/api/guests/full/settings', { raw: '{}', contentType: 'text/plain' }),
      post('/api/guests/full/notify', undefined, { raw: '{' }),
      post('/api/guests/full/notify', undefined, { rawRepeat: ['x', 20_000] }),
    ],
  },
  {
    id: 'access broken medium json',
    files: seededFull({ grants: GRANTS }),
    steps: [
      post('/api/guests/full/service/request', undefined, { raw: '{' }),
      post('/api/guests/full/service/request', undefined, { raw: '[]' }),
      post('/api/guests/full/service/request', undefined, { rawRepeat: ['x', 90_000] }),
      post('/api/guests/full/service/request', undefined, { raw: '{}', contentType: 'text/plain' }),
      post('/api/guests/full/storage', undefined, { raw: '{' }),
      post('/api/guests/full/storage', undefined, { rawRepeat: ['x', 90_000] }),
      post('/api/guests/full/request', undefined, { raw: '{' }),
      post('/api/guests/full/request', undefined, { rawRepeat: ['x', 90_000] }),
    ],
  },
  {
    id: 'access broken large json',
    files: seededFull({ grants: GRANTS }),
    steps: [
      put('/api/guests/full/opencode-plugin/options', undefined, { raw: '{' }),
      put('/api/guests/full/opencode-plugin/options', undefined, { raw: '[]' }),
      put('/api/guests/full/opencode-plugin/options', undefined, { rawRepeat: ['x', 100_000] }),
      put('/api/guests/full/opencode-plugin/options', undefined, { raw: '{}', contentType: 'text/plain' }),
      post('/api/guests/full/generate', undefined, { raw: '{' }),
      post('/api/guests/full/generate', undefined, { raw: '[]' }),
      post('/api/guests/full/generate', undefined, { rawRepeat: ['x', 600_000] }),
      post('/api/guests/full/generate', undefined, { raw: '{}', contentType: 'text/plain' }),
      post('/api/guests/full/files', undefined, { raw: '{' }),
      post('/api/guests/full/files', undefined, { raw: '[]' }),
      post('/api/guests/full/files', undefined, { rawRepeat: ['x', 12_500_000] }),
      post('/api/guests/full/files', undefined, { raw: '{}', contentType: 'text/plain' }),
    ],
  },
  {
    id: 'access broken upload',
    files: seededFull({ grants: GRANTS }),
    steps: [
      send('POST', '/api/guests/upload', { bytes: Buffer.from('not a zip').toString('base64'), contentType: 'application/json' }),
      send('POST', '/api/guests/upload', { bytes: Buffer.from('not a zip').toString('base64'), contentType: null }),
      send('POST', '/api/guests/upload', { bytesRepeat: [0, 70001, 0x78] }),
      send('POST', '/api/guests/full/service/transfer', { bytes: transferFrame({ method: 'GET', path: '/make' }), contentType: 'application/json' }),
      send('POST', '/api/guests/full/service/transfer', { bytes: transferFrame({ method: 'GET', path: '/make' }), contentType: null }),
      send('POST', '/api/guests/full/service/transfer', { bytes: Buffer.from([0, 0, 0, 9, 1, 2]).toString('base64') }),
      send('POST', '/api/guests/full/service/transfer', { bytes: transferFrame({ method: 'GET', path: '/make', bytes: true }, Buffer.from('abcd')) }),
      send('POST', '/api/guests/full/service/transfer', { bytes: transferFrame({ method: 'GET', path: 'https://example.com/x', bytes: true }, Buffer.from('a')) }),
    ],
  },
  ];
};
