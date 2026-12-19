import { projectSettingsTabAnchors } from "@/components/sections/projects/projectSettingsTabs";
import { isVSCodeRuntime } from "@/lib/desktop";
import { fetchProjectEnvironment, reloadProjectEnvironment, updateProjectEnvironment } from "@/lib/environmentApi";
import { checkIsGitRepository } from "@/lib/gitApi";
import { saveWorktreeSetupWaitEnabled, updateProjectSetup, updateSharedProjectSetup } from "@/lib/openchamberConfig";
import { iconBackgroundForProjectColor, PROJECT_ICONS, resolveProjectColor } from "@/lib/projectGlyphs";
import { ensureSharedSetupTrusted, resetSharedSetupTrust } from "@/lib/sharedTrustConfirmation";

import type { ProjectSetupWrites } from "../../ui/project-general-tab";
import type { ProjectSettingsSupport } from "../../ui/project-settings-panel";

const ENVIRONMENT_API = { fetchProjectEnvironment, reloadProjectEnvironment, updateProjectEnvironment };
const SETUP_WRITES: ProjectSetupWrites = {
  updateProjectSetup,
  updateSharedProjectSetup: async (project, patch) => Boolean(await updateSharedProjectSetup(project, patch)),
  ensureSharedSetupTrusted: async (project, setup) => { await ensureSharedSetupTrusted(project, setup); },
  resetSharedSetupTrust,
};
const IDENTITY_ICONS = { projectIcons: PROJECT_ICONS, resolveProjectColor, iconBackgroundForProjectColor };

export function projectSettingsSupport(enterpriseMode: boolean): ProjectSettingsSupport {
  return {
    settingsTabAnchors: projectSettingsTabAnchors,
    identityIcons: IDENTITY_ICONS,
    setupWrites: SETUP_WRITES,
    checkIsGitRepository,
    saveWorktreeSetupWaitEnabled,
    environmentApi: ENVIRONMENT_API,
    enterpriseMode,
    vscodeRuntime: isVSCodeRuntime(),
  };
}
