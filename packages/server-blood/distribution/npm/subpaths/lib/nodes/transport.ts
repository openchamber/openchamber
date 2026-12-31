import dns from 'node:dns';
import { mkdirSync } from 'node:fs';
import type { OutgoingHttpHeaders } from 'node:http';
import net from 'node:net';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import tls from 'node:tls';
import type * as API from '../../../contracts/lib/nodes/transport.js';
import { parseJsonOrNull, readAnswerBytes, readAnswerText } from '../../machine-answer.js';
import { openCommandStream } from '../spaces/run-command.js';
import { failureCode, failureMessage, NodeError } from './errors.js';
import { createMachineSockets, quiet, type Dial } from './machine-sockets.js';
import { openWsUpstream } from './upstream-socket.js';
export type * from '../../../contracts/lib/nodes/transport.js';
export { nodeTimedOut, withinDeadline } from '../../machine-deadline.js';
export { parseJsonOrNull, readAnswerBytes, readAnswerText };

const destinationPattern = /^(?:([\w.-]+)@)?([\w.-]+|\[[\da-fA-F:.]+\])(?::(\d{1,5}))?$/;
const unbracket = (name: string) => name.replace(/^\[|\]$/g, '');
export function parseSshDestination(destination: string) {
  const parts = destinationPattern.exec(destination.trim());
  if (!parts?.[2] || parts[2].startsWith('-')) return null;
  const port = parts[3] ? Number(parts[3]) : null;
  if (port !== null && (port < 1 || port > 65535)) return null;
  return { host: unbracket(parts[2]), user: parts[1] ?? null, port };
}
function master(directory: string | null) {
  if (!directory || process.platform === 'win32' || Buffer.byteLength(join(directory, 'x'.repeat(40))) > 100) return [];
  try { mkdirSync(directory, { recursive: true, mode: 0o700 }); }
  catch { return []; }
  return ['-o', 'ControlMaster=auto', '-o', `ControlPath=${join(directory, '%C')}`, '-o', 'ControlPersist=60'];
}
export const sshArgs: typeof API.sshArgs = (destination, directory, options, command) => {
  const parsed = parseSshDestination(destination);
  if (!parsed) throw new NodeError('invalid_destination', 'Use user@host or host, with an optional :port');
  const args = ['-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=accept-new', '-o', 'ConnectTimeout=10',
    '-o', 'ServerAliveInterval=15', ...master(directory)];
  if (parsed.user) args.push('-l', parsed.user);
  if (parsed.port) args.push('-p', String(parsed.port));
  args.push(...options, '--', parsed.host);
  if (command !== null) args.push(command);
  return args;
};
const local = new net.BlockList();
for (const [address, bits] of [['127.0.0.0', 8], ['10.0.0.0', 8], ['172.16.0.0', 12],
  ['192.168.0.0', 16], ['100.64.0.0', 10], ['169.254.0.0', 16]] as const) local.addSubnet(address, bits);
export const isPrivateAddress = (address: string) => net.isIPv4(address) ? local.check(address)
  : /^(?:::1$|fc|fd|fe80:|::ffff:127\.)/i.test(address);
const httpsRequired = () => new NodeError('https_required', 'Over plain http the hub talks only to an address on your own network');
const lookup: net.LookupFunction = (name, options, done) => {
  dns.lookup(name, { ...options, all: true }, (error, records) => {
    if (error) return done(error, []);
    const first = records[0];
    if (!first || records.some(record => !isPrivateAddress(record.address))) return done(httpsRequired(), []);
    if (options.all) done(null, records);
    else done(null, first.address, first.family);
  });
};
export const withoutCredentials: typeof API.withoutCredentials = headers =>
  Object.fromEntries(Object.entries(headers).filter(([name]) => !/^(cookie|authorization)$/i.test(name)));
