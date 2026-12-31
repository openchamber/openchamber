import type { NodeProject } from '../node-self/projects.js';
type HubProject = Pick<NodeProject, 'name' | 'identity'> & {
    prefix?: string | undefined;
};
type MachineProject = HubProject & Pick<NodeProject, 'directory'> & {
    worktrees: readonly {
        directory: string;
    }[];
};
export declare const HUB_PROJECTS_WAIT_MS = 1000;
export declare const machineProjectName: (projects: readonly MachineProject[], readHubProjects: () => Promise<readonly HubProject[]>, directory: string) => Promise<string>;
export {};
