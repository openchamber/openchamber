import { proxyGuestServiceRequest } from './service.js';
import type { GuestRecord } from './contracts.js';
export declare const isMentionGuest: (guest: GuestRecord) => any;
type MentionGuest = GuestRecord & {
    service: NonNullable<GuestRecord['service']>;
};
export declare const searchGuestMentions: ({ guests, query, directory, persistPath, callService, signal }: {
    guests: GuestRecord[];
    query: string;
    directory: string | null;
    persistPath: string;
    callService?: typeof proxyGuestServiceRequest;
    signal?: AbortSignal;
}) => Promise<{
    guestId: string;
    label: any;
    items: any[];
}[]>;
export declare const resolveGuestMention: ({ guest, id, persistPath, callService }: {
    guest: MentionGuest;
    id: string;
    persistPath: string;
    callService?: typeof proxyGuestServiceRequest;
}) => Promise<any>;
export {};
