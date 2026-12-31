import type fs from 'node:fs/promises';
import type { AcceptedOpenCodeClient } from '../openchamber-sessions/opencode-client-contract.js';
import type { ActionContext, ControlInput } from './contracts.js';
export interface ImageSettings {
    agentImageToolEnabled?: unknown;
    agentImageModel?: unknown;
}
export interface ImageGenerationDependencies {
    getClient: () => Promise<Pick<AcceptedOpenCodeClient, 'experimental'>>;
    readSettings: () => Promise<ImageSettings | null>;
    fsPromises: typeof fs;
    now?: () => Date;
    catalogRetryDelaysMs?: readonly number[];
}
export interface GeneratedImages {
    model: string;
    images: {
        path: string;
        mime: string;
    }[];
    cost?: number;
    tokens?: {
        input?: number;
        output?: number;
    };
}
export declare const GENERATED_IMAGE_DIRECTORY: string;
export declare const createImageGenerationAction: ({ getClient, readSettings, fsPromises, now, catalogRetryDelaysMs, }: ImageGenerationDependencies) => (input: ControlInput, { directory, signal }?: ActionContext) => Promise<GeneratedImages>;
export declare const generatedImagePaths: (text: string) => string[];
