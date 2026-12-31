import type { Application, Request } from '../shared/http-contracts.js';
import type { McpOAuthBodyReader } from './mcp-oauth.js';
type CallOpenCode = (req: Request, method: string, path: string, body?: string) => Promise<Response>;
export declare function registerMachineOAuth(app: Application, { readBody }: McpOAuthBodyReader, callOpenCode: CallOpenCode, localOpenCode: () => boolean): void;
export {};
