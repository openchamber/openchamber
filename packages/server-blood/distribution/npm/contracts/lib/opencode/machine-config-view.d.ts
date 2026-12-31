import type { Application, Request } from '../shared/http-contracts.js';
export declare function registerMachineConfigView(app: Application, read: (req: Request, method: string, path: string) => Promise<Response>): void;
