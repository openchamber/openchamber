import http from 'node:http';
import net from 'node:net';

import { afterEach, expect, it, vi } from 'vitest';
import WebSocket from 'ws';

import { openWsUpstream } from './upstream-socket.js';

const closed = [];

class DialsAgain extends WebSocket {
  constructor(url, protocols, { createConnection: _ignored, ...options }) {
    super(url, protocols, options);
    closed.push(new Promise((done) => { this.once('close', done); }));
  }
}

let server;
afterEach(() => new Promise((done) => { server.close(done); }));

it('sends no token when the runtime dials again and leaves the checked connection aside', async () => {
  const dialed = vi.fn();
  const authorizations = [];
  server = http.createServer();
  server.on('upgrade', (req, socket) => {
    authorizations.push(req.headers.authorization);
    socket.destroy();
  });
  await new Promise((ready) => { server.listen(0, '127.0.0.1', ready); });
  const { port } = server.address();
  await expect(openWsUpstream({
    url: `ws://127.0.0.1:${port}/api/terminal`,
    protocols: [],
    headers: { authorization: 'Bearer oc_client_hub' },
    createConnection: () => {
      dialed();
      return net.connect(port, '127.0.0.1');
    },
  }, DialsAgain)).rejects.toMatchObject({ code: 'bun_outdated', message: expect.stringContaining('Update Bun to 1.4.4 or later') });
  await Promise.all(closed);
  expect(dialed).not.toHaveBeenCalled();
  expect(authorizations).toEqual([]);
});
