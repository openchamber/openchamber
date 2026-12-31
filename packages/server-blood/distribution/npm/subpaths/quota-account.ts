import { binding } from './native.js';
import { fetchWithOutboundProxy } from './lib/outbound-proxy.js';
import { activeCooldown, startCooldown } from './lib/quota/utils/cooldown.js';
import type { CodexFields } from './lib/quota/providers/codex-usage.js';
import type { CodexCredentialEntry } from './lib/quota/providers/codex-credential.js';

export type Login = { accessToken: string; accountId?: CodexCredentialEntry['accountId'] };
export const cliAllowed = binding<(body: CodexFields | null, trim: boolean) => boolean>('quota.cli');
export const usageStatus = binding<(code: number, body: CodexFields | null, account?: string | null) =>
  'expired' | 'unsupported' | 'cooldown' | 'transient' | 'fresh'>('quota.statusOf');
export function codexHeaders(login: Login) {
  const headers = { Authorization: `Bearer ${login.accessToken}`, 'Content-Type': 'application/json' };
  return login.accountId ? { ...headers, 'ChatGPT-Account-Id': String(login.accountId) } : headers;
}
export function usageRequest(id: 'claude' | 'codex', login: Login, signal: AbortSignal, redirect: RequestRedirect = 'error') {
  const claude = id === 'claude';
  return fetchWithOutboundProxy(claude ? 'https://api.anthropic.com/api/oauth/usage' : 'https://chatgpt.com/backend-api/wham/usage', {
    method: 'GET', redirect, signal,
    headers: claude ? { Authorization: `Bearer ${login.accessToken}`, 'anthropic-beta': 'oauth-2025-04-20' } : codexHeaders(login),
  });
}
export function unlessTimeout(error: Error) {
  if (error instanceof DOMException && error.name === 'TimeoutError') throw error;
  return null;
}
export async function accountResponse(id: 'claude' | 'codex', login: { accessToken: string; accountId?: string | null },
  deadline: AbortSignal, policy: { fallbackMs: number; maxMs?: number }) {
  const active = activeCooldown(id, login.accessToken);
  if (active) return { status: 'cooldown', ...active } as const;
  const response = await usageRequest(id, login, AbortSignal.any([deadline, AbortSignal.timeout(15000)]));
  const data = response.ok ? await response.json() :
    response.status === 401 && id === 'codex' ? await response.json().catch(unlessTimeout) : null;
  const state = usageStatus(response.status, data);
  if (state === 'cooldown') return { status: state, ...startCooldown(id, login.accessToken, response, policy) } as const;
  if (state === 'fresh') return { status: state, data } as const;
  return { status: state } as const;
}
