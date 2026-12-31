export interface BrowserEventClient {
    readonly openchamberConnectionId?: string;
    readonly openchamberBrowserCapable?: boolean;
}
export declare const createPreferredBrowserClient: ({ getClients, broadcast }: {
    getClients: () => Iterable<BrowserEventClient>;
    broadcast: (connectionId: string) => void;
}) => {
    current: () => string | null;
    markActive(connectionId: string, previousConnectionId?: string | null): string | null;
};
export type PreferredBrowserClient = ReturnType<typeof createPreferredBrowserClient>;
