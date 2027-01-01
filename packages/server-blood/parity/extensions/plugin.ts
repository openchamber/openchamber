// An extension's OpenCode plugin options and its entry in the global config.
import { seedFiles, seeds, simple, withFiles, pluginKeyFile } from './fixtures.ts';
import { del, get, patch, post, put, type Scene } from './scenes.ts';

const app = (id: string, more: Record<string, unknown> = {}) => seedFiles(id, { name: id, opencodePlugin: true, ...more } as never, {}, { grants: [], storageId: '44444444-4444-4444-8444-444444444444' });
const grant = (id = 'plugin') => put(`/api/guests/${id}/capabilities`, { granted: ['opencodePlugin'] });

export const plugin = (): Scene[] => [
  {
    id: 'plugin options and global config',
    files: withFiles(app('plugin'), pluginKeyFile()),
    steps: [
      get('/api/guests'),
      get('/api/guests/plugin/opencode-plugin/options'),
      post('/api/guests/plugin/opencode-plugin/global-config'),
      grant(),
      post('/api/guests/plugin/opencode-plugin/global-config'),
      post('/api/guests/plugin/opencode-plugin/global-config'),
      get('/api/guests'),
      get('/api/guests/plugin/opencode-plugin/options'),
      put('/api/guests/plugin/opencode-plugin/options', { options: { endpoint: 'https://custom.example.com', maxRetries: 5, verbose: true, tone: 'detailed' } }),
      get('/api/guests/plugin/opencode-plugin/options'),
      put('/api/guests/plugin/opencode-plugin/options', { options: { maxRetries: 99 } }),
      put('/api/guests/plugin/opencode-plugin/options', { options: { tone: 'unknown' } }),
      put('/api/guests/plugin/opencode-plugin/options', { options: { extraTag: 'x' } }),
      put('/api/guests/plugin/opencode-plugin/options', { options: { verbose: 'yes' } }),
      put('/api/guests/plugin/opencode-plugin/options', { options: { maxRetries: 1.5 } }),
      put('/api/guests/plugin/opencode-plugin/options', { options: { endpoint: '{env:NOT_DEFINED}' } }),
      put('/api/guests/plugin/opencode-plugin/options', { unset: ['extraTag'] }),
      put('/api/guests/plugin/opencode-plugin/options', { options: { apiKey: 'sk-secret' } }),
      get('/api/guests/plugin/opencode-plugin/options'),
      put('/api/guests/plugin/opencode-plugin/options', { replace: true, options: { tone: 'concise' } }),
      get('/api/guests/plugin/opencode-plugin/options'),
      put('/api/guests/plugin/opencode-plugin/options', { unset: ['tone'] }),
      get('/api/guests/plugin/opencode-plugin/options'),
      put('/api/guests/plugin/opencode-plugin/options', { options: { endpoint: 'https://second.example.com' }, replace: true, unset: ['verbose'] }),
      get('/api/guests/plugin/opencode-plugin/options'),
      put('/api/guests/plugin/opencode-plugin/options', {}),
      put('/api/guests/plugin/opencode-plugin/options', { options: {}, replace: true }),
      get('/api/guests/plugin/opencode-plugin/options'),
      put('/api/guests/plugin/opencode-plugin/options', undefined, { raw: '{' }),
      put('/api/guests/plugin/opencode-plugin/options', undefined, { raw: '[]' }),
      put('/api/guests/plugin/enabled', { enabled: false }),
      post('/api/guests/plugin/opencode-plugin/global-config'),
      put('/api/guests/plugin/opencode-plugin/options', { options: { verbose: true } }),
      get('/api/guests/plugin/opencode-plugin/options'),
      put('/api/guests/plugin/enabled', { enabled: true }),
      put('/api/guests/plugin/capabilities', { granted: [] }),
      post('/api/guests/plugin/opencode-plugin/global-config'),
      get('/api/guests/plugin/opencode-plugin/options'),
    ],
  },
  {
    id: 'plugin absent and unknown',
    files: withFiles(seeds([{ id: 'plain', options: { name: 'plain' } }, { id: 'gone', options: { name: 'gone', opencodePlugin: true }, extra: { storageId: '44444444-4444-4444-8444-444444444444' } }]), pluginKeyFile()),
    steps: [
      get('/api/guests/plain/opencode-plugin/options'),
      put('/api/guests/plain/opencode-plugin/options', { options: {} }),
      post('/api/guests/plain/opencode-plugin/global-config'),
      get('/api/guests/unknown/opencode-plugin/options'),
      put('/api/guests/unknown/opencode-plugin/options', { options: {} }),
      post('/api/guests/unknown/opencode-plugin/global-config'),
      get('/api/guests/gone/opencode-plugin/options'),
      del('/api/guests/gone'),
      get('/api/guests/gone/opencode-plugin/options'),
      post('/api/guests/gone/opencode-plugin/global-config'),
    ],
  },
];
