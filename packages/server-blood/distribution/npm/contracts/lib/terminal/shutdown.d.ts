export interface TerminalShutdownProcess {
    pid: number;
    kill: (signal?: NodeJS.Signals) => void;
}
export interface TerminalShutdownTarget {
    process: TerminalShutdownProcess;
    shellExecutable: string;
}
export interface TerminalShutdownOptions {
    graceMs?: number;
    limitMs?: number | undefined;
}
export declare function shutdownTerminalProcesses(terminals: TerminalShutdownTarget[], { graceMs, limitMs }?: TerminalShutdownOptions): Promise<void>;
