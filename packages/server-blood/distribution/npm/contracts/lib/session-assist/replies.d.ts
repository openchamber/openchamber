export interface AssistReplies {
    replies: string[];
    quote: string;
    asked: boolean;
}
interface GeneratedReplies {
    replies?: unknown;
    quote?: unknown;
}
export declare const NO_REPLIES: AssistReplies;
export declare function readReplies(generated: GeneratedReplies | null, answer: string): AssistReplies;
export {};
