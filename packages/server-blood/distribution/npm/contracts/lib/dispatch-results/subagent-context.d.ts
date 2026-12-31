import type { OpenCode } from '@opencode/client';
import type { Application, ExpressFactory, Request } from '../shared/http-contracts.js';
type Client = Pick<ReturnType<typeof OpenCode.make>, 'message' | 'model'>;
export declare const createSubagentContextCallback: ({ client, resolveDirectory }: {
    client: (directory: string) => Client;
    resolveDirectory: (sessionID: string) => Promise<string | null | undefined>;
}) => {
    registerRoutes: (app: Application, express: Pick<ExpressFactory, 'json'>, authorize: (req: Pick<Request, 'socket' | 'headers'>) => boolean) => void;
};
export declare const SUBAGENT_CONTEXT_HOOK: string;
export {};
