import type { ManagedOpenCodeLaunch } from '../opencode/launch-contract.js';
export declare function managedMoveDatabase({ binary, args, cwd, env }: ManagedOpenCodeLaunch): Promise<string>;
export declare function checkpointMoveImport(file: string, sessionId: string, operation: string, digest: string): void;
