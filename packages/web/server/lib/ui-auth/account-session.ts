import type { IncomingMessage } from 'node:http';
import type { JWTPayload } from 'jose';
import { z } from 'zod';

import type { AccountLogin } from '../openchamber-account/server.js';
import { resolveBasePath, withBasePath } from '../shared/base-path.js';
import type { PasskeyAccount } from './ui-passkeys.js';

type SessionRequest = Pick<IncomingMessage, 'headers'>;

const ENDED_COOKIE = 'oc_account_ended';
const ENDED_COOKIE_PATH = '/auth/session';
const ENDED_COOKIE_MAX_AGE_S = 10 * 60;
const BROWSER_REMOVED = 'browser_removed';

export const accountClaimsSchema = z.object({ accountId: z.string().min(1), accessEpoch: z.number().int(), browserDeviceId: z.string().min(1).optional() });

export type SessionAccount = PasskeyAccount & { browserDeviceId?: string | undefined };

export type AccountSessionVerdict = { valid: false; browserRemoved: boolean } | { valid: true; account: SessionAccount };

const removedRequests = new WeakSet<SessionRequest>();

export const checkAccountClaims = async (
  payload: JWTPayload | SessionAccount, accountLogin: Pick<AccountLogin, 'isCurrent' | 'browserLive'> | null,
): Promise<AccountSessionVerdict> => {
  const claims = accountClaimsSchema.safeParse(payload);
  if (!claims.success || !accountLogin?.isCurrent(claims.data.accountId, claims.data.accessEpoch)) return { valid: false, browserRemoved: false };
  const { browserDeviceId } = claims.data;
  if (browserDeviceId === undefined) return { valid: false, browserRemoved: false };
  if (!await accountLogin.browserLive(claims.data.accountId, browserDeviceId)) return { valid: false, browserRemoved: true };
  return { valid: true, account: claims.data };
};

type SessionClaims = { type: 'ui-session'; accountId: string; accessEpoch: number; browserDeviceId?: string };

type LockedAccountLogin = { available: boolean; ended?: typeof BROWSER_REMOVED };

export const sessionClaimsOf = (account: SessionAccount): SessionClaims => {
  const claims: SessionClaims = { type: 'ui-session', accountId: account.accountId, accessEpoch: account.accessEpoch };
  if (account.browserDeviceId) claims.browserDeviceId = account.browserDeviceId;
  return claims;
};

export const markBrowserRemoved = (req: SessionRequest) => {
  removedRequests.add(req);
};

const endedCookieSent = (req: SessionRequest) =>
  z.string().catch('').parse(req.headers.cookie).split(';').some((segment) => segment.trim() === `${ENDED_COOKIE}=${BROWSER_REMOVED}`);

export const lockedAccountLogin = (status: { available: boolean }, req: SessionRequest): LockedAccountLogin => {
  const report: LockedAccountLogin = { available: status.available };
  if (removedRequests.has(req) || endedCookieSent(req)) report.ended = BROWSER_REMOVED;
  return report;
};

export const endedSessionCookies = (req: SessionRequest, secure: boolean, reported: boolean): string[] => {
  const marked = removedRequests.has(req);
  if (!marked && !(reported && endedCookieSent(req))) return [];
  return [[
    `${ENDED_COOKIE}=${marked ? BROWSER_REMOVED : ''}`, `Path=${withBasePath(resolveBasePath(process.env), ENDED_COOKIE_PATH)}`, 'HttpOnly', 'SameSite=Strict', `Max-Age=${marked ? ENDED_COOKIE_MAX_AGE_S : 0}`,
    ...(secure ? ['Secure'] : []),
  ].join('; ')];
};
