export type StreamPhase = 'streaming' | 'cooldown' | 'completed';

export type DiffViewMode = 'side-by-side' | 'unified';

export interface AgentMentionInfo {
    name: string;
    token: string;
}

export interface ToolPopupContent {
    open: boolean;
    title: string;
    content: string;
    language?: string;
    isDiff?: boolean;
    diffHunks?: Array<Record<string, unknown>>;
    metadata?: Record<string, unknown>;
    image?: {
        url: string;
        blob?: Blob;
        mimeType?: string;
        filename?: string;
        size?: number;
        load?: () => Promise<Blob>;
        gallery?: Array<{
            url: string;
            blob?: Blob;
            mimeType?: string;
            filename?: string;
            size?: number;
            load?: () => Promise<Blob>;
        }>;
        index?: number;
    };
    mermaid?: {
        url: string;
        mimeType?: string;
        filename?: string;
        source?: string;
    };
    document?: {
        url: string;
        filename: string;
        size?: number;
    };
}

export type ShowToolPopup = (content: ToolPopupContent, trigger?: HTMLElement) => void;
