import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import { binding } from '../../../native.js';
import { normalize } from '../../../quota-reader.js';
import { fetchWithOutboundProxy } from '../../outbound-proxy.js';
import { readManagedCredential, writeManagedCredential } from '../credentials/providers.js';
import type { CursorCredential } from '../credentials/contracts.js';
import { buildResult, formatMoney, toNumber, toUsageWindow } from '../utils/index.js';
import { fetchCursorSummaryWindow } from './cursor-summary.js';

export const providerId = 'cursor';
export const providerName = 'Cursor';
const base = 'https://api2.cursor.sh';
const database = join(homedir(), 'Library', 'Application Support', 'Cursor', 'User', 'globalStorage', 'state.vscdb');
const rows = z.array(z.object({ value: z.string() }));
function stored(field: 'accessToken' | 'refreshToken') {
  if (!existsSync(database)) return '';
  try {
    const text = execFileSync('sqlite3', ['-json', database,
      `SELECT value FROM ItemTable WHERE key = 'cursorAuth/${field}' LIMIT 1;`],
    { windowsHide: true, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    return rows.parse(JSON.parse(text))[0]?.value.trim() ?? '';
  } catch { return ''; }
}
function file(path?: string) {
  try { return path ? readFileSync(path, 'utf8').trim() || null : null; }
  catch { return null; }
}
type Login = { accessToken?: string | null; refreshToken?: string | null };
const cursor = binding<{
  (mode: 'source', env: NodeJS.ProcessEnv, load: typeof file): Login | null;
  (mode: 'refresh', login: Login, exp: number | null, now: number): boolean;
  (mode: 'team', payload: z.infer<typeof json>): boolean;
  (mode: 'summary', auth: string): boolean;
}>('quota.cursor');
const jwt = z.object({ exp: z.custom<number>(value => typeof value === 'number') });
function expiry(token?: string | null) {
  try { return token ? jwt.parse(JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString())).exp : null; }
  catch { return null; }
}
const session = z.object({ shouldLogout: z.boolean().optional(), access_token: z.string().optional() });
function ensure(response: Response) {
  if (!response.ok) throw new Error(response.status === 401 ? 'Cursor session expired' : `API error: ${response.status}`);
}
async function resolve(login: Login, managed = false) {
  if (!cursor('refresh', login, expiry(login.accessToken), Date.now())) return login.accessToken;
  const response = await fetchWithOutboundProxy(`${base}/oauth/token`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ grant_type: 'refresh_token', client_id: 'KbZUR41cY7W6zRSdpSUJ7I7mLYBKOCmB', refresh_token: login.refreshToken }),
  });
  const payload = session.safeParse(await response.json().catch(() => null)).data;
  if (payload?.shouldLogout) throw new Error('Session expired - please sign in to Cursor again');
  ensure(response);
  const accessToken = payload?.access_token;
  if (!accessToken) throw new Error('Cursor refresh response did not include an access token');
  if (managed) writeManagedCredential(providerId, { accessToken, refreshToken: login.refreshToken || '' });
  return accessToken;
}
const json = z.any();
async function request(token: string, method: string, teamId?: string) {
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const get = method.startsWith('auth/');
  const response = await fetchWithOutboundProxy(get ? `${base}/${method}` : `${base}/aiserver.v1.DashboardService/${method}`,
    get ? { headers } : { headers: { ...headers, 'Connect-Protocol-Version': '1' }, method: 'POST', body: JSON.stringify({ teamId }) });
  ensure(response);
  return json.parse(await response.json());
}
async function checked(value: CursorCredential) {
  const token = await resolve(value);
  if (!token) throw new Error('Cursor credentials are invalid');
  return token;
}
export async function importCursorCredential() {
  const value = { accessToken: stored('accessToken'), refreshToken: stored('refreshToken') };
  if (!value.accessToken && !value.refreshToken) throw new Error('Cursor credentials are unavailable');
  return writeManagedCredential(providerId, { ...value, accessToken: await checked(value) });
}
export async function validateCursorCredential(value: CursorCredential) {
  await request(await checked(value), 'GetCurrentPeriodUsage');
}
export function isConfigured() {
  const login = cursor('source', process.env, file) ?? readManagedCredential(providerId);
  return Boolean(login?.accessToken || login?.refreshToken);
}
const team = z.object({ teamId: z.union([z.number(), z.string()]) });
const planInfo = z.object({ planInfo: z.object({ planName: z.string() }) });
const balance = z.object({ balanceCents: z.unknown(), totalBalanceCents: z.unknown(), amountCents: z.unknown() }).partial();
const answer = (value: z.infer<typeof json>) => ({ status: 200, body: JSON.stringify(value) });
export async function fetchQuota() {
  const external = cursor('source', process.env, file);
  const login = external ?? readManagedCredential(providerId);
  const token = login && await resolve(login, !external);
  if (!token) return normalize(providerId, providerName);
  const optional = (method: string, id?: string) => request(token, method, id).catch(() => null);
  try {
    const [usage, plan, credits] = await Promise.all([request(token, 'GetCurrentPeriodUsage'),
      optional('GetPlanInfo'), optional('GetCreditGrantsBalance')]);
    const reads = [usage, plan, credits].map(answer);
    if (!cursor('team', usage)) return normalize(providerId, providerName, ...reads);
    const id = team.safeParse(await optional('auth/full_stripe_profile')).data?.teamId;
    const teamId = id ? String(id) : undefined;
    const extras = await Promise.all([optional('auth/usage'), optional('GetHardLimit', teamId),
      teamId ? optional('GetTeamSpend', teamId) : null, optional('GetMe')]);
    const result = normalize(providerId, providerName, ...reads, ...extras.map(answer));
    if (!cursor('summary', JSON.stringify(extras[0]))) return result;
    const summary = await fetchCursorSummaryWindow(token).catch(() => null);
    if (!summary) return result;
    const windows = result.usage?.windows ?? {};
    windows.billing_cycle = summary;
    if (!result.usage) {
      const grant = balance.safeParse(credits).data;
      const cents = toNumber(grant?.balanceCents ?? grant?.totalBalanceCents ?? grant?.amountCents);
      if (cents !== null) windows.credits = toUsageWindow({ usedPercent: null, windowSeconds: null, resetAt: null,
        valueLabel: `$${formatMoney(cents / 100)}` });
    }
    const name = planInfo.safeParse(plan).data?.planInfo.planName;
    return buildResult({ providerId, providerName: name ? `Cursor ${name}` : providerName, usage: { windows }, configured: true, ok: true });
  } catch (error) {
    return buildResult({ providerId, providerName, ok: false, configured: true, error: error instanceof Error ? error.message : 'Request failed' });
  }
}
