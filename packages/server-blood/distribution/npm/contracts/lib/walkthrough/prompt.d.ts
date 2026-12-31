import type { WalkthroughSource } from './contracts.js';
import type { buildDigest } from './digest.js';
import type { Language } from './languages.js';
import type { ModelJson } from './schema.js';
interface PromptSize {
    fileCount: number;
    hunkCount: number;
}
interface PromptInput extends PromptSize {
    digest: ReturnType<typeof buildDigest>['digest'];
    source: WalkthroughSource;
    previousWalkthrough?: ModelJson;
    language?: Language;
    instructions?: string;
}
export declare const JSON_RESPONSE_INSTRUCTION: string;
export declare function buildPrompt({ digest, fileCount, hunkCount, source, previousWalkthrough, language, instructions }: PromptInput): {
    system: string;
    prompt: string;
};
export {};
