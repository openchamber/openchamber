import { createHash } from 'node:crypto';
import { binding } from '../../native.js';
import { failureProperty } from './failure.js';
import type { StoredLogin } from '../opencode/auth.js';
import type { createLoginKeeper as Create, LoginKeeperOptions } from '../../../contracts/lib/spaces/login-keeper.js';
export { createLoginExchange, exchangeRequestOf, exchangedLoginOf, type LoginExchangeOptions } from '../opencode/login-exchange.js';
export type { LoginKeeperOptions } from '../../../contracts/lib/spaces/login-keeper.js';

export const RENEW_WINDOW_MS = 600000;
export const KEEP_INTERVAL_MS = 60000;
type Grant = Awaited<ReturnType<LoginKeeperOptions['holders']>>[number]['grant'];
const due = binding<(provider: string, login: StoredLogin, now: () => number, window: number, refused?: number) =>
  boolean>('isolated.loginDue');
const fingerprint = (value: string) => createHash('sha256').update(value).digest('hex');
const notice = binding<(provider: string, login: StoredLogin, grant: Grant, now: () => number, hash: typeof fingerprint, previous?: string) =>
  string | null>('isolated.loginNotice');
const summary = (error: unknown) => failureProperty(error, 'code') ?? failureProperty(error, 'message') ?? error;

export const createLoginKeeper: typeof Create = ({
  readLogin, renewLogin, exchange, holders, say, now = Date.now, logger = console,
}) => {
  const pending = new Map<string, Promise<StoredLogin | null>>();
  const refused = new Map<string, number>();
  const sent = new Map<string, Map<string, string>>();
  async function fresh(provider: string) {
    const login = await readLogin(provider);
    if (!login || !due(provider, login, now, RENEW_WINDOW_MS, refused.get(provider))) return login ?? null;
    try {
      let request = pending.get(provider);
      if (!request) {
        request = renewLogin(provider, exchange).finally(() => { pending.delete(provider); });
        pending.set(provider, request);
      }
      const current = await request;
      refused.delete(provider);
      return current;
    } catch (error) {
      if (failureProperty(error, 'code') === 'login_refused') refused.set(provider, login.expires);
      logger.warn?.(`[spaces] the ${provider} login on this computer could not be renewed: ${summary(error)}`);
      return login;
    }
  }
  async function tick() {
    let active;
    try { active = await holders(); }
    catch (error) {
      logger.warn?.(`[spaces] could not tell which spaces hold a login: ${summary(error)}`);
      return;
    }
    const current = new Map<string, StoredLogin | null>();
    for (const { spaceId, grant } of active) {
      const { provider, id } = grant;
      if (!current.has(provider)) current.set(provider, await fresh(provider).catch(error => {
        logger.warn?.(`[spaces] the ${provider} login on this computer could not be read: ${summary(error)}`);
        return null;
      }));
      const login = current.get(provider);
      if (!login) continue;
      const previous = sent.get(spaceId);
      const token = notice(provider, login, grant, now, fingerprint, previous?.get(id));
      if (token !== null && await say(spaceId, grant, login) !== null) {
        const values = sent.get(spaceId) ?? new Map<string, string>();
        values.set(id, token);
        sent.set(spaceId, values);
      }
    }
    const keep = new Set(active.map(holder => holder.spaceId));
    for (const spaceId of sent.keys()) if (!keep.has(spaceId)) sent.delete(spaceId);
  }
  return { fresh, tick };
};
