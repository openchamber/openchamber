import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { rememberGuestPluginSecretKeys } from '../guests/opencode-plugin-options.js';
import { registerMachineConfigView } from './machine-config-view.js';

const documents = [
  { type: 'directory', path: '/config' },
  {
    type: 'document',
    path: '/run/opencode.managed.json',
    info: {
      plugins: [
        '/own/plugin',
        { package: '/ext/plugin', options: { endpoint: 'https://api.example.com', apiKey: 'substituted-secret' } },
        { package: '/user/plugin', options: { apiKey: 'users-own-entry' } },
      ],
    },
  },
];

describe('GET /api/config', () => {
  it('passes OpenCode config through until an extension plugin has a secret, then leaves that secret out', async () => {
    const reads = [];
    const app = express();
    registerMachineConfigView(app, async (_req, _method, path) => {
      reads.push(path);
      return Response.json(documents);
    });
    app.use((req, res) => res.json({ proxied: req.path }));

    expect((await request(app).get('/api/config').expect(200)).body).toEqual({ proxied: '/api/config' });

    rememberGuestPluginSecretKeys('/ext/plugin', ['apiKey']);
    for (const path of ['/api/config?directory=%2Fproject', '//api//Config']) {
      const body = (await request(app).get(path).expect(200)).body;
      expect(body[1].info.plugins).toEqual([
        '/own/plugin',
        { package: '/ext/plugin', options: { endpoint: 'https://api.example.com' } },
        { package: '/user/plugin', options: { apiKey: 'users-own-entry' } },
      ]);
      expect(JSON.stringify(body)).not.toContain('substituted-secret');
    }
    expect(reads).toEqual(['/api/config?directory=%2Fproject', '/api/config']);
    expect((await request(app).get('/api/config/shell').expect(200)).body).toEqual({ proxied: '/api/config/shell' });
  });
});
