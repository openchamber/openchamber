import dns from 'node:dns';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import path from 'node:path';
import type { OutgoingHttpHeaders } from 'node:http';
import type { Duplex } from 'node:stream';

import type { z } from 'zod';

import { openCommandStream } from '../spaces/run-command.js';
import { NodeError, failureCode, failureMessage } from './errors.js';
import type { NodeRoute, SshRoute } from './registry.js';

const MAX_SOCKETS_PER_NODE = 8;
const FREE_SOCKET_TIMEOUT_MS = 4_000;
const MAX_ANSWER_BYTES = 8 * 1024 * 1024;
const SSH_CONNECT_TIMEOUT_SECONDS = 10;

type ConnectionCallback = (...result: [error: Error] | [error: null, stream: Duplex]) => void;

export interface NodeAnswer {
  status: number;
  headers: http.IncomingHttpHeaders;
  text: string;
}

export interface NodeRequest {
  method?: string;
  path: string;
  headers?: OutgoingHttpHeaders;
  body?: string | null;
  timeoutMs: number;
}

export interface RouteConnection {
  agent: http.Agent;
  host: string;
  hostname: string;
  port: number;
  secure: boolean;
  privateOnly: boolean;
  close: () => void;
}

const SSH_DESTINATION = /^(?:([A-Za-z0-9._-]+)@)?([A-Za-z0-9._-]+|\[[0-9A-Fa-f:.]+\])(?::(\d{1,5}))?$/;

export const parseSshDestination = (destination: string) => {
  const match = SSH_DESTINATION.exec(destination.trim());
  if (!match?.[2] || match[2].startsWith('-')) return null;
  const port = match[3] === undefined ? null : Number(match[3]);
  if (port !== null && (port < 1 || port > 65_535)) return null;
  return { user: match[1] ?? null, host: match[2].replace(/^\[|\]$/g, ''), port };
};

const SOCKET_PATH_BYTES = 100;
const CONTROL_HASH_CHARACTERS = 40;

const usableControlDirectory = (directory: string | null) => {
  if (!directory || process.platform === 'win32') return null;
  if (Buffer.byteLength(path.join(directory, 'x'.repeat(CONTROL_HASH_CHARACTERS))) > SOCKET_PATH_BYTES) return null;
  try {
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    return directory;
  } catch {
    return null;
  }
};

export const sshArgs = (destination: string, controlDirectory: string | null, options: string[], remoteCommand: string | null) => {
  const parsed = parseSshDestination(destination);
  if (!parsed) throw new NodeError('invalid_destination', 'Use user@host or host, with an optional :port');
  const directory = usableControlDirectory(controlDirectory);
  const control = directory
    ? ['-o', 'ControlMaster=auto', '-o', `ControlPath=${path.join(directory, '%C')}`, '-o', 'ControlPersist=60']
    : [];
  return [
    '-o', 'BatchMode=yes',
    '-o', `ConnectTimeout=${SSH_CONNECT_TIMEOUT_SECONDS}`,
    '-o', 'ServerAliveInterval=15',
    ...control,
    ...(parsed.user ? ['-l', parsed.user] : []),
    ...(parsed.port ? ['-p', String(parsed.port)] : []),
    ...options,
    '--', parsed.host,
    ...(remoteCommand === null ? [] : [remoteCommand]),
  ];
};

export const isPrivateAddress = (address: string) => {
  if (net.isIPv4(address)) {
    const [a = 0, b = 0] = address.split('.').map(Number);
    return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254);
  }
  const lower = address.toLowerCase();
  return lower === '::1' || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80:') || lower.startsWith('::ffff:127.');
};

type LookupCallback = (error: NodeJS.ErrnoException | null, address: string | dns.LookupAddress[], family?: number) => void;

const privateOnlyLookup = (hostname: string, options: dns.LookupOptions, callback: LookupCallback) => {
  dns.lookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) {
      callback(error, []);
      return;
    }
    if (addresses.length === 0 || !addresses.every((entry) => isPrivateAddress(entry.address))) {
      callback(new NodeError('https_required', 'Over plain http the hub talks only to an address on your own network'), []);
      return;
    }
    if (options.all) callback(null, addresses);
    else callback(null, addresses[0]?.address ?? '', addresses[0]?.family);
  });
};

