import http from 'node:http';
import net from 'node:net';
import { Duplex } from 'node:stream';

const PRIVATE_NAME_SUFFIXES = ['.localhost', '.local', '.internal', '.home.arpa', '.lan'];

const parseHostname = (hostHeader: string) => {
  try {
    const hostname = new URL(`http://${hostHeader.trim()}`).hostname.toLowerCase();
    return hostname.startsWith('[') && hostname.endsWith(']') ? hostname.slice(1, -1) : hostname;
  } catch {
    return null;
  }
};

const isPrivateName = (hostname: string) => {
  const name = hostname.endsWith('.') ? hostname.slice(0, -1) : hostname;
  return net.isIP(name) !== 0
    || !name.includes('.')
    || PRIVATE_NAME_SUFFIXES.some((suffix) => name.endsWith(suffix));
};

export const isRebindSafeHost = (hostHeader: string | undefined, trustedHostnames: ReadonlySet<string> = new Set()) => {
  if (hostHeader === undefined || hostHeader === '') return true;
  const hostname = parseHostname(hostHeader);
  if (!hostname) return false;
  return isPrivateName(hostname) || trustedHostnames.has(hostname);
};

const refusalText = (hostHeader: string | undefined) => {
  const name = parseHostname(hostHeader ?? '') ?? 'this name';
  return `OpenChamber without a UI password answers only on localhost or an IP address. Open it that way, or set a UI password to use it at ${name}.`;
};

const refuseRequest = (res: http.ServerResponse, text: string) => {
  res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff', Connection: 'close' });
  res.end(text);
};

export interface HostGuardOptions {
  isActive: () => boolean;
  trustedHostnames: ReadonlySet<string>;
  rejectUpgrade: (socket: Duplex, statusCode: number, reason: string) => void;
}

export const guardServerHosts = (server: http.Server, { isActive, trustedHostnames, rejectUpgrade }: HostGuardOptions) => {
  const emit: (event: string, ...args: unknown[]) => boolean = server.emit.bind(server);

  server.emit = (event: string, ...args: unknown[]): boolean => {
    if ((event !== 'request' && event !== 'upgrade') || !isActive()) return emit(event, ...args);
    const [req, target] = args;
    if (!(req instanceof http.IncomingMessage) || isRebindSafeHost(req.headers.host, trustedHostnames)) return emit(event, ...args);
    const text = refusalText(req.headers.host);
    if (target instanceof http.ServerResponse) refuseRequest(target, text);
    else if (target instanceof Duplex) rejectUpgrade(target, 403, text);
    return true;
  };
  return server;
};
