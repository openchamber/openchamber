export declare const EXEC_JOB_MAX_OUTPUT_BYTES: number;
interface ExecOutput {
    stdout: string;
    stderr: string;
    capturedBytes: number;
    outputTruncated?: true;
}
export declare const createExecOutput: (maxBytes: number) => {
    stdout: (chunk: Buffer) => void;
    stderr: (chunk: Buffer) => void;
    finish(): ExecOutput;
};
export {};
