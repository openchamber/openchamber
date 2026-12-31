import type { CatalogGitOptions } from './git.js';
import type { JsonObject, JsonValue } from '../shared/json-values.js';
export interface SkillsInstallOptions extends Pick<CatalogGitOptions, 'identity' | 'credentialResolver'> {
    source?: JsonValue | undefined;
    subpath?: JsonValue | undefined;
    scope?: JsonValue | undefined;
    targetSource?: JsonValue | undefined;
    workingDirectory?: string | null;
    userSkillDir?: string | null;
    selections?: {
        skillDir?: JsonValue;
    }[] | null | undefined;
    conflictPolicy?: JsonValue | undefined;
    conflictDecisions?: JsonObject | null | undefined;
    commit?: string;
    recordInstall?: (skill: InstalledSkill) => void;
    canPublish?: (target: string) => boolean;
}
export interface SkillInstallConflict {
    skillName: string;
    scope: 'user' | 'project';
    source: 'agents' | 'opencode';
}
export interface InstalledSkill extends SkillInstallConflict {
    skillDir: string;
    commit?: string;
    installationId?: string;
    contentDigest?: string;
}
export interface SkippedSkill {
    skillName: string;
    reason: string;
}
export type SkillsInstallResult = {
    ok: true;
    installed: InstalledSkill[];
    skipped: SkippedSkill[];
} | {
    ok: false;
    error: {
        kind: 'gitUnavailable' | 'unknown' | 'invalidSource' | 'conflicts' | 'authRequired' | 'networkError';
        message: string;
        conflicts?: SkillInstallConflict[];
    };
};
export declare function installSkillsFromRepository({ source, subpath, identity, credentialResolver, scope, targetSource, workingDirectory, userSkillDir, selections, conflictPolicy, conflictDecisions, commit, recordInstall, canPublish, }?: SkillsInstallOptions): Promise<SkillsInstallResult>;
