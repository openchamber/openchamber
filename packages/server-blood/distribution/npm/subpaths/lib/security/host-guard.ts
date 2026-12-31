import { IncomingMessage, ServerResponse } from 'node:http';
import { isIP } from 'node:net';
import { Duplex } from 'node:stream';
import { binding } from '../../native.js';
import type * as Host from '../../../contracts/lib/security/host-guard.js';

const privateName = binding<(name: string) => boolean>('origin.privateName');

function hostname(value: string) {
  try {
    return new URL(`http://${value.trim()}`).hostname.toLowerCase().replace(/^\[|\]$/g, '');
  } catch {
    return null;
  }
}

export const isRebindSafeHost: typeof Host.isRebindSafeHost = (value, trusted = new Set()) => {
  if (value === undefined || value === '') return true;
  const host = hostname(value);
  if (!host) return false;
  const name = host.replace(/\.$/, '');
  return !!isIP(name) || privateName(name) || trusted.has(host);
};

export const guardServerHosts: typeof Host.guardServerHosts = (server, { isActive, trustedHostnames, rejectUpgrade }) => {
  const emit = server.emit.bind(server);
  server.emit = (event: string, ...args: unknown[]) => {
    const [req, target] = args;
    if ((event !== 'request' && event !== 'upgrade') || !isActive() || !(req instanceof IncomingMessage)
        || isRebindSafeHost(req.headers.host, trustedHostnames)) return emit(event, ...args);
    const name = hostname(req.headers.host ?? '') ?? 'this name';
    const message = `OpenChamber without a UI password answers only on localhost or an IP address. Open it that way, or set a UI password to use it at ${name}.`;
    if (target instanceof ServerResponse) {
      target.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff', Connection: 'close' });
      target.end(message);
    } else if (target instanceof Duplex) rejectUpgrade(target, 403, message);
    return true;
  };
  return server;
};
