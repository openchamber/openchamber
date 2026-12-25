import { computed, effect, signal, Text, untracked, View } from "nsh";

import type { ProjectSettingsTab } from "@/components/sections/projects/projectSettingsTabs";
import type { ProjectIdentitySaveData } from "@/components/sections/projects/useProjectIdentityForm";
import type { ProjectSetupState } from "@/components/sections/projects/useProjectSetup";
import type { ProjectEntry } from "@/lib/api/types";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { useConfirmDialog } from "./confirm-dialog";
import { ProjectSettingsPanel } from "./project-settings-panel";
import type { ProjectSettingsPanelProps } from "./project-settings-panel";
import { SettingsPageLayout } from "./settings-page-layout";

export type ProjectsPageProps = {
  tab?: ProjectSettingsTab;
  onTabChange?: (tab: ProjectSettingsTab) => void;
  isMobile?: boolean;
  setupState?: (project: ProjectEntry) => ProjectSetupState;
  panel?: Pick<ProjectSettingsPanelProps, "settingsTabAnchors" | "identityIcons" | "setupWrites" | "checkIsGitRepository" | "saveWorktreeSetupWaitEnabled" | "environmentApi" | "enterpriseMode" | "vscodeRuntime">;
  testID?: string;
};

const lastTab = signal<ProjectSettingsTab>("general");

export function ProjectsPage(props: ProjectsPageProps = {}) {
  const projects = select(useProjectsStore, (state) => state.projects);
  const selectedId = select(useUIStore, (state) => state.settingsProjectsSelectedId);
  const mobile = select(useUIStore, (state) => state.isMobile);
  const { confirm, dialog } = useConfirmDialog(
    { cancel: t("dialog.common.actions.cancel") },
    props.testID ? `${props.testID}-close` : undefined,
  );
  const selected = () => projects().find(({ id }) => id === selectedId()) ?? null;
  effect(() => {
    const active = selectedId();
    const next = selected()?.id ?? projects()[0]?.id ?? null;
    if (next !== active) useUIStore.getState().setSettingsProjectsSelectedId(next);
  });

  const updateIdentity = async (id: string, data: ProjectIdentitySaveData) => {
    useProjectsStore.getState().updateProjectMeta(id, {
      label: data.label,
      icon: data.icon,
      color: data.color,
      iconBackground: data.iconBackground,
      defaultAgent: data.defaultAgent ?? null,
      defaultModel: data.defaultModel ?? null,
      defaultVariant: data.defaultVariant ?? null,
    });
  };
  const openWorktrees = (id: string) => {
    const ui = useUIStore.getState();
    ui.setSettingsDialogOpen(false);
    ui.setWorktreesPageProjectId(id);
  };
  const closeProject = (project: ProjectEntry) => {
    const { id, label, path } = project;
    const name = label?.trim() || path.split(/[\\/]/).pop() || path;
    void confirm({
      title: t("settings.projects.page.closeDialog.title", { name }),
      message: t("settings.projects.page.closeDialog.message"),
      action: t("settings.projects.page.actions.closeProject"),
      destructive: true,
    }).then((confirmed) => { if (confirmed) useProjectsStore.getState().removeProject(id); });
  };
  const changeTab = (tab: ProjectSettingsTab) => {
    lastTab.set(tab);
    props.onTabChange?.(tab);
  };

  const shownId = computed(() => selected()?.id ?? null);
  const content = () => {
    const id = shownId();
    const initialProject = untracked(selected);
    if (!id || !initialProject) return (
      <SettingsPageLayout title={t("settings.page.projects.title")} showSaveStatus namedBySidebar>
        <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{t("settings.projects.page.empty.noProjects")}</Text>
      </SettingsPageLayout>
    );
    const project = () => {
      const current = selected();
      return current?.id === id ? current : initialProject;
    };
    return (
      <>
        <ProjectSettingsPanel
          {...props.panel}
          testID={props.testID ? `${props.testID}-panel` : undefined}
          frame="page"
          project={project()}
          onIdentitySave={(data: ProjectIdentitySaveData) => updateIdentity(id, data)}
          tab={props.tab ?? lastTab()}
          onTabChange={changeTab}
          setupState={props.setupState?.(project())}
          onOpenWorktrees={(props.isMobile ?? mobile()) ? undefined : () => openWorktrees(id)}
          onCloseProject={() => closeProject(project())}
        />
        {dialog}
      </>
    );
  };
  return <View testID={props.testID} class="min-h-0 flex-1">{content()}</View>;
}
