import { computed, effect, platform, untracked } from "nsh";

import { readCatalogSettings, writeCatalogSettings } from "@/components/sections/skills/catalog/catalogSettings";
import { MCP_SKILLS_SETTING, useExperimentalFlagSetting } from "@/hooks/useExperimentalFlagSetting";
import { SettingsDirectoryContext } from "@/hooks/useSettingsDirectory";
import type { GitIdentityProfile } from "@/lib/api/git-identity";
import { nodeIdOfLocation } from "@/lib/locations/location";
import { readSourceControlProvider } from "@/lib/source-control/providers/registry";
import { getSkillSwitchState } from "@/stores/skillSwitch";
import { useGitIdentitiesStore } from "@/stores/useGitIdentitiesStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { createSkillsCatalogStore, useSkillsCatalogStore } from "@/stores/useSkillsCatalogStore";
import {
  invalidateSkillsLoadCache,
  selectSkillPoliciesForDirectory,
  selectSkillsForDirectory,
  selectSkillsLoadedForDirectory,
  useSkillsStore,
} from "@/stores/useSkillsStore";
import type { DiscoveredSkill } from "@/stores/useSkillsStore";
import { useUIStore } from "@/stores/useUIStore";

import { select, track } from "../../state/bind";
import { t } from "../../lib/i18n";
import { useProjectsInSidebarOrder } from "../../ported/components/session/sidebar/list/useProjectsInSidebarOrder";
import { provide, useHook } from "../../state/hooks/use-hook";
import { SkillsCatalogPage } from "../../ui/skills-catalog-page";
import type { SkillsCatalogPageProps } from "../../ui/skills-catalog-page";
import { SkillsPage } from "../../ui/skills-page";
import { SkillsSidebar } from "../../ui/skills-sidebar";
import { hasSettingsCheckout } from "./settings-directory";
import { settingsTargetHost } from "./settings-target";

const pointerFine = platform.idiom !== "phone" && platform.idiom !== "pad";

const signsInOnItsOwn = (profile: GitIdentityProfile): boolean =>
  (profile.transport === "account" && Boolean(profile.account)) || (profile.transport === "ssh" && Boolean(profile.sshCredentialId));

function skillsDirectory() {
  const host = settingsTargetHost("library", "checkout", async (confirm) => {
    const { skillDraft } = useSkillsStore.getState();
    if (!skillDraft) return true;
    const discard = await confirm({
      title: t("settings.snippets.sidebar.dialog.discardTitle"),
      message: skillDraft.name,
      action: t("settings.snippets.sidebar.dialog.discard"),
      destructive: true,
    });
    return discard && useSkillsStore.getState().skillDraft === skillDraft;
  });
  return { host, directory: computed(() => host.target().routeDirectory) };
}

export function SkillsInstalledPageHost(props: { testID?: string }) {
  const { directory } = skillsDirectory();
  const state = computed(() => track(useSkillsStore));
  const store = useSkillsStore.getState();
  return (
    <SkillsPage
      testID={props.testID}
      view="installed"
      settingsDirectory={directory()}
      hasSettingsCheckout={hasSettingsCheckout(directory())}
      skills={selectSkillsForDirectory(state(), directory())}
      skillsLoaded={selectSkillsLoadedForDirectory(state(), directory())}
      selectedSkillName={state().selectedSkillName}
      skillDraft={state().skillDraft}
      setSelectedSkill={store.setSelectedSkill}
      setSkillDraft={store.setSkillDraft}
      getSkillDetail={store.getSkillDetail}
      createSkill={store.createSkill}
      updateSkill={store.updateSkill}
      readSupportingFile={store.readSupportingFile}
      writeSupportingFile={store.writeSupportingFile}
      deleteSupportingFile={store.deleteSupportingFile}
    />
  );
}

