import type { RelayIdentity } from '../relay/identity.js';
import type { Application, Request } from '../shared/http-contracts.js';
import type { HubCaller } from './routes.js';
import type { Satellites } from './satellite.js';
import type { runGitCommand } from '../git/service.js';
export declare function registerSatelliteRoutes(app: Application, { satellites, hubOf, isFilesBlocked, filesBlockedMessage, isIgnored, isProjectRoot, git, startSessionWorktree, getRelayIdentity }: {
    satellites: Satellites;
    hubOf: (req: Request) => Promise<HubCaller | null>;
    isFilesBlocked: () => boolean;
    filesBlockedMessage: string;
    isIgnored: (root: string, relative: string) => Promise<boolean>;
    isProjectRoot: (directory: string) => Promise<boolean>;
    git: typeof runGitCommand;
    startSessionWorktree: (directory: string) => Promise<string | null>;
    getRelayIdentity: () => Promise<RelayIdentity>;
}): void;
