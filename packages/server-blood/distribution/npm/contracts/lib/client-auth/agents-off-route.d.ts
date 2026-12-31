import type { Application, ExpressFactory } from '../shared/http-contracts.js';
import type { registerAuthAndAccessRoutes } from '../server-frame/core-routes.js';
import type { createRemoteClientAuthRuntime } from './remote-clients.js';
export declare const registerAgentsOffRoute: (app: Application, { express, runWithClientManagementAuth, remoteClientAuthRuntime }: {
    express: ExpressFactory;
    runWithClientManagementAuth: ReturnType<typeof registerAuthAndAccessRoutes>['runWithClientManagementAuth'];
    remoteClientAuthRuntime: Pick<ReturnType<typeof createRemoteClientAuthRuntime>, 'listClients' | 'setAgentsOff'>;
}) => void;
