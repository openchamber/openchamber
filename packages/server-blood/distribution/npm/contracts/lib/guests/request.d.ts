import type { GuestRecord, JsonObject } from './contracts.js';
import type { TrackerRegistry } from '../trackers/tracker-contract.js';
export declare const joinGuestRequestUrl: (apiOrigin: string | null, path: string, query?: JsonObject) => URL | null;
export declare const proxyGuestRequest: ({ guest, trackers, persistPath, method, path, query, body }: {
    guest: GuestRecord;
    trackers?: TrackerRegistry | null;
    persistPath: string;
    method: string;
    path: string;
    query?: JsonObject | undefined;
    body?: string | undefined;
}) => Promise<{
    status: number;
    body: string;
}>;
