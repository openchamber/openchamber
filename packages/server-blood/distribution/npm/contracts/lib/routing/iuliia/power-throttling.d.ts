import { spawn } from 'node:child_process';
export declare const optOutOfPowerThrottling: ({ platform, pid, run }?: {
    platform?: NodeJS.Platform;
    pid?: number;
    run?: typeof spawn;
}) => import("child_process").ChildProcess | null;
