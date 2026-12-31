import type { RelayCapabilities, RelayChannel } from './e2ee.js';
export type ClientHandshakeAction = {
    type: 'established';
    channel: RelayChannel;
    batch: boolean;
    flowControl: boolean;
} | {
    type: 'ignore';
} | {
    type: 'fail';
    closeCode: number;
    reason: string;
};
export declare const createClientHandshake: (hostEncPubJwk: JsonWebKey, options?: RelayCapabilities) => Promise<{
    helloText: string;
    readonly established: boolean;
    handleText(raw: string): Promise<ClientHandshakeAction>;
}>;
export type ClientHandshake = Awaited<ReturnType<typeof createClientHandshake>>;
