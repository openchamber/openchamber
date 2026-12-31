import type { IncomingHttpHeaders, IncomingMessage } from 'node:http';
type CloseConnection = () => void;
type ConnectionRequest = Pick<IncomingMessage, 'headers'>;
export type RequestAccount = {
    accountId: string;
    accessEpoch: number;
    browserDeviceId?: string | undefined;
};
export declare const createClientConnections: () => {
    track: (clientId: string, close: CloseConnection) => () => void;
    closeClient: (clientId: string) => number;
    closeAccount: (accountId: string, belowEpoch?: number) => number;
    closeBrowsersExcept: (accountId: string, liveDeviceIds: ReadonlySet<string>) => number;
};
type ClientConnections = ReturnType<typeof createClientConnections>;
export declare const clientConnections: {
    track: (clientId: string, close: CloseConnection) => () => void;
    closeClient: (clientId: string) => number;
    closeAccount: (accountId: string, belowEpoch?: number) => number;
    closeBrowsersExcept: (accountId: string, liveDeviceIds: ReadonlySet<string>) => number;
};
export declare const rememberRequestClient: (req: ConnectionRequest, clientSessionToken: string | null | undefined) => void;
export declare const rememberRequestAccount: (req: ConnectionRequest, account: RequestAccount) => void;
type PendingRequest = {
    headers?: IncomingHttpHeaders;
};
type PendingResponse = {
    setHeader: (name: string, value: string) => void;
    status: (code: number) => {
        json: (body: Record<string, string | boolean>) => void;
    };
};
export declare const markAccountAccessPending: (req: PendingRequest) => void;
export declare const answerPendingAccountAccess: (req: PendingRequest, res: PendingResponse) => boolean;
export declare const requestAccountOf: (req: ConnectionRequest) => RequestAccount | null;
export declare const trackRequestClientConnection: (req: ConnectionRequest, close: CloseConnection, connections?: ClientConnections) => () => void;
export {};
