import { IncomingMessage } from 'node:http';
import { Socket } from 'node:net';
import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { withBasePathRequestRewrite, withBasePathUpgradeRewrite } from './base-path-runtime.js';

describe('base path request runtime', () => {
  it('strips the prefix from HTTP URLs before the first route reads them', async () => {
    const app = withBasePathRequestRewrite(express(), { OPENCHAMBER_BASE_PATH: '/openchamber' });
    app.get('/api/version', (req, res) => res.json({ path: req.path, originalUrl: req.originalUrl }));

    const response = await request(app).get('/openchamber/api/version?probe=1');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ path: '/api/version', originalUrl: '/api/version?probe=1' });
  });

  it('strips the prefix before the upgrade dispatcher runs', () => {
    let seen = '';
    const handler = withBasePathUpgradeRewrite((req) => {
      seen = req.url ?? '';
    }, { OPENCHAMBER_BASE_PATH: '/openchamber' });

    handler(
      Object.assign(new IncomingMessage(new Socket()), { url: '/openchamber/api/terminal/ws?s=1' }),
      new Socket(),
      Buffer.alloc(0),
    );

    expect(seen).toBe('/api/terminal/ws?s=1');
  });

  it('leaves requests at the origin root untouched', async () => {
    const app = withBasePathRequestRewrite(express(), {});
    app.get('/api/version', (req, res) => res.json({ path: req.path }));

    const response = await request(app).get('/api/version');

    expect(response.body).toEqual({ path: '/api/version' });
  });
});