export const nodeRequestSignal: typeof API.nodeRequestSignal = (ms, signal) => {
  if (!ms || ms < 0) return signal;
  const expiry = AbortSignal.timeout(ms);
  return signal ? AbortSignal.any([signal, expiry]) : expiry;
};
function unreachable(error: Error): never {
  if (error instanceof NodeError) throw error;
  throw new NodeError('node_unreachable', `The machine could not be reached: ${failureMessage(error)}`, { cause: failureCode(error) });
}
const handshake = 15000;
function connection(host: string, origin: string, dial: Dial, route: OutgoingHttpHeaders = {}, bare = false): API.RouteConnection {
  const authority = new URL(origin).host;
  const pool = createMachineSockets({
    dial, headers: { ...(bare ? withoutCredentials(route) : route), host: authority }, bareHeaders: bare ? { host: authority } : null,
  });
  return {
    host, close: pool.close, expect: pool.expect,
    async request({ path, method, headers, body = null, timeoutMs, signal }) {
      const outgoing: OutgoingHttpHeaders = { ...route, ...headers, host: authority, 'accept-encoding': 'identity' };
      if (Buffer.isBuffer(body)) outgoing['content-length'] = String(body.length);
      if (body instanceof Readable) body.on('error', () => undefined);
      const response = await pool.request({ path, method, body, headers: outgoing, signal: nodeRequestSignal(timeoutMs, signal) }).catch(unreachable);
      return { status: response.statusCode ?? 0, headers: response.headers, body: response };
    },
    async openSocket(target) {
      const stream = await pool.hand(handshake).catch(unreachable);
      if (stream instanceof net.Socket) stream.setTimeout(handshake);
      try {
        return await openWsUpstream({
          url: origin.replace(/^http/, 'ws') + target.pathWithQuery, protocols: target.protocols, compress: target.compress,
          headers: { ...route, ...target.headers, ...(target.sendOrigin && { origin }) }, createConnection: () => stream,
        });
      } catch (error) { stream.destroy(); throw error; }
    },
  };
}
function direct(url: string, headers?: OutgoingHttpHeaders, window = false) {
  const address = new URL(url);
  const host = unbracket(address.hostname);
  const secure = address.protocol === 'https:';
  const port = address.port ? Number(address.port) : secure ? 443 : 80;
  if (!window && !secure && net.isIP(host) && !isPrivateAddress(host)) throw httpsRequired();
  let session: Buffer | undefined;
  function dial() {
    if (!secure) return quiet(net.connect({ host, port, lookup: window ? dns.lookup : lookup,
      keepAlive: true, keepAliveInitialDelay: 1000, noDelay: true }));
    const socket = quiet(tls.connect({ host, port, servername: net.isIP(host) ? '' : host, ALPNProtocols: ['http/1.1'], session }));
    socket.on('session', value => { session = value; });
    socket.on('error', () => { session = undefined; });
    socket.once('secureConnect', () => socket.setNoDelay().setKeepAlive(true, 1000));
    return socket;
  }
  return connection(address.host, `${address.protocol}//${address.host}`, dial, headers, window);
}
export const openWindowConnection: typeof API.openWindowConnection = ({ url, headers, serverId }) => {
  const client = direct(url, headers, true);
  if (serverId) client.expect?.(serverId);
  return client;
};
export const openRouteConnection: typeof API.openRouteConnection = (route, context) => {
  switch (route.kind) {
    case 'relay': return context.relay.connection(route);
    case 'direct': return direct(route.url, route.headers);
    case 'forward': return connection('openchamber-ssh-forward', 'http://127.0.0.1', async () => {
      const port = await context.forward?.(route.hostId);
      if (port == null) throw new NodeError('ssh_not_connected', 'Connect this machine over SSH in the desktop app to see its sessions here');
      return quiet(net.connect({ host: '127.0.0.1', port, noDelay: true, keepAlive: true }));
    });
    case 'ssh': {
      const host = `127.0.0.1:${route.port}`;
      const args = sshArgs(route.destination, context.controlDirectory, ['-W', host], null);
      return connection(host, `http://${host}`, () => quiet(openCommandStream('ssh', args)));
    }
  }
};
export const sendToNode: typeof API.sendToNode = async (client, { method = 'GET', path, headers, body = null, timeoutMs, signal }) => {
  const payload = body === null ? null : Buffer.from(body);
  const response = await client.request({ method, path, body: payload, signal, timeoutMs,
    headers: { ...headers, ...(payload && { 'content-type': 'application/json' }) } });
  return { status: response.status, headers: response.headers, text: await readAnswerText(response.body) };
};
export const parseJsonAnswer: typeof API.parseJsonAnswer = (answer, schema) => {
  try {
    const result = schema.safeParse(JSON.parse(answer.text));
    return result.success ? result.data : null;
  }
  catch { return null; }
};
