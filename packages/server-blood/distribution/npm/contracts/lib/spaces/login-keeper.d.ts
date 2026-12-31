import type { StoredLogin, renewStoredLogin } from '../opencode/auth.js';
import { createLoginExchange, exchangeRequestOf, exchangedLoginOf, type LoginExchangeOptions } from '../opencode/login-exchange.js';
import type { SpaceGrant } from './space-records.js';
import type { createSpaceJourney } from './journey.js';
export { createLoginExchange, exchangeRequestOf, exchangedLoginOf, type LoginExchangeOptions };
type Exchange = Parameters<typeof renewStoredLogin>[1];
type LoginGrant = Extract<SpaceGrant, {
    kind: 'login';
}>;
export interface LoginKeeperOptions {
    readLogin: (provider: string) => Promise<StoredLogin | null>;
    renewLogin: typeof renewStoredLogin;
    exchange: Exchange;
    holders: () => Promise<{
        spaceId: string;
        grant: LoginGrant;
    }[]>;
    say: ReturnType<typeof createSpaceJourney>['sayLogin'];
    now?: () => number;
    logger?: Pick<Console, 'warn'>;
}
export declare const RENEW_WINDOW_MS: number;
export declare const KEEP_INTERVAL_MS = 60000;
export declare function createLoginKeeper({ readLogin, renewLogin, exchange, holders, say, now, logger }: LoginKeeperOptions): {
    fresh: (provider: string) => Promise<StoredLogin | null>;
    tick: () => Promise<void>;
};
