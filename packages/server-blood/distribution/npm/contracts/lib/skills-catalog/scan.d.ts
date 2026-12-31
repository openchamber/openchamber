import type { CatalogGitOptions } from './git.js';
import type { JsonValue } from '../shared/json-values.js';
export interface SkillsScanOptions extends Pick<CatalogGitOptions, 'identity' | 'credentialResolver'> {
    source?: string | undefined;
    subpath?: JsonValue | undefined;
    defaultSubpath?: string | undefined;
}
export interface SkillsCatalogItem {
    repoSource: string;
    repoSubpath: string | undefined;
    skillDir: string;
    skillName: string;
    frontmatterName: string | undefined;
    description: string | undefined;
    installable: boolean;
    warnings: string[] | undefined;
}
export type SkillsScanResult = {
    ok: true;
    items: SkillsCatalogItem[];
} | {
    ok: false;
    error: {
        kind: 'gitUnavailable' | 'invalidSource' | 'authRequired' | 'networkError';
        message: string;
    };
};
export declare function scanSkillsRepository({ source, subpath, defaultSubpath, identity, credentialResolver, }?: SkillsScanOptions): Promise<SkillsScanResult>;
