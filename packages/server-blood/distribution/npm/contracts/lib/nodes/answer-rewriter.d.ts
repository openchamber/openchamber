import { Transform } from 'node:stream';
export type AnswerPath = readonly string[];
export declare const MAX_CAPTURED_LENGTH: number;
export declare const UNREADABLE_LINE_CODE = "node_answer_unreadable";
export declare function createAnswerRewriter(paths: readonly AnswerPath[], rewrite: (value: string) => string): Transform;
export declare function createLineRewriter(paths: readonly AnswerPath[], rewrite: (value: string) => string, onUnreadable: () => void, maxCaptured?: number): Transform;
