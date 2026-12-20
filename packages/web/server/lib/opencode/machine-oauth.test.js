import { once } from 'node:events';
import { createServer } from 'node:http';
import express from 'express';
import request from 'supertest';
import { expect, it } from 'vitest';
import { markHubRequest } from '../upstreams/own-origin.js';
import { registerMachineOAuth } from './machine-oauth.js';

it('delivers a query callback once to the listener of the machine that started the pending attempt', async () => {
  const received = [];
  const listener = createServer((req, res) => {
    received.push(req.url);
    res.end('listener response');
  });
  listener.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  try {
    const redirect = `http://127.0.0.1:${listener.address().port}/sign-in`;
    const authorization = new URL('https://provider.invalid/authorize');
    authorization.searchParams.set('redirect_uri', redirect);
    authorization.searchParams.set('state', 'example-state');
    let status = 'pending';
    const machine = () => {
      const app = express();
      app.use(express.json(), (req, _res, next) => { markHubRequest(req, 'test-hub'); next(); });
      registerMachineOAuth(app, { readBody: async (req) => req.body }, async (_req, method) => Response.json({
        data: method === 'GET' ? { status } : { url: authorization.href, mode: 'auto', attemptID: 'example', time: { expires: Date.now() + 30_000 } },
      }), () => true);
      return request(app);
    };
    const node = machine();
    const start = '/api/integration/provider/connect/oauth';
    const complete = `${start}/example/callback`;
    const query = '?code=example-code&state=example-state';
    expect((await node.post(start).send({})).body.data.paste).toBe(true);
    await machine().post(complete).send({ code: redirect + query }).expect(410);
    await node.post(complete).send({ code: `${redirect}?code=example-code&state=other` }).expect(400);
    await node.post(complete).send({ code: `${redirect}#access_token=example` }).expect(400);
    const results = await Promise.all([1, 2].map(() => node.post(complete).send({ code: redirect + query })));
    expect(results.map((result) => result.status).sort()).toEqual([204, 410]);
    expect(received).toEqual([`/sign-in${query}`]);
    await node.post(start).send({});
    status = 'complete';
    await node.post(complete).send({ code: redirect + query }).expect(410);
    expect(received).toHaveLength(1);
  } finally {
    listener.closeAllConnections();
    await new Promise((resolve) => listener.close(resolve));
  }
});
