import { z } from 'zod';
declare const entriesSchema: z.ZodRecord<z.ZodString, z.ZodUnion<readonly [z.ZodString, z.ZodObject<{
    deletion: z.ZodString;
}, z.core.$strict>]>>;
type StagedEntries = z.output<typeof entriesSchema>;
export declare const configSecretStaging: (file: string, key: Uint8Array) => {
    read(): Record<string, string | {
        deletion: string;
    }>;
    save(entries: StagedEntries): void;
};
export {};
