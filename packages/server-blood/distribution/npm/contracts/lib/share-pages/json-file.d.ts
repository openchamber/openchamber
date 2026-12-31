import type { z } from 'zod';
import type { ShareStoreOptions } from './contracts.js';
export declare const pageSnapshot: (page: {
    archivedAt?: number | null | undefined;
}) => (archivedAt: number | null | undefined) => string;
export declare const parseStoredJson: <Schema extends z.ZodType>(raw: string, schema: Schema) => z.ZodSafeParseResult<z.infer<Schema>>;
export declare const createJsonFile: <Schema extends z.ZodType>({ fsPromises, path, dataDir, now }: ShareStoreOptions, name: string, schema: Schema, empty: () => z.infer<Schema>) => {
    read: () => Promise<z.infer<Schema>>;
    update: <Result>(change: (current: z.infer<Schema>) => Promise<Result> | Result) => Promise<Result>;
};
