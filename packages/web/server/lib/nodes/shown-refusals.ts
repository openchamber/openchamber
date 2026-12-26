import type { WebSocket } from 'ws';
import { z } from 'zod';

import { createTerminalWsControlFrame, readTerminalWsControlFrame } from '../terminal/terminal-ws-protocol.js';
import type { UpstreamFailure } from '../upstreams/contracts.js';

const REQUEST_WAIT_MS = 15_000;
const HTTP_REQUEST = /^[A-Z]+ \S+ HTTP\/1\.[01]\r\n/;

export const refusalPage = (request: Buffer, message: string) => {
  if (!HTTP_REQUEST.test(request.toString('latin1'))) return null;
  const body = Buffer.from(message, 'utf8');
  return Buffer.concat([Buffer.from([
    'HTTP/1.1 502 Bad Gateway',
    'Content-Type: text/plain; charset=utf-8',
    `Content-Length: ${body.length}`,
    'Cache-Control: no-store',
    'Connection: close',
    '\r\n',
  ].join('\r\n'), 'latin1'), body]);
};

const terminalMessage = z.object({ t: z.string(), s: z.string().optional() });

export const showInTerminal = (client: WebSocket, { code, message }: UpstreamFailure, isOver: () => boolean) => {
  client.on('error', () => undefined);
  client.on('message', (data) => {
    if (isOver()) {
      client.close(1012, 'The machine has another route now');
      return;
    }
    const asked = terminalMessage.safeParse(readTerminalWsControlFrame(data)).data;
    if (asked?.t === 'ping') client.send(createTerminalWsControlFrame({ t: 'pong', v: 3 }));
    if (asked?.t === 'attach' && asked.s) client.send(createTerminalWsControlFrame({ t: 'error', v: 3, s: asked.s, code, message, fatal: false }));
  });
};

export const showInPreview = (client: WebSocket, { code, message }: UpstreamFailure) => {
  const timer = setTimeout(() => client.terminate(), REQUEST_WAIT_MS);
  timer.unref();
  client.on('error', () => undefined);
  client.once('close', () => clearTimeout(timer));
  client.once('message', (data) => {
    const page = Buffer.isBuffer(data) ? refusalPage(data, message) : null;
    if (page) client.send(page);
    client.close(1011, code);
  });
};
