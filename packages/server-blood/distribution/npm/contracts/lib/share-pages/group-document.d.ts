import type { JsonValue } from './contracts.js';
import type { ShareGroup } from './store.js';
export interface ShareDocumentInput {
    html?: unknown;
    title?: unknown;
    source?: unknown;
}
export declare const readDocumentSource: (raw: ShareDocumentInput['source']) => {
    format: "html" | "ui";
    text: string;
    summary: string | null;
} | null;
export declare const documentOf: (group: ShareGroup, title: string, html: string) => JsonValue;
export declare const authoredSource: (group: ShareGroup, title: string) => {
    format: 'message';
    text: string;
    summary: null;
    steps?: undefined;
} | {
    format: 'plan';
    text: string;
    summary: string | null;
    steps: {
        id: string;
        title: string;
        detail: string | null;
    }[];
} | null;
