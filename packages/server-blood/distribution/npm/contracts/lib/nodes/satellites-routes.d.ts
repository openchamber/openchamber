import type { SatelliteBindings } from './satellites.js';
import type { Application, ExpressFactory } from '../shared/http-contracts.js';
export declare function registerSatelliteBindingRoutes(app: Application, { express, getBindings, blockedMessage, isProjectDirectory }: {
    express: ExpressFactory;
    getBindings: () => SatelliteBindings | null;
    blockedMessage: string;
    isProjectDirectory: (directory: string) => Promise<boolean>;
}): void;
