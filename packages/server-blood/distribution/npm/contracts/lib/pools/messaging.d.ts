import { z } from 'zod';
import type { messageInput, Item, Pool } from './contracts.js';
type Message = Pool['messages'][number];
export declare const pageInput: z.ZodObject<{
    after: z.ZodDefault<z.ZodNumber>;
    limit: z.ZodDefault<z.ZodNumber>;
}, z.core.$strict>;
export declare function publicMessage({ id, at, from, to, text, recipients }: Message): {
    id: number;
    at: number;
    from: string;
    to: {
        agent: string;
    } | {
        task: string;
    } | {
        role: string;
    } | {
        group: string;
    } | {
        tasks: string[];
    };
    text: string;
    recipients: string[];
    peer?: { squadId: string; title: string; incoming: boolean };
};
export declare function messagePage(pool: Pick<Pool, 'messages'>, { after, limit }: z.infer<typeof pageInput>): {
    messages: {
        id: number;
        at: number;
        from: string;
        to: {
            agent: string;
        } | {
            task: string;
        } | {
            role: string;
        } | {
            group: string;
        } | {
            tasks: string[];
        };
        text: string;
        recipients: string[];
        peer?: { squadId: string; title: string; incoming: boolean };
    }[];
    after: number;
    hasMore: boolean;
};
export declare function readdressPending(pool: Pool, item: Item): void;
export declare function sendMessage(pool: Pool, { to, text }: z.infer<typeof messageInput>, sender?: Item): {
    id: number;
    at: number;
    from: string;
    to: {
        agent: string;
    } | {
        task: string;
    } | {
        role: string;
    } | {
        group: string;
    } | {
        tasks: string[];
    };
    text: string;
    recipients: string[];
    peer?: { squadId: string; title: string; incoming: boolean };
};
export declare function messagePrompt(pool: Pool, item: Item): string;
export declare function hasMessages(pool: Pool): boolean;
export {};
type Store = ReturnType<typeof import('./store.js').createPoolStore>;
export declare function appendTeamContext(store: Store, pool: Pool, item: Item): void;
export declare function peerPrompt(message: Message): string;
export declare class PeerCheck { readonly node: string; constructor(node: string); }
export declare function routeToLead(pool: Pool, question: string, stoppingSquad?: string): void;
export declare function markRouted(message: Message, receipt: string): void;
export declare function updateQuestion(pool: Pool, target: Pool, text: string, machine: string, sending?: boolean): string;
export declare function peerMessage(store: Store, pool: Pool, sender: Item | undefined, ref: string, text: string, save: (pool: Pool) => void, checked: ReadonlyMap<string, boolean>): ReturnType<typeof publicMessage> | PeerCheck | string;
export declare function updateReceipt(subject: Pool, machine: string): string;
