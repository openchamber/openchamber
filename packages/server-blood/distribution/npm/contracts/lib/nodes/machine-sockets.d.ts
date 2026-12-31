import type { IncomingMessage, OutgoingHttpHeaders } from 'node:http';
import { Readable } from 'node:stream';
import type { Duplex } from 'node:stream';
interface Exchange {
    method?: string | undefined;
    path: string;
    headers: OutgoingHttpHeaders;
    body?: Readable | Buffer | null;
    signal?: AbortSignal | undefined;
}
export type Dial = () => Duplex | Promise<Duplex>;
export declare const quiet: <Socket extends Duplex>(socket: Socket) => Socket;
export declare const createMachineSockets: ({ dial, headers, bareHeaders }: {
    dial: Dial;
    headers: OutgoingHttpHeaders;
    bareHeaders?: OutgoingHttpHeaders | null;
}) => {
    expect: (serverId: string) => void;
    request: (message: Exchange) => Promise<IncomingMessage>;
    hand: (timeoutMs: number) => Promise<Duplex>;
    close: () => void;
};
export {};
