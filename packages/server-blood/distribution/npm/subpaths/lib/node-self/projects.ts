import { binding } from '../../native.js';
import { repositoryIdentityOfRemotes } from '../projects/repository-identity.js';
import type { NodeProject, NodeProjectsDependencies } from '../../../contracts/lib/node-self/projects.js';
export type { NodeProject, NodeProjectsDependencies };

type Project = Awaited<ReturnType<NodeProjectsDependencies['readProjects']>>[number];
type Worktrees = Awaited<ReturnType<NodeProjectsDependencies['readWorktrees']>>;
const record = binding<(project: Project, identity: string | null, unread: boolean, prefix: string | undefined,
  branch: string | null, trees: Worktrees | null) => NodeProject>('spaces.machineRecord');
export function createNodeProjectsReader(reader: NodeProjectsDependencies) {
  return async () => Promise.all((await reader.readProjects()).map(async project => {
    const { path } = project;
    const [remotes, prefix, branch, trees] = await Promise.all([
      reader.readRemotes(path).catch(() => null), reader.readPrefix(path).catch(() => undefined),
      reader.readDefaultBranch(path).catch(() => null), reader.readWorktrees(path).catch(() => null),
    ]);
    return record(project, remotes && repositoryIdentityOfRemotes(remotes), !remotes, prefix, branch, trees);
  }));
}
