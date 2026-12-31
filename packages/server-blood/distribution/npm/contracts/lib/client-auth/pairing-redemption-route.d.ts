import type { Application, ExpressFactory, Request } from '../shared/http-contracts.js';
import type { GetServerId } from '../server-frame/server-identity.js';
import type { createClientPushAccess } from '../notifications/client-push-access.js';
import type { RedemptionInput } from './contracts.js';
import type { createClientPairingRuntime } from './pairing.js';
import type { RedeemRateLimiter } from './redeem-rate-limit.js';
interface PairingRedemptionDependencies {
    express: ExpressFactory;
    clientPairingRuntime: ReturnType<typeof createClientPairingRuntime>;
    rateLimiter: RedeemRateLimiter;
    requestIp: (req: Request) => string;
    readBody: (req: Request) => RedemptionInput | undefined;
    requestOrigin: (req: Request) => string | null;
    removeClientPushDevices: ReturnType<typeof createClientPushAccess>['removeDevicesOfClients'];
    reconcileRelay: () => Promise<void>;
    getServerLabel: () => string;
    getServerId: GetServerId;
}
export declare const registerPairingRedemptionRoute: (app: Application, { express, clientPairingRuntime, rateLimiter, requestIp, readBody, requestOrigin, removeClientPushDevices, reconcileRelay, getServerLabel, getServerId, }: PairingRedemptionDependencies) => void;
export {};
