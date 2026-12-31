import http, { type ClientRequest, type IncomingHttpHeaders } from 'node:http';
import https from 'node:https';
import express from 'express';
import { binding } from './native.js';
import { decodeDirectoryHeader } from './lib/shared/directory-header.js';
import { isString } from './lib/shared/object-guards.js';
import type { Request, Response } from './lib/shared/http-contracts.js';
import type * as API from '../contracts/lib/opencode/proxy.js';

type Body = Request['body'];
const bodyKind = binding<(method: string | undefined, body: Body, type: string, sent: boolean) => '' | 'json' | 'form' | 'text'>('core.gatewayBody');
const form = binding<(body: Body, params: URLSearchParams) => string>('core.gatewayForm');
const clean = binding<(target: string | null) => string | null>('core.gatewayTarget');

export const normalizeForwardedDirectoryHeaders: typeof API.normalizeForwardedDirectoryHeaders = headers => {
  const fields: IncomingHttpHeaders = headers;
  const directory = fields?.['x-opencode-directory'];
  if (!isString(directory) || fields['x-opencode-directory-encoding'] !== 'uri') return headers;
  let decoded: string | undefined;
  try { decoded = decodeURIComponent(directory); } catch { decoded = undefined; }
  if (decoded !== undefined) {
    try { http.validateHeaderValue('x-opencode-directory', decoded); } catch { return headers; }
    fields['x-opencode-directory'] = decoded;
  }
  delete fields['x-opencode-directory-encoding'];
  return headers;
};

export function namedDirectories(req: Request, url: URL) {
  const names = [...url.searchParams.getAll('directory'), ...url.searchParams.getAll('location[directory]')];
  const header = req.get('x-opencode-directory');
  if (header) names.push(decodeDirectoryHeader(header, req.get('x-opencode-directory-encoding')));
  return names;
}

const agentOptions = { keepAlive: true, keepAliveMsecs: 30_000, maxSockets: Infinity, maxFreeSockets: 256, timeout: 4000 };
function secure(target: string | null | undefined) {
  if (!isString(target)) return false;
  try { return new URL(target).protocol === 'https:'; } catch { return /^https:/i.test(target.trim()); }
}
export const createOpenCodeProxyAgent: typeof API.createOpenCodeProxyAgent = target =>
  new (secure(target) ? https : http).Agent(agentOptions);
export function agentPool(target: () => string) {
  const agents = new Map<boolean, http.Agent>();
  return () => {
    const current = target();
    const key = secure(current);
    const agent = agents.get(key) ?? createOpenCodeProxyAgent(current);
    agents.set(key, agent);
    return agent;
  };
}
export function targetReader({ getRuntime, buildOpenCodeUrl }: Pick<API.OpenCodeProxyDependencies, 'getRuntime' | 'buildOpenCodeUrl'>) {
  return () => {
    const { openCodePort, openCodeBaseUrl } = getRuntime();
    let target: string | null = null;
    if (openCodePort) {
      try { target = clean(buildOpenCodeUrl('/', '')); } catch { target = null; }
    }
    return target || clean(openCodeBaseUrl) || 'http://127.0.0.1:3902';
  };
}

export function bodyReplay() {
  const consumed = new WeakSet<Request>();
  const parse = express.json({ limit: '64kb' });
  const read = (req: Request, res: Response) => new Promise<Body>((resolve, reject) => {
    parse(req, res, error => {
      if (error) { reject(error); return; }
      if (req.body !== undefined) consumed.add(req);
      resolve(req.body);
    });
  });
  function serialize(req: Request, type: string) {
    const { body, method } = req;
    const sent = consumed.has(req) || (Number.parseInt(req.headers?.['content-length'] || '0', 10) || 0) > 0;
    if (Buffer.isBuffer(body)) return method === 'GET' || method === 'HEAD' || (!body.length && !sent) ? null : body;
    const kind = bodyKind(method, body, type, sent);
    if (!kind) return null;
    if (kind === 'json') return Buffer.from(JSON.stringify(body));
    return Buffer.from(kind === 'form' ? form(body, new URLSearchParams()) : String(body));
  }
  function replay(out: ClientRequest, req: Request) {
    const type = out.getHeader?.('content-type') ?? req.headers?.['content-type'] ?? '';
    const body = serialize(req, String((Array.isArray(type) ? type[0] : type) || ''));
    if (body || out.getHeader('content-length') !== undefined) out.removeHeader('transfer-encoding');
    if (!body) return;
    if (!Buffer.isBuffer(req.body)) out.removeHeader('content-encoding');
    out.setHeader('content-length', String(body.length));
    out.write(body);
  }
  return { read, replay };
}
