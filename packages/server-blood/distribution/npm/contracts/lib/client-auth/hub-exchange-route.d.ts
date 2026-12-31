import type { Application, ExpressFactory } from '../shared/http-contracts.js';
import type { createUiAuth } from '../ui-auth/ui-auth.js';
import type { createRemoteClientAuthRuntime } from './remote-clients.js';
export declare const registerHubExchangeRoute: (app: Application, { express, uiAuthController, remoteClientAuthRuntime, refusesClientKind }: {
    express: ExpressFactory;
    uiAuthController: Pick<ReturnType<typeof createUiAuth>, 'resolveAuthContext'> | null;
    remoteClientAuthRuntime: Pick<ReturnType<typeof createRemoteClientAuthRuntime>, 'createClient' | 'listClients'>;
    refusesClientKind: (kind: string) => boolean;
}) => void;
