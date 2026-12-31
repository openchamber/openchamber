export interface CommandResult {
    command: unknown;
    success: boolean;
    exitCode?: number | undefined;
    stdout?: string;
    stderr?: string;
    outputTruncated?: true;
    error?: unknown;
}
export declare const createExecJobStore: () => {
    complete(jobId: string, results: CommandResult[]): string;
    get(jobId: string): string | undefined;
};
