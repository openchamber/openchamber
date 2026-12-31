import type { Application, Request } from '../shared/http-contracts.js';
import type { DesktopUpdater } from '../../index.js';
import type { createNotificationTemplateRuntime } from '../notifications/template-runtime.js';
import { type UpdateShellState } from './shells.js';
export interface OpenChamberRouteDependencies {
    fs: typeof import('node:fs');
    os?: Pick<typeof import('node:os'), 'homedir'>;
    path: typeof import('node:path');
    process: Pick<NodeJS.Process, 'env' | 'platform' | 'execPath' | 'exit' | 'pid'> & Partial<Pick<NodeJS.Process, 'getuid'>>;
    openchamberVersion: string;
    readUpdateShells: () => Promise<UpdateShellState>;
    server: Pick<import('node:http').Server, 'address' | 'close'>;
    cliEntry?: string;
    openchamberDataDir: string;
    modelsDevApiUrl: string;
    modelsMetadataCacheTtl: number;
    fetchFreeZenModels: ReturnType<typeof createNotificationTemplateRuntime>['fetchFreeZenModels'];
    desktopUpdater?: DesktopUpdater | null | undefined;
    getOpenCodeCompatibility: () => Promise<{
        version: string | null;
    }>;
    gracefulShutdown: (options: {
        exitProcess: boolean;
    }) => Promise<void>;
    isHubCaller: (req: Request) => Promise<boolean>;
}
export declare const registerOpenChamberRoutes: (app: Application, dependencies: OpenChamberRouteDependencies) => void;
