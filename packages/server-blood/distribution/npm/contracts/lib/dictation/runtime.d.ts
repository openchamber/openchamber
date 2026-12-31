import type { Server } from 'node:http';
import type { Duplex } from 'node:stream';
import type { Application, ExpressFactory } from '../shared/http-contracts.js';
import type { RequestOriginChecker } from '../security/request-security.js';
import type { createUiAuth } from '../ui-auth/ui-auth.js';
import { createDictationService } from './service.js';
export interface DictationRuntimeDependencies {
    app: Application;
    server: Server;
    express: ExpressFactory;
    uiAuthController?: ReturnType<typeof createUiAuth> | null;
    isRequestOriginAllowed: RequestOriginChecker;
    rejectWebSocketUpgrade: (socket: Duplex, statusCode: number, reason: string) => void;
    modelsDir: string;
    service?: ReturnType<typeof createDictationService>;
}
export declare function createDictationRuntime({ app, server, express, uiAuthController, isRequestOriginAllowed, rejectWebSocketUpgrade, modelsDir, service: providedService, }: DictationRuntimeDependencies): {
    stop: () => void;
};
