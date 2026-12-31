export interface FileOpenRequest {
    path: string | null;
    directory?: string | null;
    sessionId?: string | null;
}
export interface FileOpenDependencies {
    emit: (request: {
        path: string;
        directory: string | null;
        sessionId: string | null;
    }) => number;
    stat?: (target: string) => Promise<{
        isFile(): boolean;
        size: number;
    }>;
}
export declare const createFileOpenRequester: ({ emit, stat }: FileOpenDependencies) => {
    request: ({ path: raw, directory, sessionId }: FileOpenRequest) => Promise<{
        path: string;
        size: number;
        opened: boolean;
    }>;
};
