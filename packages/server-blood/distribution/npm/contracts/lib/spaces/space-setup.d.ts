import { z } from 'zod';
import type { CommandOptions, CommandResult } from './command-contracts.js';
import type { SpaceRecord, createSpaceRecords } from './space-records.js';
export declare const MAX_SETUP_COMMANDS = 100;
export declare const MAX_SETUP_COMMAND_LENGTH = 4000;
export declare const setupCommandsSchema: z.ZodPipe<z.ZodArray<z.ZodString>, z.ZodTransform<string[], string[]>>;
export declare const MAX_KEPT_OUTPUT_LINES = 200;
export declare const MAX_KEPT_OUTPUT_CHARACTERS: number;
export declare const keptOutputOf: <Text>(text: Text) => string;
export interface SpaceSetupOptions {
    exec: (spaceId: string, argv: string[], options: CommandOptions) => Promise<CommandResult>;
    records: Pick<ReturnType<typeof createSpaceRecords>, 'update'>;
    announce?: (spaceId: string) => void;
    logger?: Pick<Console, 'warn'>;
    now?: () => Date;
}
export declare function createSpaceSetup({ exec, records, announce, logger, now }: SpaceSetupOptions): {
    start: (spaceId: string, { projectPath, commands }: {
        projectPath: string;
        commands: string[];
    }) => void;
    isRunning: (spaceId: string) => boolean;
    describe: (spaceId: string, record: SpaceRecord | null) => {
        state: string;
        index: number;
        total: number;
        command: string | undefined;
        exitCode?: undefined;
        timedOut?: undefined;
        startedAt?: undefined;
        finishedAt?: undefined;
    } | {
        state: string;
        total: number;
        index?: undefined;
        command?: undefined;
        exitCode?: undefined;
        timedOut?: undefined;
        startedAt?: undefined;
        finishedAt?: undefined;
    } | {
        state: string;
        index: number;
        total: number;
        command: string;
        exitCode: number | null;
        timedOut: boolean;
        startedAt: string | null;
        finishedAt: string;
    } | null;
    outputOf: (record: SpaceRecord | null) => string | null;
};
