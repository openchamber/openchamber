import type { BrowserControlRequest } from './broker.js';
import { type BrowserEventClient } from './preferred-client.js';
export type BrowserClientEvent = {
    type: 'openchamber:browser-control-preferred';
    properties: {
        connectionId: string;
    };
} | {
    type: 'openchamber:browser-control-request';
    properties: BrowserControlRequest & {
        preferredConnectionId: string | null;
    };
};
export declare const createBrowserClientEvents: <Client extends BrowserEventClient>({ clients, writeEvent }: {
    clients: Set<Client>;
    writeEvent: (client: Client, event: BrowserClientEvent) => void;
}) => {
    preferredClient: {
        current: () => string | null;
        markActive(connectionId: string, previousConnectionId?: string | null): string | null;
    };
    emitRequest: (request: BrowserControlRequest) => number;
    connectedClientCount: () => number;
};
