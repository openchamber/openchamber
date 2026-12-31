export interface MessageRecord {
    id: string;
    type: string;
    text?: unknown;
    content?: {
        type: string;
        text?: unknown;
    }[];
    model?: {
        providerID?: unknown;
        id?: unknown;
    };
    metadata?: unknown;
    time: {
        created: number;
        completed?: number;
    };
}
export interface TextMessage {
    id: string;
    role: string;
    createdAt: number | null;
    completedAt: number | null;
    model: string | null;
    text: string;
    attached?: true;
}
export declare const extractTextMessages: (messages: MessageRecord[], role?: string) => TextMessage[];
