import type { InstalledSourceEntry } from '../skills-catalog/installed-sources.js';
import { parseSkillRepoSource } from '../skills-catalog/source.js';
export declare const validSkillFolder: (name: string) => boolean;
export declare function checkedInstallationId(folder: string | null | undefined, expected: string | null): string | null;
export declare function catalogInstallation(records: InstalledSourceEntry[] | undefined, name: string, catalog: string, subpath: string, directory: string | null, discovered: boolean, repo: Extract<ReturnType<typeof parseSkillRepoSource>, {
    ok: true;
}>): {
    isInstalled: boolean;
} | {
    scope: string;
    source: string;
    installationId: string;
    isInstalled: boolean;
};
