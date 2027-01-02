import type { Server } from '../../stand.ts';
import type { Json, Step } from '../types.ts';
import { isObject, parseJson } from './json.ts';
import { normalizeHeaders, normalizeText, parseBody, type SceneIds } from './normalize.ts';

const HUB_SERVER_ID = 'parity-hub-server-01';
const sleep = (ms: number) => Bun.sleep(ms);

export type Tokens = { device: string; hub: string };
export type SideReply = { status: number; headers: Record<string, string>; body: Json; text: boolean; raw: Json; error?: string };
export type BuiltRequest = { method: string; target: string; headers: Record<string, string>; body?: string; description: string };

export async function mintTokens(server: Server): Promise<Tokens> {
  const mint = async (body: Json, what: string): Promise<string> => {
    const response = await fetch(`${server.url}/api/client-auth/clients`, {
      method: 'POST',
      headers: { cookie: server.cookie, origin: server.url, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    const text = await response.text();
    if (response.status !== 201) throw new Error(`${what} token on ${server.name}: ${response.status} ${text.slice(0, 160)}`);
    const created = parseJson(text);
    if (!isObject(created) || typeof created.token !== 'string' || !created.token.startsWith('oc_client_')) throw new Error(`${what} token on ${server.name}: no token`);
    return created.token;
  };
  const device = await mint({ label: 'parity-device', clientKind: 'mobile', dedupeKey: 'parity-device' }, 'device');
  let hub: string;
  try { hub = await mint({ label: 'parity-hub', clientKind: 'hub', hubServerId: HUB_SERVER_ID }, 'hub'); }
  catch { hub = `oc_client_${'A'.repeat(43)}`; }
  return { device, hub };
}

export const buildRequest = (server: Server, tokens: Tokens, step: Step): BuiltRequest => {
  const method = (step.method ?? 'GET').toUpperCase();
  let pathname = step.path ?? '/';
  if (!pathname.startsWith('/')) pathname = `/${pathname}`;
  if (step.query && Object.keys(step.query).length > 0) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(step.query)) params.append(key, value);
    pathname += `${pathname.includes('?') ? '&' : '?'}${params.toString()}`;
  }
  const headers: Record<string, string> = {};
  headers['accept-encoding'] = 'identity';
  headers.origin = server.url;
  headers['sec-fetch-site'] = 'same-origin';
  const custom = { ...(step.headers ?? {}) };
  let customCookie = '';
  let customAuth: string | undefined;
  for (const [key, value] of Object.entries(custom)) {
    const lower = key.toLowerCase();
    if (lower === 'cookie') { customCookie = customCookie ? `${customCookie}; ${value}` : value; continue; }
    if (lower === 'authorization') { customAuth = value; continue; }
    headers[lower] = value;
  }
  const who = step.who ?? 'owner';
  if (who === 'owner') {
    headers.cookie = customCookie ? `${server.cookie}; ${customCookie}` : server.cookie;
    if (customAuth !== undefined) headers.authorization = customAuth;
  } else if (who === 'device') {
    headers.authorization = `Bearer ${tokens.device}`;
    if (customCookie) headers.cookie = customCookie;
  } else if (who === 'hub') {
    headers.authorization = `Bearer ${tokens.hub}`;
    if (customCookie) headers.cookie = customCookie;
  } else {
    if (customCookie) headers.cookie = customCookie;
    if (customAuth !== undefined) headers.authorization = customAuth;
  }
  const hasType = Object.keys(headers).some((key) => key.toLowerCase() === 'content-type');
  let body: string | undefined;
  if (step.raw !== undefined) body = step.raw;
  else if (step.body !== undefined) body = JSON.stringify(step.body);
  if (step.type !== undefined) headers['content-type'] = step.type;
  else if (step.body !== undefined && !hasType) headers['content-type'] = 'application/json';
  const description = `${method} ${pathname}${who === 'owner' ? '' : ` as ${who}`}${body !== undefined ? ` ${body.length > 240 ? `${body.slice(0, 240)}…` : body}` : ''}`;
  return { method, target: pathname, headers, body, description };
};

export const settled = async (server: Server, built: { method: string; target: string }, reply: SideReply): Promise<void> => {
  const folder = isObject(reply.raw) ? reply.raw.path : undefined;
  if (built.method !== 'POST' || reply.status !== 200 || typeof folder !== 'string' || !/^\/api\/git\/worktrees(\?|$)/.test(built.target)) return;
  for (let i = 0; i < 100; i += 1) {
    const answer = await fetch(`${server.url}/api/git/worktrees/bootstrap-status?directory=${encodeURIComponent(folder)}`, { headers: { cookie: server.cookie } }).then(async (item) => {
      const value: Json = await item.json();
      return isObject(value) ? value : null;
    }, () => null);
    if (answer?.status !== 'pending') break;
    await sleep(50);
  }
  await sleep(150);
};

export const sendRequest = async (server: Server, built: BuiltRequest, ids?: SceneIds): Promise<SideReply> => {
  try {
    const response = await fetch(server.url + built.target, {
      method: built.method, headers: built.headers, body: built.body, redirect: 'manual',
      signal: AbortSignal.timeout(25_000),
    });
    const text = await response.text();
    const parsed = parseBody(text, server, ids);
    return { status: response.status, headers: normalizeHeaders(response.headers, server, ids), body: parsed.value, text: parsed.text, raw: parsed.raw };
  } catch (error) {
    const message = normalizeText(error instanceof Error ? error.message : String(error), server, ids);
    return { status: 0, headers: {}, body: message, text: true, raw: message, error: message };
  }
};
