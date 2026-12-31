import { z } from 'zod';
import type { SafetyAction } from '../safety-action.js';
export type ToolGlossary = Record<string, string>;
export type ToolExamples = Record<string, [description: string, words: string[]][]>;
export declare const toolGlossarySchema: z.ZodType<ToolGlossary>;
export declare const toolExamplesSchema: z.ZodType<ToolExamples>;
export declare const toolNotes: (command: string, glossary: ToolGlossary, examples: ToolExamples) => string[];
export declare const renderSafetyInput: (action: SafetyAction, glossary: ToolGlossary, examples: ToolExamples) => string;
