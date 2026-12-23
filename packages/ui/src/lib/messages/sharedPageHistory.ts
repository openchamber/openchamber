import { z } from 'zod';
import { readContextPart, type ContextCarrierPart } from './contextParts';

export const historyPageSchema = z.object({ receivedId: z.string().min(1), host: z.string(), title: z.string().nullable() });
export type InputHistoryPage = z.infer<typeof historyPageSchema>;

type HistoryPrompt = { text: string; pages?: InputHistoryPage[] };

export function historyWithPages(text: string, parts: readonly ContextCarrierPart[]): HistoryPrompt {
    if (!text.includes('[Page ')) return { text };
    const pages: InputHistoryPage[] = [];
    for (const part of parts) {
        const page = readContextPart(part);
        if (page?.kind !== 'shared-page' || !page.receivedId || !page.marker || !text.includes(page.marker)) continue;
        text = text.replaceAll(page.marker, () => `https://${page.host}/p/${page.receivedId}`);
        pages.push({ receivedId: page.receivedId, host: page.host, title: page.title });
    }
    return pages.length ? { text, pages } : { text };
}
