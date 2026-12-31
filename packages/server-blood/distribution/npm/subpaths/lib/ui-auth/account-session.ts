import { z } from 'zod';
import { buildCookie } from '../../auth-cookie.js';
import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/ui-auth/account-session.js';
export type { AccountSessionVerdict, SessionAccount } from '../../../contracts/lib/ui-auth/account-session.js';

type SessionRequest = Parameters<typeof API.markBrowserRemoved>[0];
const removed = new WeakSet<SessionRequest>();
const name = 'oc_account_ended';
export const accountClaimsSchema = z.object({ accountId: z.string().min(1), accessEpoch: z.number().int(), browserDeviceId: z.string().min(1).optional() });
export const checkAccountClaims: typeof API.checkAccountClaims = async (payload, accountLogin) => {
  const account = accountClaimsSchema.safeParse(payload).data;
  const device = account?.browserDeviceId;
  if (!account || device === undefined || !accountLogin?.isCurrent(account.accountId, account.accessEpoch)) return { valid: false, browserRemoved: false };
  return await accountLogin.browserLive(account.accountId, device) ? { valid: true, account } : { valid: false, browserRemoved: true };
};
export const sessionClaimsOf = binding<typeof API.sessionClaimsOf>('uiAuth.payload');
export const markBrowserRemoved: typeof API.markBrowserRemoved = req => { removed.add(req); };
const reportedBefore = ({ headers }: SessionRequest) =>
  z.string().catch('').parse(headers.cookie).split(';').some(part => part.trim() === `${name}=browser_removed`);
export const lockedAccountLogin: typeof API.lockedAccountLogin = ({ available }, req) =>
  removed.has(req) || reportedBefore(req) ? { available, ended: 'browser_removed' } : { available };
export const endedSessionCookies: typeof API.endedSessionCookies = (req, secure, reported) => {
  const now = removed.has(req);
  if (!now && !(reported && reportedBefore(req))) return [];
  return [buildCookie({ name, value: now ? 'browser_removed' : '', path: '/auth/session', maxAge: now ? 600 : 0, secure })];
};
