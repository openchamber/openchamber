import type fs from 'node:fs';
import type { JsonValue } from '@opencode/client';
export interface FileStoreOptions {
    dataDir: string;
    fsPromises?: typeof fs.promises;
    now?: () => number;
}
export declare const hasMessage: (value: unknown) => value is {
    message?: unknown;
};
export declare const hasCode: (value: unknown) => value is {
    code?: unknown;
};
export declare const hasTag: (value: unknown) => value is {
    _tag?: unknown;
};
export declare const isRecord: (value: JsonValue) => value is Record<string, JsonValue>;
export declare const isTimestamp: (value: unknown) => value is number;
