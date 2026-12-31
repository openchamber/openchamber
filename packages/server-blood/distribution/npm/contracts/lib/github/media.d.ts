interface MediaRequest {
    urls: string[];
    raw: boolean;
    authorized: boolean;
}
interface MediaRead {
    secret: string;
    instance: string;
    repository: {
        owner: string;
        repo: string;
    };
    token?: string | undefined;
    range?: string | undefined;
    signal: AbortSignal;
    fetch?: typeof fetch;
}
export declare function decodeGitHubMediaSecret(secret: string): URL;
export declare function gitHubMediaRequest(secret: string, instance: string, repository: MediaRead['repository']): MediaRequest;
export declare function sniffMediaType(bytes: Uint8Array): "image/avif" | "image/gif" | "image/jpeg" | "image/png" | "image/webp" | "video/mp4" | "video/quicktime" | "video/webm" | null;
export declare function readGitHubMedia({ secret, instance, repository, token, range: requestedRange, signal, fetch: fetchImpl }: MediaRead): Promise<Response>;
export {};
