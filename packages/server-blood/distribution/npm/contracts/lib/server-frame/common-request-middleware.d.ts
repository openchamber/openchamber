import type { Application, ExpressFactory, Request } from '../shared/http-contracts.js';
import type { createRemoteClientAuthRuntime } from '../client-auth/remote-clients.js';
export interface CommonRequestDependencies {
    express: ExpressFactory;
    verboseRequestLogs?: boolean;
    skipBodyParsing?: (req: Request) => boolean;
    authenticateBearerToken?: ReturnType<typeof createRemoteClientAuthRuntime>['authenticateBearerToken'];
}
export declare const registerCommonRequestMiddleware: (app: Application, dependencies: CommonRequestDependencies) => void;
