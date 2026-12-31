export type TunnelAvailability = {
    available: true;
    path: string;
    version: string | null;
} | {
    available: false;
    path: string | null;
    version: null;
};
export declare function checkTunnelApiReachability(url: string): Promise<{
    reachable: boolean;
    status: number;
    error: null;
} | {
    reachable: boolean;
    status: null;
    error: string;
}>;
export declare function interruptTunnelProcess(child: ChildProcess): void;
import type { ChildProcess } from 'node:child_process';
