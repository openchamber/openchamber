import { z } from 'zod';

export type ChatQuoteAnchor = {
    text: string;
    prefix: string;
    suffix: string;
    start: number;
    page?: { partId: string; kind?: 'ui' };
};

export const chatQuoteAnchorSchema = z.object({
    text: z.string(),
    prefix: z.string(),
    suffix: z.string(),
    start: z.number(),
    page: z.object({ partId: z.string(), kind: z.literal('ui').optional() }).optional(),
});

export const CHAT_QUOTE_CONTEXT_LENGTH = 32;
