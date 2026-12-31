import type { JsonValue, SessionMessageAssistant } from '@opencode/client';
import type { BackgroundResult, ToolActivity } from './contracts.js';
export declare const STARTED = "started in background";
type ToolPart = Extract<SessionMessageAssistant['content'][number], {
    type: 'tool';
}>;
type Metadata = {
    [key: string]: JsonValue;
};
export type AssistContentPart = {
    type: string;
    text?: string;
    name?: string;
    state?: ToolPart['state'];
};
export declare function readBackgroundResult(metadata: Metadata): BackgroundResult | null;
export declare function readActivity(content: readonly AssistContentPart[]): ToolActivity[];
export declare function renderActivity(activity: readonly ToolActivity[], charBudget?: number): string;
export {};
