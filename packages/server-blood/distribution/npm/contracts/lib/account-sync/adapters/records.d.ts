import { z } from 'zod';
import type { ApplyOp, ApplyResult, DirtyHint, ItemBody, SyncAdapter } from '../contracts.js';
export declare const jsonObjectSchema: z.ZodRecord<z.ZodString, z.ZodJSONSchema>;
export declare const recordItem: <Value>(value: Value) => {
    item: ItemBody;
    revision: string;
};
type RecordChange<Value> = {
    result: ApplyResult;
    next?: Value | null;
};
export declare const checkedChange: <Schema extends z.ZodType>(op: ApplyOp, current: z.output<Schema> | null, schema: Schema) => RecordChange<z.output<Schema>>;
export declare const watchFiles: (files: readonly string[], markDirty: (hint?: DirtyHint) => void) => () => void;
export declare const adapterOptions: (namespace: string, secret?: boolean) => {
    namespace: string;
    schemaVersion: number;
    upload: {
        mode: 'debounce';
        ms: number;
    };
    keepBase: "body" | "hash";
    compress: boolean;
    pad: boolean;
    available: () => ReturnType<SyncAdapter['available']>;
};
export declare const listedRecord: <Value>(key: string, scope: string, body: Value) => {
    key: string;
    scope: string;
    fingerprint: string;
};
export {};
