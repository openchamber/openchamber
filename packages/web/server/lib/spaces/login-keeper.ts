
import crypto from 'node:crypto';

import { loginEndOf, loginEnded } from './space-opencode.js';
import type { StoredLogin, renewStoredLogin } from '../opencode/auth.js';
import {
  createLoginExchange,
  exchangeRequestOf,
  exchangedLoginOf,
  type LoginExchangeOptions,
} from '../opencode/login-exchange.js';
import type { SpaceGrant } from './space-records.js';
import { failureProperty } from './failure.js';
import { transferValue } from './code-transfer.js';
import type { createSpaceJourney } from './journey.js';

export { createLoginExchange, exchangeRequestOf, exchangedLoginOf, type LoginExchangeOptions };

type Exchange = Parameters<typeof renewStoredLogin>[1];
type LoginGrant = Extract<SpaceGrant, { kind: 'login' }>;
export interface LoginKeeperOptions {
  readLogin: (provider: string) => Promise<StoredLogin | null>;
  renewLogin: typeof renewStoredLogin;
  exchange: Exchange;
  holders: () => Promise<{ spaceId: string; grant: LoginGrant }[]>;
  say: ReturnType<typeof createSpaceJourney>['sayLogin'];
  now?: () => number;
  logger?: Pick<Console, 'warn'>;
}
const errorSummary = <Cause>(error: Cause) => failureProperty(error, 'code') ?? failureProperty(error, 'message') ?? error;

export const RENEW_WINDOW_MS = 10 * 60_000;
export const KEEP_INTERVAL_MS = 60_000;

export function createLoginKeeper({ readLogin, renewLogin, exchange, holders, say, now = Date.now, logger = console }: LoginKeeperOptions) {
  const renewing = new Map<string, Promise<StoredLogin | null>>();
  const refused = new Map<string, number>();
  const said = new Map<string, Map<string, string>>();
  const fingerprintOf = (login: StoredLogin) => crypto.createHash('sha256').update(login.access).digest('hex');

  const renew = (provider: string) => {
    if (!renewing.has(provider)) {
      renewing.set(provider, renewLogin(provider, exchange).finally(() => { renewing.delete(provider); }));
    }
    return transferValue(renewing.get(provider));
  };

  const fresh = async (provider: string) => {
    const login = await readLogin(provider);
    if (!login) return null;
    const end = loginEndOf(provider, login);
    if (end === null || end > now() + RENEW_WINDOW_MS) return login;
    if (refused.get(provider) === login.expires) return login;
    try {
      const renewed = await renew(provider);
      refused.delete(provider);
      return renewed;
    } catch (error) {
      if (failureProperty(error, 'code') === 'login_refused') refused.set(provider, login.expires);
      logger.warn?.(`[spaces] the ${provider} login on this computer could not be renewed: ${errorSummary(error)}`);
      return login;
    }
  };

  const tick = async () => {
    let holding;
    try {
      holding = await holders();
    } catch (error) {
      logger.warn?.(`[spaces] could not tell which spaces hold a login: ${errorSummary(error)}`);
      return;
    }
    const logins = new Map<string, StoredLogin | null>();
    for (const { spaceId, grant } of holding) {
      if (!logins.has(grant.provider)) {
        logins.set(grant.provider, await fresh(grant.provider).catch((error) => {
          logger.warn?.(`[spaces] the ${grant.provider} login on this computer could not be read: ${errorSummary(error)}`);
          return null;
        }));
      }
      const login = logins.get(grant.provider);
      if (!login || login.methodID !== grant.method || loginEnded(grant.provider, login, now())) continue;
      const fingerprint = fingerprintOf(login);
      if (said.get(spaceId)?.get(grant.id) === fingerprint) continue;
      if ((await say(spaceId, grant, login)) === null) continue;
      if (!said.has(spaceId)) said.set(spaceId, new Map());
      transferValue(said.get(spaceId), 'set').set(grant.id, fingerprint);
    }
    const stillHolding = new Set(holding.map(({ spaceId }) => spaceId));
    for (const spaceId of said.keys()) if (!stillHolding.has(spaceId)) said.delete(spaceId);
  };

  return { fresh, tick };
}