const directConnection = (url: string): RouteConnection => {
  const parsed = new URL(url);
  const secure = parsed.protocol === 'https:';
  const Agent = secure ? https.Agent : http.Agent;
  const literal = parsed.hostname.replace(/^\[|\]$/g, '');
  if (!secure && net.isIP(literal) && !isPrivateAddress(literal)) throw new NodeError('https_required', 'Over plain http the hub talks only to an address on your own network');
  const agent = new Agent({ keepAlive: true, maxSockets: MAX_SOCKETS_PER_NODE, timeout: FREE_SOCKET_TIMEOUT_MS });
  const port = parsed.port ? Number(parsed.port) : secure ? 443 : 80;
  return { agent, host: parsed.host, hostname: literal, port, secure, privateOnly: !secure, close: () => agent.destroy() };
};

const sshConnection = (route: SshRoute, controlDirectory: string | null): RouteConnection => {
  const agent = new http.Agent({ keepAlive: true, maxSockets: MAX_SOCKETS_PER_NODE, timeout: FREE_SOCKET_TIMEOUT_MS });
  const args = sshArgs(route.destination, controlDirectory, ['-W', `127.0.0.1:${route.port}`], null);
  Object.assign(agent, {
    createConnection(_options: http.ClientRequestArgs, callback: ConnectionCallback) {
      try {
        callback(null, openCommandStream('ssh', args));
      } catch (error) {
        callback(error instanceof Error ? error : new Error(String(error)));
      }
    },
  });
  return { agent, host: `127.0.0.1:${route.port}`, hostname: '127.0.0.1', port: route.port, secure: false, privateOnly: false, close: () => agent.destroy() };
};

export const openRouteConnection = (route: NodeRoute, controlDirectory: string | null): RouteConnection => (
  route.kind === 'direct' ? directConnection(route.url) : sshConnection(route, controlDirectory)
);

export const sendToNode = (connection: RouteConnection, { method = 'GET', path: requestPath, headers = {}, body = null, timeoutMs }: NodeRequest) => new Promise<NodeAnswer>((resolve, reject) => {
  const transport = connection.secure ? https : http;
  const payload = body === null ? null : Buffer.from(body, 'utf8');
  const requestHeaders: OutgoingHttpHeaders = { ...headers, host: connection.host, 'accept-encoding': 'identity' };
  if (payload) {
    requestHeaders['content-type'] = 'application/json';
    requestHeaders['content-length'] = String(payload.length);
  }
  const options: http.RequestOptions = { agent: connection.agent, hostname: connection.hostname, port: connection.port, method, path: requestPath, headers: requestHeaders, timeout: timeoutMs };
  if (connection.privateOnly) options.lookup = privateOnlyLookup;
  const request = transport.request(options, (response) => {
    const chunks: Buffer[] = [];
    let received = 0;
    response.on('data', (chunk: Buffer) => {
      received += chunk.length;
      if (received > MAX_ANSWER_BYTES) {
        response.destroy(new NodeError('node_answer_too_large', 'The machine sent more than the hub reads'));
        return;
      }
      chunks.push(chunk);
    });
    response.on('end', () => resolve({ status: response.statusCode ?? 0, headers: response.headers, text: Buffer.concat(chunks).toString('utf8') }));
    response.on('error', reject);
  });
  request.on('timeout', () => request.destroy(new NodeError('node_unreachable', 'The machine did not answer in time')));
  request.on('error', (error) => reject(error instanceof NodeError ? error : new NodeError('node_unreachable', `The machine could not be reached: ${failureMessage(error)}`, { cause: failureCode(error) })));
  request.end(payload ?? undefined);
});

export const parseJsonAnswer = <Parsed,>(answer: NodeAnswer, schema: z.ZodType<Parsed>): Parsed | null => {
  try {
    const parsed = schema.safeParse(JSON.parse(answer.text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
};
