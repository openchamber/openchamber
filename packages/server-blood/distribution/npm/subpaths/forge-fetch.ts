import { binding } from './native.js';
import type { GiteaFetch, GiteaQuery } from './lib/gitea/client.js';
import type { GerritQuery } from './lib/gerrit/contracts.js';
import type { GerritFailure } from './lib/gerrit/client.js';

type RequestError = new (kind: GerritFailure, message: string, status?: number) => Error;
type Action = 'retry' | 'reject' | 'redirect' | 'read' | 'empty';
const prefixOf = binding<(origin: string, label: string, namespace: string | null | boolean, gerrit: boolean) => string>('forges.prefix');
const request = binding<(origin: string, prefix: string, path: string, query: GiteaQuery | GerritQuery) => URL | null>('forges.request');
const action = binding<(status: number, type: string, ok: boolean, method: string, attempt: number) => Action>('forges.action');
const statusKind = binding<(status: number) => GerritFailure>('forges.status');
export const classify = binding<(error: unknown, lab?: boolean) => 'unreachable' | 'provider-error'>('forges.failure');
export const fixtureKey = binding<(method: string, path: string, gerrit: boolean) => string>('forges.fixtureKey');
const strip = (text: string) => text.replace(/^\)\]\}'[^\n]*\n?/, '');

function message(text: string, gerrit: boolean) {
  const raw = gerrit ? strip(text).trim() : text;
  let detail = gerrit ? raw : '';
  try {
    const data = JSON.parse(raw);
    if (gerrit && typeof data?.error === 'string' && data.error.trim()) detail = data.error.trim();
    if (!gerrit && typeof data?.message === 'string') detail = data.message;
  } catch { detail = gerrit ? raw : ''; }
  return gerrit && detail.length > 500 ? `${detail.slice(0, 500)}…` : detail;
}

export function forgeFetch(ErrorType: RequestError, gerrit: boolean, origin: string, label: string, namespace: string | null | boolean,
  authorization: string | null, fetchImpl: GiteaFetch = (url, init) => fetch(url, init), timeout = 15000,
  delay: (ms: number) => Promise<void> = ms => new Promise(resolve => setTimeout(resolve, ms))) {
  const prefix = prefixOf(origin, label, namespace, gerrit);
  return async function send(method: string, path: string, query?: GiteaQuery | GerritQuery, body?: unknown, mode = 'json') {
    const url = request(origin, prefix, String(path), query ?? {});
    if (!url) throw new ErrorType('provider-error', `${label} request path leaves the instance API`);
    const headers = {
      accept: mode === 'json' ? 'application/json' : gerrit ? 'text/plain' : '*/*',
      ...(authorization && { authorization }), ...(body !== undefined && { 'content-type': 'application/json' }),
    };
    const payload = JSON.stringify(body);
    for (let attempt = 1; ; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeout);
      timer.unref?.();
      try {
        const response = await fetchImpl(url.toString(), { method, headers, body: payload, redirect: 'manual', signal: controller.signal });
        const { status } = response;
        const next = action(status, response.type, response.ok, method, attempt);
        if (next === 'reject') {
          const reason = message(await response.text().catch(() => ''), gerrit);
          throw new ErrorType(statusKind(status), reason || `${label} request failed with status ${status}`, status);
        }
        if (next === 'empty' || next === 'read') {
          const meta = { status, headers: response.headers };
          if (next === 'empty') return { ...meta, body: null };
          if (mode === 'bytes') return { ...meta, body: Buffer.from(await response.arrayBuffer()) };
          const text = await response.text();
          if (mode === 'text') return { ...meta, body: text };
          const json = gerrit ? strip(text).trim() : text;
          return { ...meta, body: json ? JSON.parse(json) : null };
        }
        await response.body?.cancel().catch(() => {});
        if (next === 'redirect') throw new ErrorType('provider-error',
          `${label} answered with a redirect; requests stay on the instance`, status || 502);
      } catch (error) {
        if (error instanceof ErrorType || error instanceof SyntaxError || action(-1, '', false, method, attempt) !== 'retry') throw error;
      } finally {
        clearTimeout(timer);
      }
      await delay(250 * 2 ** attempt);
    }
  };
}