export function SkillsCatalogPageHost(props: { testID?: string }) {
  const { host, directory } = skillsDirectory();
  const catalogStore = computed(() => {
    const destination = host.scopedDirectory();
    return destination ? untracked(() => createSkillsCatalogStore(destination, true)) : useSkillsCatalogStore;
  });
  const catalog = computed(() => track(catalogStore()));
  const profiles = select(useGitIdentitiesStore, (state) => state.profiles);
  const projects = select(useProjectsStore, (state) => state.projects);
  const ordered = useHook(() => useProjectsInSidebarOrder(projects()));
  const activeProjectId = select(useProjectsStore, (state) => state.activeProjectId);
  const remote = computed(() => nodeIdOfLocation(directory()));
  effect(() => {
    if (!remote()) untracked(() => void useGitIdentitiesStore.getState().loadProfiles());
  });

  const saveRemovedCatalog = async (id: string, target: string | null) => {
    const settings = await readCatalogSettings(target);
    if (!settings) return false;
    const saved = await writeCatalogSettings((settings.skillCatalogs ?? []).filter((entry) => entry.id !== id), target);
    return saved.ok;
  };

  const addCatalogProps: NonNullable<SkillsCatalogPageProps["addCatalogProps"]> = {
    readCatalogs: async () => {
      const settings = await readCatalogSettings(directory());
      return settings ? settings.skillCatalogs ?? [] : null;
    },
    writeCatalogs: (catalogs) => writeCatalogSettings(catalogs, directory()),
    get identities() { return remote() ? [] : profiles().filter(signsInOnItsOwn); },
    get knownIdentities() { return remote() ? [] : profiles(); },
    get remote() { return Boolean(remote()); },
    isVSCodeRuntime: host.vscode,
    descriptorOf: readSourceControlProvider,
    scanRepo: (request) => catalogStore().getState().scanRepo(request),
    get isScanning() { return catalog().isScanning; },
    onSaved: async (catalogId) => {
      const store = catalogStore().getState();
      if (await store.loadCatalog({ refresh: true })) await store.loadSource(catalogId, { refresh: true });
      store.setSelectedSource(catalogId);
    },
  };
  const installProps: NonNullable<SkillsCatalogPageProps["installProps"]> = {
    installSkills: (request, options) => catalogStore().getState().installSkills(request, options),
    loadSource: (sourceId, options) => catalogStore().getState().loadSource(sourceId, options),
    get isInstalling() { return catalog().isInstalling; },
    get settingsDirectory() { return { checkout: host.target().directory }; },
    get projects() { return ordered(); },
    get activeProjectId() { return activeProjectId(); },
  };

  return <>
    <SkillsCatalogPage
      testID={props.testID}
      mode="external"
      onModeChange={() => undefined}
      showModeTabs={false}
      catalog={catalog()}
      settingsDirectory={directory()}
      hasCheckout={hasSettingsCheckout(directory())}
      projectSelector={host.projectSelector()}
      deleteSkill={useSkillsStore.getState().deleteSkill}
      saveRemovedCatalog={saveRemovedCatalog}
      addCatalogProps={addCatalogProps}
      installProps={installProps}
    />
    {host.dialog}
  </>;
}

export function SkillsSidebarHost(props: { onItemSelect?: () => void }) {
  const { host, directory } = skillsDirectory();
  const state = computed(() => track(useSkillsStore));
  const isMobile = select(useUIStore, (ui) => ui.isMobile);
  effect(() => {
    const current = directory();
    untracked(() => void useSkillsStore.getState().loadSkills(current));
  });
  const offReason = (skill: DiscoveredSkill) => {
    const policies = selectSkillPoliciesForDirectory(state(), directory());
    if (!policies) return null;
    const switchState = getSkillSwitchState(policies, skill.id);
    if (switchState.enabled) return null;
    return switchState.switchable ? "switch" as const : "policy" as const;
  };
  const store = useSkillsStore.getState();
  const mcpSkills = useHook(() => {
    const current = directory();
    return useExperimentalFlagSetting(MCP_SKILLS_SETTING, () => {
      invalidateSkillsLoadCache(current);
      void store.loadSkills(current);
    });
  }, [provide(SettingsDirectoryContext, directory)]);
  return <>
    <SkillsSidebar
      onItemSelect={props.onItemSelect}
      settingsDirectory={directory()}
      projectSelector={host.projectSelector()}
      skills={selectSkillsForDirectory(state(), directory())}
      selectedSkillName={state().selectedSkillName}
      setSelectedSkill={store.setSelectedSkill}
      setSkillDraft={store.setSkillDraft}
      loadSkills={store.loadSkills}
      mcpSkillsSetting={mcpSkills()}
      deleteSkill={store.deleteSkill}
      renameSkill={store.renameSkill}
      getSkillDetail={store.getSkillDetail}
      skillOffReason={offReason}
      isMobile={isMobile()}
      hasFinePointer={pointerFine}
    />
    {host.dialog}
  </>;
}
