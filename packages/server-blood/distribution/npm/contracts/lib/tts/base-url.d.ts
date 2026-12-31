declare const isString: (value: unknown) => value is string;
export declare const normalizeCustomOpenAIBaseURL: (value: Parameters<typeof isString>[0]) => {
    value: undefined;
    error?: undefined;
    code?: undefined;
} | {
    error: string;
    code: string;
    value?: undefined;
} | {
    error?: undefined;
    code?: undefined;
    value: string;
};
export {};
