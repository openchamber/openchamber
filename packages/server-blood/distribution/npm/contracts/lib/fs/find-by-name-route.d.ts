import type { StartGit } from '../git-process/index.js';
import type { Application } from '../shared/http-contracts.js';
import type { FsRouteDependencies } from './routes.js';
type FindByNameDependencies = Pick<FsRouteDependencies, 'resolveGitBinaryForSpawn' | 'resolveProjectDirectory'> & {
    startGit: StartGit;
};
export declare function registerFindByNameRoute(app: Application, { startGit, resolveGitBinaryForSpawn, resolveProjectDirectory }: FindByNameDependencies): void;
export {};
