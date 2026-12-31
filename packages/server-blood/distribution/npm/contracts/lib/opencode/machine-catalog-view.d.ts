import type { Application, Request } from '../shared/http-contracts.js';
export declare function registerMachineCatalogView(app: Application, read: (req: Request, method: string, path: string) => Promise<Response>): void;
