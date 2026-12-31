import { getNpmInfo as defaultGetNpmInfo } from '../npm/npm-registry.js';
import { isExactSemver as defaultIsExactSemver, parseNpmSpec as defaultParseNpmSpec, parsePathSpec as defaultParsePathSpec, parsedKindForSpec as defaultParsedKindForSpec } from './plugin-spec.js';
import type { ProjectDirectoryResolution } from '../projects/project-directory-runtime.js';
import type { Application, Request } from '../shared/http-contracts.js';
import type { PluginSwitchStore } from './plugin-switches.js';
import type { PluginEntry, PluginInput, PluginFileInput } from './plugins.js';
import type { JsonValue } from '../shared/json-values.js';
type Directory = ProjectDirectoryResolution['directory'];
type PluginListing = ({
    switchState?: string;
} | {
    fileName: string;
    switchState?: never;
}) & {
    options?: JsonValue;
    spec?: string;
};
type PluginSwitchResult = {
    enabled: boolean;
    resource: string;
    changed: boolean;
};
type PluginEntryInput = PluginInput;
export interface PluginRouteDependencies {
    resolveOptionalProjectDirectory(request: Request): Promise<Pick<ProjectDirectoryResolution, 'directory' | 'error'>>;
    listPluginEntries(directory: Directory, store: PluginSwitchStore | null): PluginEntry[];
    getPluginEntry(id: string | undefined, directory: Directory, store: PluginSwitchStore | null): PluginListing | null;
    createPluginEntry(entry: PluginEntryInput, directory: Directory): void;
    updatePluginEntry(id: string, updates: PluginEntryInput, directory: Directory, paired?: boolean): void;
    deletePluginEntry(id: string | undefined, directory: Directory): void;
    setPluginEntryEnabled(id: string | undefined, enabled: boolean, directory: Directory, store: PluginSwitchStore | null): PluginSwitchResult;
    setPluginFileEnabled(id: string | undefined, enabled: boolean, directory: Directory, store: PluginSwitchStore | null): PluginSwitchResult;
    listPluginDirFiles(directory: Directory, store: PluginSwitchStore | null): PluginListing[];
    readPluginDirFile(id: string | undefined, directory: Directory): {
        fileName: string;
        scope: string;
        content: string;
    } | null;
    writePluginDirFile(file: PluginFileInput, directory: Directory, options?: {
        overwrite?: boolean;
    }): void;
    deletePluginDirFile(id: string | undefined, directory: Directory): void;
    encodePluginId(prefix: 'file', value: string): string;
    decodePluginId(id: string | undefined): {
        prefix: string;
    };
    pluginSwitchStore?: PluginSwitchStore | null;
    isPluginSwitchAvailable?: () => boolean;
    refreshPluginSwitches?: () => Promise<{
        updated: boolean;
    } | void>;
    getNpmInfo?: typeof defaultGetNpmInfo;
    parseNpmSpec?: typeof defaultParseNpmSpec;
    parsePathSpec?: typeof defaultParsePathSpec;
    isExactSemver?: typeof defaultIsExactSemver;
    parsedKindForSpec?: typeof defaultParsedKindForSpec;
}
export declare const registerPluginRoutes: (app: Application, dependencies: PluginRouteDependencies) => void;
export {};
