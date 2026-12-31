import type { AccountGrantRedemptionInput, VerifyAccountGrant } from './account-grant.js';
import type { ClientInput, CreatedClient } from './contracts.js';
import type { RedeemRateLimiter } from './redeem-rate-limit.js';
import type { Application, ExpressFactory, Request } from '../shared/http-contracts.js';
interface AccountGrantRouteDependencies {
    express: ExpressFactory;
    createClient: (input: ClientInput) => Promise<CreatedClient>;
    verifyAccountGrant?: VerifyAccountGrant | undefined;
    refusesClientKind?: (kind: string) => boolean;
    accountHubsAllowed?: () => boolean;
    rateLimiter: RedeemRateLimiter;
    requestIp: (req: Request) => string;
    readBody: (req: Request) => AccountGrantRedemptionInput | undefined;
    requestOrigin: (req: Request) => string | null;
    removeClientPushDevices: (clientIds: string[]) => Promise<void>;
    reconcileRelay: () => Promise<void>;
    getServerLabel: () => string;
}
export declare const registerAccountGrantRoutes: (app: Application, dependencies: AccountGrantRouteDependencies) => void;
export {};
