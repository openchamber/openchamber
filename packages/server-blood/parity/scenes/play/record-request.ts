import { gzipSync } from 'node:zlib';
import { parse } from '../../compare.ts';
import type { Server } from '../../stand.ts';
import type { Json, Step } from '../types.ts';
import { cloneJson, type JsonObject } from './json.ts';
import { normalizeValue } from './record-normalize.ts';

export type RecordBuiltRequest = { method: string; target: string; headers: Record<string, string>; body?: string };
export type RecordSideReply = { status: number; type: string; body: Json; text: boolean; raw: Json; headers: Record<string, string> };

export const buildRequest = (server: Server, step: Step): RecordBuiltRequest => {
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
  for (const [key, value] of Object.entries(custom)) {
    const lower = key.toLowerCase();
    if (lower === 'cookie') { customCookie = customCookie ? `${customCookie}; ${value}` : value; continue; }
    headers[lower] = value;
  }
  const who = step.who ?? 'owner';
  if (who === 'owner') headers.cookie = customCookie ? `${server.cookie}; ${customCookie}` : server.cookie;
  else if (customCookie) headers.cookie = customCookie;
  const hasType = Object.keys(headers).some((key) => key.toLowerCase() === 'content-type');
  let body: string | undefined;
  if (step.raw !== undefined) body = step.raw;
  else if (step.body !== undefined) body = JSON.stringify(step.body);
  if (step.type !== undefined) headers['content-type'] = step.type;
  else if (step.body !== undefined && !hasType) headers['content-type'] = 'application/json';
  return { method, target: pathname, headers, body };
};

export const sendRequest = async (server: Server, step: Step): Promise<RecordSideReply> => {
  const built = buildRequest(server, step);
  const response = await fetch(server.url + built.target, { method: built.method, headers: built.headers, body: built.body, redirect: 'manual', signal: AbortSignal.timeout(25_000) });
  const text = await response.text();
  const parsed = parse(text);
  const raw = parsed.value;
  const headers: Record<string, string> = {};
  for (const [name, value] of response.headers) headers[name.toLowerCase()] = value;
  return { status: response.status, type: response.headers.get('content-type') ?? '', body: normalizeValue(raw, server), text: parsed.text, raw, headers };
};

export const normalizeStep = (step: Step): JsonObject => {
  const out: JsonObject = {};
  for (const [key, value] of Object.entries(step)) if (value !== undefined) out[key] = cloneJson(value);
  return out;
};

export const compactJson = (value: Json, limit: number): Json => {
  const text = JSON.stringify(value);
  if (text.length <= limit) return value;
  return { $gz: gzipSync(Buffer.from(text)).toString('base64') };
};
