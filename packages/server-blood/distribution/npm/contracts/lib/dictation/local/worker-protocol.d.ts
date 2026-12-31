import { z } from 'zod';
export declare const workerRequestSchema: z.ZodDiscriminatedUnion<[z.ZodObject<{
    type: z.ZodLiteral<"tts.english">;
    requestId: z.ZodString;
    text: z.ZodString;
}, z.core.$strip>, z.ZodObject<{
    type: z.ZodLiteral<"tts.synthesize">;
    requestId: z.ZodString;
    modelsDir: z.ZodString;
    modelId: z.ZodString;
    text: z.ZodString;
    speakerId: z.ZodOptional<z.ZodUnknown>;
    speed: z.ZodOptional<z.ZodNumber>;
    pitch: z.ZodOptional<z.ZodNumber>;
}, z.core.$strip>, z.ZodObject<{
    requestId: z.ZodString;
    sessionId: z.ZodString;
    type: z.ZodLiteral<"session.create">;
    modelDir: z.ZodString;
    modelId: z.ZodString;
    language: z.ZodCatch<z.ZodOptional<z.ZodString>>;
    vocabulary: z.ZodCatch<z.ZodOptional<z.ZodString>>;
}, z.core.$strip>, z.ZodObject<{
    requestId: z.ZodString;
    sessionId: z.ZodString;
    type: z.ZodLiteral<"session.append">;
    audio: z.ZodUnknown;
}, z.core.$strip>, z.ZodObject<{
    requestId: z.ZodString;
    sessionId: z.ZodString;
    type: z.ZodLiteral<"session.commit">;
}, z.core.$strip>, z.ZodObject<{
    requestId: z.ZodString;
    sessionId: z.ZodString;
    type: z.ZodLiteral<"session.clear">;
}, z.core.$strip>, z.ZodObject<{
    requestId: z.ZodString;
    sessionId: z.ZodString;
    type: z.ZodLiteral<"session.close">;
}, z.core.$strip>], "type">;
export type WorkerRequest = z.infer<typeof workerRequestSchema>;
export declare const WORKER_REQUEST_TYPES: readonly ['tts.english', 'tts.synthesize', 'session.create', 'session.append', 'session.commit', 'session.clear', 'session.close'];
export declare const requestHeadSchema: z.ZodCatch<z.ZodObject<{
    type: z.ZodOptional<z.ZodUnknown>;
    requestId: z.ZodOptional<z.ZodUnknown>;
}, z.core.$strip>>;
export declare const committedPayloadSchema: z.ZodObject<{
    segmentId: z.ZodString;
    previousSegmentId: z.ZodNullable<z.ZodString>;
}, z.core.$strip>;
export declare const transcriptPayloadSchema: z.ZodObject<{
    segmentId: z.ZodString;
    transcript: z.ZodString;
    isFinal: z.ZodBoolean;
}, z.core.$strip>;
export type CommittedPayload = z.infer<typeof committedPayloadSchema>;
export type TranscriptPayload = z.infer<typeof transcriptPayloadSchema>;
export type WorkerResult = {
    audio: Buffer;
    format: string;
} | {
    requiredSampleRate: number;
} | string;
export declare const workerMessageSchema: z.ZodDiscriminatedUnion<[z.ZodObject<{
    type: z.ZodLiteral<"response">;
    requestId: z.ZodString;
    ok: z.ZodOptional<z.ZodBoolean>;
    result: z.ZodOptional<z.ZodUnknown>;
    error: z.ZodCatch<z.ZodOptional<z.ZodString>>;
}, z.core.$strip>, z.ZodObject<{
    type: z.ZodLiteral<"session.committed">;
    sessionId: z.ZodString;
    payload: z.ZodUnknown;
}, z.core.$strip>, z.ZodObject<{
    type: z.ZodLiteral<"session.transcript">;
    sessionId: z.ZodString;
    payload: z.ZodUnknown;
}, z.core.$strip>, z.ZodObject<{
    type: z.ZodLiteral<"session.error">;
    sessionId: z.ZodString;
    error: z.ZodCatch<z.ZodOptional<z.ZodString>>;
}, z.core.$strip>], "type">;
export type WorkerMessage = z.infer<typeof workerMessageSchema>;
export declare const responseHeadSchema: z.ZodCatch<z.ZodObject<{
    requestId: z.ZodCatch<z.ZodOptional<z.ZodString>>;
}, z.core.$strip>>;
export declare const pronunciationSchema: z.ZodString;
export declare const synthesizeResultSchema: z.ZodObject<{
    audio: z.ZodInstanceOf<Uint8Array<ArrayBuffer>>;
    format: z.ZodCatch<z.ZodOptional<z.ZodString>>;
}, z.core.$strip>;
export declare const createSessionResultSchema: z.ZodCatch<z.ZodOptional<z.ZodObject<{
    requiredSampleRate: z.ZodCatch<z.ZodOptional<z.ZodNumber>>;
}, z.core.$strip>>>;
