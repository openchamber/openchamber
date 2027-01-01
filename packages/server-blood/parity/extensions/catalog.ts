// Installed extension list and the files an extension serves.
import { packageOf, simple, full, seedFiles, withFiles, pluginKeyFile } from './fixtures.ts';
import { everyone, get, post, put, del, send, type Scene } from './scenes.ts';

const image = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6" fill="currentColor"/></svg>\n';

export const catalog = (): Scene[] => [
  {
    id: 'catalog list',
    files: seedFiles('simple', { name: 'Simple' }, {}, { grants: [] }),
    steps: [
      ...everyone(get('/api/guests')),
      get('/api/guests'),
      get('/api/guests', { headers: { 'x-forwarded-host': 'example.com', 'x-forwarded-proto': 'https' } }),
    ],
  },
  {
    id: 'catalog list full approved',
    files: withFiles(seedFiles('full', {
      name: 'Full', capabilities: ['prompt', 'sessions', 'files', 'model', 'workflows', 'microphone', 'notify'],
      service: true, surface: true, marks: true, mentions: true, inlineWidgets: true, opencodePlugin: true, sessionEvents: true,
      integration: 'oauth', settings: true, filesystem: ['/p/home/files/**', '~/.config/guest/**'], origins: ['https://fonts.example.com'], urlSchemes: ['slack'],
      page: true, status: true, attach: true, background: true,
    }, {}, {
      grants: ['prompt', 'sessions', 'files', 'model', 'workflows', 'microphone', 'notify', 'service', 'network', 'filesystem', 'origins', 'urlSchemes', 'transcript', 'opencodePlugin', 'inlineWidgets', 'marks'],
      folders: ['/p/home/files', '/p/project'], storageId: '11111111-1111-4111-8111-111111111111', notifyEnabled: true,
    }), pluginKeyFile()),
    steps: [
      put('/api/guests/full/capabilities', { granted: ['prompt', 'sessions', 'files', 'model', 'workflows', 'microphone', 'notify', 'service', 'network', 'filesystem', 'origins', 'urlSchemes', 'transcript', 'opencodePlugin', 'inlineWidgets', 'marks'], urlSchemes: ['slack'] }),
      get('/api/guests'),
      get('/api/guests/marks'),
      get('/api/guests/sync-removals'),
    ],
  },
  {
    id: 'catalog list broken store',
    files: { 'data/extensions.json': '{broken' },
    steps: [get('/api/guests'), get('/api/guests/simple/oauth/status')],
  },
  {
    id: 'catalog list missing folder',
    files: { 'data/extensions.json': JSON.stringify({ paths: ['/p/ext/missing'], sources: {} }) },
    steps: [get('/api/guests'), get('/api/guests/missing/oauth/status')],
  },
  {
    id: 'catalog assets by role',
    files: withFiles(seedFiles('simple', { name: 'Simple' }), { 'project/readme.txt': 'project file\n' }),
    steps: [
      ...everyone(get('/api/guests/simple/logo.svg')),
      ...everyone(get('/api/guests/simple/logo.svg?theme=dark')),
      get('/api/guests/simple/logo.svg?theme=light'),
      get('/api/guests/simple/logo.svg?theme=unknown'),
      get('/api/guests/simple/icon.svg'),
      get('/api/guests/simple/index.html'),
      get('/api/guests/simple/index.html?oc_url_token=token-1'),
      get('/api/guests/simple/main.js'),
      get('/api/guests/simple/style.css'),
      get('/api/guests/simple/package.json'),
      get('/api/guests/simple/data/items.json'),
      get('/api/guests/simple/missing.txt'),
      get('/api/guests/simple/'),
      get('/api/guests/simple/..%2Fsimple%2Ftext.txt'),
      get('/api/guests/simple/%2e%2e%2f..%2fproject%2freadme.txt'),
      get('/api/guests/unknown/text.txt'),
      get('/api/guests/unknown/index.html'),
      get('/api/guests/simple/logo.svg', { headers: { host: 'bad host' } }),
      get('/api/guests/simple/logo.svg', { headers: { 'x-forwarded-host': 'example.com' } }),
      get('/api/guests/simple/logo.svg', { headers: { 'x-forwarded-proto': 'https', 'x-forwarded-host': 'example.com' } }),
      send('POST', '/api/guests/simple/logo.svg'),
    ],
  },
  {
    id: 'catalog asset page header',
    files: seedFiles('simple', { name: 'Simple', page: true, status: true, attach: true, background: true }),
    steps: [
      get('/api/guests/simple/index.html'),
      get('/api/guests/simple/pages/page.html'),
      get('/api/guests/simple/bg/index.html'),
      get('/api/guests/simple/attach.html'),
      get('/api/guests/simple/status/index.html'),
      get('/api/guests/simple/package.json', { headers: { host: '[::1]:40' } }),
    ],
  },

  {
    id: 'catalog folders',
    files: withFiles(seedFiles('full', { name: 'Full', service: true, surface: true, page: true, status: true, attach: true, background: true, capabilities: ['files'] }, {}, { grants: [] }), pluginKeyFile()),
    steps: [
      put('/api/guests/full/capabilities', { granted: ['files', 'service'] }),
      put('/api/guests/full/folders', { folders: ['~/work', '/p/project', '/p/project/'] }),
      get('/api/guests'),
      put('/api/guests/full/folders', { folders: [] }),
      get('/api/guests'),
      put('/api/guests/full/folders', { folders: ['relative'] }),
      put('/api/guests/full/folders', { folders: ['/p/x', '/p/y', '/p/z', '/p/a', '/p/b', '/p/c', '/p/d', '/p/e', '/p/f', '/p/g', '/p/h', '/p/i', '/p/j', '/p/k', '/p/l', '/p/m', '/p/n'] }),
      put('/api/guests/full/folders', { folders: Array(16).fill('/p/same') }),
      put('/api/guests/full/folders', { folders: ['/p/' + 'a'.repeat(600)] }),
      put('/api/guests/full/folders', { folders: ['/p/a\u0000b'] }),
      put('/api/guests/full/folders', {}),
      put('/api/guests/full/folders', undefined, { raw: '{' }),
      put('/api/guests/unknown/folders', { folders: ['/p'] }),
    ],
  },
  {
    id: 'catalog asset extra requests',
    files: seedFiles('simple', { name: 'Simple' }),
    steps: [
      get('/api/guests'),
      put('/api/guests/simple/enabled', { enabled: false }),
      get('/api/guests/simple/logo.svg'),
      get('/api/guests/simple/index.html'),
      put('/api/guests/simple/enabled', { enabled: true }),
      get('/api/guests/simple/logo.svg'),
    ],
  },
];
