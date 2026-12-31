import type { ListedSkill, discoverSkills, isManagedSkillPath, mergeDiscoveredSkills } from './skills.js';
type Directory = string | null;
type ReadOpenCodeSkills = () => Promise<ListedSkill[] | null>;
interface SkillListDependencies {
    discoverSkills: typeof discoverSkills;
    mergeDiscoveredSkills: typeof mergeDiscoveredSkills;
    isManagedSkillPath: typeof isManagedSkillPath;
}
export declare const createOpenCodeSkillListReader: (waitMs?: number) => (scope: string, read: ReadOpenCodeSkills, onDisk: readonly ListedSkill[]) => Promise<{
    skills: ListedSkill[];
    current: boolean;
    answered: boolean;
    modelSkillIds?: undefined;
} | {
    skills: ListedSkill[];
    modelSkillIds: string[] | undefined;
    current: boolean;
    answered: boolean;
}>;
export declare const createSkillListReader: ({ discoverSkills, mergeDiscoveredSkills, isManagedSkillPath }: SkillListDependencies) => (scope: string, directory: Directory, readOpenCodeSkills: ReadOpenCodeSkills) => Promise<{
    skills: ({
        name: string;
        path: string;
        scope: "project" | "user";
        source: "agents" | "claude" | "opencode";
        description: string;
        sources: {
            md: {
                description: string;
            };
        };
        renamable: boolean;
    } | {
        name: string;
        path: string;
        scope: "project" | "user";
        source: "agents" | "claude" | "opencode";
        description: string;
        sources: {
            md: {
                description: string;
            };
        };
        renamable: boolean;
        id: string;
    })[];
    modelSkillIds: string[] | undefined;
    complete: boolean;
}>;
export {};
