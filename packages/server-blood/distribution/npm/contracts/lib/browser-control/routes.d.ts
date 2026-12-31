import type { createBrowserControlBroker } from './broker.js';
import type { BrowserControlApp, BrowserControlHandler } from './http-contracts.js';
import type { PreferredBrowserClient } from './preferred-client.js';
export declare function registerBrowserControlRoutes(app: Pick<BrowserControlApp, 'post'>, { express, broker, preferredClient }: {
    express: {
        json: (options: {
            limit: string;
        }) => BrowserControlHandler;
    };
    broker: Pick<ReturnType<typeof createBrowserControlBroker>, 'claim' | 'resolve' | 'matchesView'>;
    preferredClient: Pick<PreferredBrowserClient, 'markActive'>;
}): void;
