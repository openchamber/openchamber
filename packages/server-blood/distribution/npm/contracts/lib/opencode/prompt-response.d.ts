export declare const assertPromptResponse: (response: Response, operation?: string) => Promise<void>;
export declare const assertOpenCodeApiResponse: (response: Pick<Response, 'ok' | 'headers' | 'body'>, operation?: string) => void;
