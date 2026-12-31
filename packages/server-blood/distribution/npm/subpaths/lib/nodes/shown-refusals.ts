import { z } from 'zod';
import { createTerminalWsControlFrame as frame, readTerminalWsControlFrame as read } from '../terminal/terminal-ws-protocol.js';
import type * as Show from '../../../contracts/lib/nodes/shown-refusals.js';

export const refusalPage: typeof Show.refusalPage = (request, message) => {
  if (!/^[A-Z]+ \S+ HTTP\/1\.[01]\r\n/.test(request.toString('latin1'))) return null;
  const body = Buffer.from(message);
  const response = `HTTP/1.1 502 Bad Gateway\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: ${body.length}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n`;
  return Buffer.concat([Buffer.from(response, 'latin1'), body]);
};

const control = z.object({ t: z.string(), s: z.string().optional() });
export const showInTerminal: typeof Show.showInTerminal = (client, { message, code }, isOver) => {
  client.on('error', () => undefined);
  client.on('message', data => {
    if (isOver()) return client.close(1012, 'The machine has another route now');
    const request = control.safeParse(read(data)).data;
    if (request?.t === 'ping') client.send(frame({ t: 'pong', v: 3 }));
    if (request?.t === 'attach' && request.s) {
      client.send(frame({ t: 'error', v: 3, s: request.s, code, message, fatal: false }));
    }
  });
};

export const showInPreview: typeof Show.showInPreview = (client, { message, code }) => {
  const expiry = setTimeout(() => client.terminate(), 15_000);
  expiry.unref();
  client.on('error', () => undefined);
  client.once('close', () => clearTimeout(expiry));
  client.once('message', data => {
    const body = Buffer.isBuffer(data) && refusalPage(data, message);
    if (body) client.send(body);
    client.close(1011, code);
  });
};
