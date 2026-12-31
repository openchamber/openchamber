import type { Application, Response } from '../shared/http-contracts.js';
import type { FsRouteDependencies } from './routes.js';
type RevealDependencies = Pick<FsRouteDependencies, 'fsPromises' | 'path' | 'spawn'> & {
    platform: NodeJS.Platform;
    sendOsPermissionDenied: (res: Response, message: string) => Response;
};
export declare function registerRevealRoutes(app: Application, { fsPromises, path, platform, spawn, sendOsPermissionDenied }: RevealDependencies): void;
export {};
