import { z } from 'zod';
import type { SqliteConnection } from '../message-search/sqlite.js';
export declare const artifactInputs: z.ZodArray<z.ZodObject<{
    kind: z.ZodEnum<{
        after: "after";
        before: "before";
        file: "file";
        measurement: "measurement";
        screenshot: "screenshot";
        test: "test";
    }>;
    label: z.ZodString;
    pair: z.ZodOptional<z.ZodString>;
    name: z.ZodOptional<z.ZodString>;
    text: z.ZodOptional<z.ZodString>;
}, z.core.$strict>>;
export declare const capturedArtifacts: z.ZodArray<z.ZodString>;
export declare const storedArtifacts: z.ZodArray<z.ZodObject<{
    kind: z.ZodEnum<{
        after: "after";
        before: "before";
        file: "file";
        measurement: "measurement";
        screenshot: "screenshot";
        test: "test";
    }>;
    label: z.ZodString;
    pair: z.ZodOptional<z.ZodString>;
    id: z.ZodUUID;
    name: z.ZodString;
    size: z.ZodNumber;
    mime: z.ZodEnum<{
        "application/octet-stream": "application/octet-stream";
        "image/jpeg": "image/jpeg";
        "image/png": "image/png";
        "image/webp": "image/webp";
        "text/plain": "text/plain";
    }>;
}, z.core.$strict>>;
type Inputs = z.infer<typeof artifactInputs>;
export declare function artifactPrompt(fence: string): string;
export declare function captureArtifacts(fence: string, inputs: Inputs): string[];
export declare function discardStagedArtifacts(fence: string, inputs: Inputs): void;
export declare function saveArtifacts(db: SqliteConnection, poolId: string, key: string, inputs: Inputs, captured: z.infer<typeof capturedArtifacts>): {
    kind: "after" | "before" | "file" | "measurement" | "screenshot" | "test";
    label: string;
    pair?: string | undefined;
    id: string;
    name: string;
    size: number;
    mime: "application/octet-stream" | "image/jpeg" | "image/png" | "image/webp" | "text/plain";
}[];
export declare function readArtifact(db: SqliteConnection, sessionId: string, poolId: string, key: string, artifactId: string): {
    id: string;
    name: string;
    mime: "application/octet-stream" | "image/jpeg" | "image/png" | "image/webp" | "text/plain";
    base64: string;
};
export {};
