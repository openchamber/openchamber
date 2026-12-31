import fs from 'node:fs';
import type { RunCommand } from '../command-contracts.js';
type DockerSetupAction = 'install_all' | 'install_cli' | 'start_colima' | 'start_desktop';
export interface DockerCheck {
    available: boolean;
    code?: string;
}
export interface DockerSetupJob {
    action: DockerSetupAction;
    running: boolean;
    failure: {
        code: unknown;
        message: unknown;
        output: unknown;
    } | null;
}
interface DockerSetupOptions {
    runCommand: RunCommand;
    findProgram: (name: string) => string | null;
    dockerPath?: string;
    environment?: NodeJS.ProcessEnv;
    check: () => Promise<DockerCheck>;
    platform?: NodeJS.Platform;
    pathExists?: typeof fs.existsSync;
    home?: string;
    wait?: (milliseconds: number) => Promise<void>;
    logger?: {
        warn?: (message: string) => void;
    };
}
export declare const DOCKER_SETUP_ACTIONS: string[];
export declare function createDockerSetup({ runCommand, findProgram, dockerPath, environment, check, platform, pathExists, home, wait, logger, }: DockerSetupOptions): {
    describe: (checked: DockerCheck) => Promise<{
        remedy: string | null;
        job: DockerSetupJob | null;
        memory: {
            bytes: number;
            engine: string;
            low: boolean;
        } | null;
    }>;
    start: (action: string) => Promise<DockerSetupJob>;
    readJob: () => DockerSetupJob | null;
};
export {};
