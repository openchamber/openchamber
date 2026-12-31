import { z } from 'zod';
interface ShellReaderOptions {
    fetchImpl: (url: string | URL, init?: RequestInit) => Promise<Response>;
    buildOpenCodeUrl: (fetchPath: string, query: string) => string | URL;
    getOpenCodeAuthHeaders: () => Record<string, string>;
    timeoutMs: number;
}
declare const shellSchema: z.ZodObject<{
    status: z.ZodString;
    file: z.ZodString;
    exit: z.ZodOptional<z.ZodNumber>;
}, z.core.$strip>;
export declare const createShellReader: ({ fetchImpl, buildOpenCodeUrl, getOpenCodeAuthHeaders, timeoutMs }: ShellReaderOptions) => (shellId: string, directory: string) => Promise<z.infer<typeof shellSchema> | 'gone' | null>;
export {};
