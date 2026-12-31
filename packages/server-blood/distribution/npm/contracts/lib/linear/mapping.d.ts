import { readTrimmedString } from './parse.js';
import type { LinearTeam } from './teams.js';
type ObjectPrototype = InstanceType<ObjectConstructor>;
type InheritedProjectPath = ObjectPrototype[keyof ObjectPrototype] | ObjectConstructor | ObjectPrototype;
type TeamProjectPaths = Record<string, string | InheritedProjectPath | undefined>;
interface StoredMapping {
    defaultProjectPath: string | null;
    teamProjectPaths: TeamProjectPaths;
}
interface MappingView {
    defaultProjectPath: string | null | undefined;
    teams: (LinearTeam & {
        projectPath: string | InheritedProjectPath | null;
    })[];
}
export declare class LinearMappingError extends Error {
    code: 'INVALID' | 'MALFORMED';
    constructor(message: string, code: 'INVALID' | 'MALFORMED');
}
export declare function getLinearMappingFilePath(): string;
export declare function readStoredLinearMapping(): Partial<StoredMapping>;
export declare function setStoredLinearMapping(input: Parameters<typeof readTrimmedString>[0]): {
    defaultProjectPath: string | null;
    teamProjectPaths: TeamProjectPaths;
};
export declare function mergeLinearMappingView(stored: Partial<StoredMapping> | null | undefined, teams: readonly LinearTeam[]): MappingView;
export {};
