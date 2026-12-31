import { z } from 'zod';
declare const memoryRecordSchema: z.ZodRecord<z.ZodString, z.ZodUnknown>;
export type MemoryRecord = z.infer<typeof memoryRecordSchema>;
export type MemoryScope = 'global' | 'project';
export interface MemoryTarget {
    scope: MemoryScope;
    projectId?: string;
}
export type MemoryType = 'fact' | 'preference' | 'reference';
export interface MemoryEntry {
    id: string;
    title: string;
    body: string;
    type: MemoryType;
    createdAt: number;
    updatedAt: number;
    flagged?: boolean;
    sessionId?: string;
}
export interface MemoryWriteInput {
    title?: unknown;
    body?: unknown;
    type?: unknown;
    sessionId?: unknown;
}
export interface MemoryChangedEvent {
    scope: MemoryScope;
    projectId?: string;
}
export interface MemoryDocument {
    version: number;
    entries: MemoryEntry[];
}
export declare const isMemoryText: (value: unknown) => value is string;
export declare const isMemoryType: (value: unknown) => value is MemoryType;
export declare const isMemoryRecord: (value: unknown) => value is MemoryRecord;
export declare const isMemoryTimestamp: (value: unknown) => value is number;
export {};
