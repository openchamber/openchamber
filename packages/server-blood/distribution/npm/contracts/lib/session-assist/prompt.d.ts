import type { AssistTargets, AssistTurn } from './contracts.js';
export declare function buildAssistSystemPrompt({ recap, suggestion }: AssistTargets): string;
export declare function buildAssistPrompt(turns: AssistTurn[], targets: AssistTargets, charBudget: number): {
    text: string;
    language: string;
} | null;
