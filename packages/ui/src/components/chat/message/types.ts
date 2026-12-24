export type StreamPhase = 'streaming' | 'cooldown' | 'completed';

export type DiffViewMode = 'side-by-side' | 'unified';

export interface AgentMentionInfo {
    name: string;
    token: string;
}

export type PopupImageSource = {
    url: string;
    blob?: Blob;
    mimeType?: string;
    filename?: string;
    size?: number;
    load?: (signal?: AbortSignal) => Promise<Blob>;
    protected?: boolean;
};

export type PopupVideoSource = { file: File } | { url: string } | { path: string; reference?: 'desktop' | 'disk' };

export interface ToolPopupContent {
    open: boolean;
    title: string;
    content: string;
    language?: string;
    isDiff?: boolean;
    diffHunks?: Array<Record<string, unknown>>;
    metadata?: Record<string, unknown>;
    video?: PopupVideoSource;
    videoSize?: number;
    image?: PopupImageSource & {
        gallery?: PopupImageSource[];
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
