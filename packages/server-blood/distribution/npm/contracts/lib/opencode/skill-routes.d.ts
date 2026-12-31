import type { Application } from '../shared/http-contracts.js';
import type { JsonValue } from '../shared/json-values.js';
import type { createProjectDirectoryRuntime } from '../projects/project-directory-runtime.js';
import type { createHttpsCredentialReference } from '../git/credential-resolver.js';
import type { ProviderAccount } from '../git/network-plan-contracts.js';
import type { StoredGitIdentityProfile } from '../git/identity-storage.js';
import type { getCacheKey, scanWithCache } from '../skills-catalog/cache.js';
import type { getCuratedSkillsSources } from '../skills-catalog/curated-sources.js';
import type { CatalogGitOptions } from '../skills-catalog/git.js';
import type { fetchGitHubRepoMetas } from '../skills-catalog/github-meta.js';
import type { installSkillsFromRepository } from '../skills-catalog/install.js';
import type { scanSkillsRepository } from '../skills-catalog/scan.js';
import type { parseSkillRepoSource } from '../skills-catalog/source.js';
import type { SKILL_SCOPE } from './config-files.js';
import type { createOpenCodeLifecycleRuntime } from './lifecycle.js';
import type { readSkillSupportingFile, writeSkillSupportingFile, deleteSkillSupportingFile } from './skill-files.js';
import type { createSkill, deleteSkill, discoverSkills, getSkillSources, isManagedSkillPath, mergeDiscoveredSkills, renameSkill, updateSkill } from './skills.js';
interface TransportAccount {
    credentialId: string;
    status: string;
    credentialRevision: number;
    providerUserId: string;
}
interface SkillSettings {
    skillCatalogs?: unknown;
}
interface CustomCatalogSetting {
    id: string;
    label: string;
    source: string;
    subpath?: string;
    gitIdentityId?: string;
}
type SkillRouteOptions = Pick<ReturnType<typeof createProjectDirectoryRuntime>, 'resolveProjectDirectory' | 'resolveOptionalProjectDirectory'> & Pick<CatalogGitOptions, 'credentialResolver'> & {
    buildOpenCodeUrl: (path: string, prefix: string) => string;
    getOpenCodeAuthHeaders: () => Record<string, string>;
    getOpenCodePort: () => number | null | undefined;
    getManagedOpenCodeProcessEnv: ReturnType<typeof createOpenCodeLifecycleRuntime>['getManagedOpenCodeProcessEnv'];
    readSettingsFromDisk: () => Promise<SkillSettings>;
    sanitizeSkillCatalogs: (value: SkillSettings['skillCatalogs']) => CustomCatalogSetting[] | undefined;
    isUnsafeSkillRelativePath: (value: string) => boolean;
    getSkillSources: typeof getSkillSources;
    discoverSkills: typeof discoverSkills;
    mergeDiscoveredSkills: typeof mergeDiscoveredSkills;
    createSkill: typeof createSkill;
    updateSkill: typeof updateSkill;
    deleteSkill: typeof deleteSkill;
    renameSkill: typeof renameSkill;
    isManagedSkillPath: typeof isManagedSkillPath;
    readSkillSupportingFile: typeof readSkillSupportingFile;
    writeSkillSupportingFile: typeof writeSkillSupportingFile;
    deleteSkillSupportingFile: typeof deleteSkillSupportingFile;
    SKILL_SCOPE: typeof SKILL_SCOPE;
    SKILL_DIR: string;
    getCuratedSkillsSources: typeof getCuratedSkillsSources;
    getCacheKey: typeof getCacheKey;
    scanWithCache: typeof scanWithCache;
    parseSkillRepoSource: typeof parseSkillRepoSource;
    scanSkillsRepository: typeof scanSkillsRepository;
    installSkillsFromRepository: typeof installSkillsFromRepository;
    fetchGitHubRepoMetas: typeof fetchGitHubRepoMetas;
    getProfiles: () => StoredGitIdentityProfile[];
    getProfile: (id: JsonValue) => StoredGitIdentityProfile | null;
    createHttpsCredentialReference?: typeof createHttpsCredentialReference;
    resolveSourceControlAccount?: (account: ProviderAccount) => Promise<TransportAccount | null>;
};
export declare const registerSkillRoutes: (app: Application, dependencies: SkillRouteOptions) => void;
export {};
