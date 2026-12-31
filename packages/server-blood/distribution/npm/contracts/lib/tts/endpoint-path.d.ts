import { z } from 'zod';
declare const stringInput: z.ZodString;
export declare const normalizeEndpointPath: (value: Parameters<typeof stringInput.safeParse>[0]) => {
    value: undefined;
    error?: undefined;
} | {
    error: string;
    value?: undefined;
} | {
    error?: undefined;
    value: string;
};
interface EndpointPathFetchOptions {
    endpointPath: string;
    defaultPath: string;
    baseFetch?: typeof fetch;
}
export declare const createEndpointPathFetch: ({ endpointPath, defaultPath, baseFetch }: EndpointPathFetchOptions) => typeof fetch;
export {};
