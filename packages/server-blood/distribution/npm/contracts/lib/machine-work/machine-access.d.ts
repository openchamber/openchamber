import type { RemoteClient } from '../client-auth/contracts.js';
import type { Application, ExpressFactory, Request } from '../shared/http-contracts.js';
export declare const MACHINE_ACCESS_ROUTE = "/api/openchamber/node/machine-access";
export interface MachineAccessDependencies {
    dataDir: string;
    isServer: boolean;
}
export declare function createMachineAccess({ dataDir, isServer }: MachineAccessDependencies): {
    allowsAccountHubs: () => boolean;
    onClosed: (listener: () => Promise<void>) => void;
    registerRoutes: (app: Application, express: ExpressFactory, clientOfToken: (token: string, req: Request) => Promise<RemoteClient | null>) => void;
};
export type MachineAccess = ReturnType<typeof createMachineAccess>;
