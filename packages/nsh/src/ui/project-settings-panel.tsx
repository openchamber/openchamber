import { Text, View, windowSize } from "nsh";

import type { ProjectSettingsTab } from "@/components/sections/projects/projectSettingsTabs";
import type { ProjectIdentitySaveData } from "@/components/sections/projects/useProjectIdentityForm";
import type { ProjectSetupState } from "@/components/sections/projects/useProjectSetup";
import type { ProjectEntry } from "@/lib/api/types";
import { parseModelIdentifier } from "@/lib/modelIdentifier";

import { direction, t } from "../lib/i18n";
import { memo } from "../state/bind";
import { Button } from "./button";
import { Icon } from "./icon";
import { ProjectActionsTab } from "./project-actions-tab";
import { ProjectEnvironmentSection, type ProjectEnvironmentApi } from "./project-environment-section";
import { ProjectGeneralTab, type ProjectGeneralForm, type ProjectSetupWrites } from "./project-general-tab";
import { bindProjectIdentityForm } from "./project-identity/bind";
import { ProjectSettingsHeader, type ProjectIdentityFormState, type ProjectSettingsHeaderProps } from "./project-settings-header";
import { ProjectWorktreesTab, type CheckIsGitRepository, type SaveWorktreeSetupWait } from "./project-worktrees-tab";
import { ScrollableOverlay } from "./scrollable-overlay";
import { settingsAnchor } from "./settings-anchors";
import { SettingsPageLayout } from "./settings-page-layout";
import { SettingsNewBadge } from "./settings-section";
import { SortableTabsStrip } from "./sortable-tabs-strip";

export type ProjectSettingsIdentityForm = ProjectIdentityFormState & ProjectGeneralForm;

type IdentityBinding = (
  project: () => ProjectEntry,
  save: (data: ProjectIdentitySaveData) => void | Promise<void>,
) => () => ProjectSettingsIdentityForm;

export type ProjectSettingsPanelProps = {
  project: ProjectEntry;
  onIdentitySave: (data: ProjectIdentitySaveData) => void | Promise<void>;
  tab: ProjectSettingsTab;
  onTabChange: (tab: ProjectSettingsTab) => void;
  frame: "page" | "dialog";
  onOpenWorktrees?: () => void;
  onCloseProject?: () => void;
  bindProjectIdentity?: IdentityBinding;
  setupState?: ProjectSetupState;
  vscodeRuntime?: boolean;
  settingsTabAnchors?: (tab: ProjectSettingsTab) => readonly string[];
  identityIcons?: Omit<ProjectSettingsHeaderProps, "form" | "testID">;
  setupWrites?: ProjectSetupWrites;
  checkIsGitRepository?: CheckIsGitRepository;
  saveWorktreeSetupWaitEnabled?: SaveWorktreeSetupWait;
  environmentApi?: ProjectEnvironmentApi;
  enterpriseMode?: boolean;
  testID?: string;
};

export type ProjectSettingsSupport = Pick<ProjectSettingsPanelProps,
  | "settingsTabAnchors" | "identityIcons" | "setupWrites" | "checkIsGitRepository"
  | "saveWorktreeSetupWaitEnabled" | "environmentApi" | "enterpriseMode" | "vscodeRuntime"
>;

const BASE_TABS: readonly ProjectSettingsTab[] = ["general", "actions", "worktrees"];
const ALL_TABS: readonly ProjectSettingsTab[] = [...BASE_TABS, "environment"];
const ignore = () => undefined;
const unavailable = () => Promise.resolve(false);
const noSetup: ProjectSetupState = {
  load: { state: "failed" },
  reload: () => Promise.resolve(),
  write: {
    personalActions: unavailable,
    sharedActions: unavailable,
    hiddenSharedActionIds: unavailable,
    personalCommands: unavailable,
    sharedCommands: unavailable,
    personalTeardownCommands: unavailable,
    sharedTeardownCommands: unavailable,
  },
};

export function displayIdentity(project: ProjectEntry): ProjectSettingsIdentityForm {
  return {
    project,
    name: project.label ?? project.path.split(/[\\/]/).filter(Boolean).at(-1) ?? project.path,
    icon: project.icon ?? null,
    color: project.color ?? null,
    iconBackground: project.iconBackground ?? null,
    setName: ignore,
    setIcon: ignore,
    setColor: ignore,
    setIconBackground: ignore,
    effectiveHasImageIcon: Boolean(project.iconImage),
    showImagePreview: Boolean(project.iconImage),
    hasPendingUploadImageIcon: false,
    pendingUploadIconPreviewUrl: null,
    setPreviewImageFailed: ignore,
    currentIconImage: project.iconImage ?? null,
    hasCustomIcon: project.iconImage?.source === "custom",
    hasRemovableImageIcon: Boolean(project.iconImage),
    isUploadingIcon: false,
    isDiscoveringIcon: false,
    isRemovingCustomIcon: false,
    handleUploadIcon: ignore,
    handleDiscoverIcon: () => Promise.resolve(),
    handleRemoveImageIcon: () => Promise.resolve(),
    defaultAgent: project.defaultAgent ?? undefined,
    parsedDefaultModel: parseModelIdentifier(project.defaultModel) ?? { providerId: "", modelId: "" },
    defaultVariant: project.defaultVariant ?? undefined,
    setDefaultAgent: ignore,
    handleDefaultModelChange: ignore,
    handleDefaultVariantChange: ignore,
  };
}

export function ProjectSettingsPanel(props: ProjectSettingsPanelProps) {
  const identity = props.bindProjectIdentity?.(() => props.project, (data) => props.onIdentitySave(data))
    ?? bindProjectIdentityForm(() => props.project, () => props.onIdentitySave);
  const projectRef = memo(() => ({ id: props.project.id, path: props.project.path }), (previous, next) => previous.id === next.id && previous.path === next.path);
  const tabs = () => props.vscodeRuntime ? BASE_TABS : ALL_TABS;
  const active = () => props.tab === "environment" && props.vscodeRuntime ? "general" : props.tab;
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const setup = () => props.setupState ?? noSetup;
  const compact = () => windowSize().width < 640;
  const closeAnchor = settingsAnchor(() => "projects.close");
  const header = (
    <ProjectSettingsHeader
      form={identity()}
      projectIcons={props.identityIcons?.projectIcons}
      resolveProjectColor={props.identityIcons?.resolveProjectColor}
      iconBackgroundForProjectColor={props.identityIcons?.iconBackgroundForProjectColor}
      projectIconImageSrc={props.identityIcons?.projectIconImageSrc}
      testID={id("header")}
    />
  );
  const strip = (
    <SortableTabsStrip
      testID={id("tabs")}
      items={tabs().map((tab) => ({
        id: tab,
        label: t(`settings.projects.tab.${tab}`),
        accessory: <SettingsNewBadge items={props.settingsTabAnchors?.(tab) ?? []} />,
      }))}
      activeId={active()}
      label={t("sortableTabsStrip.aria.tabs")}
      closeLabel={(label) => label}
      onSelect={(value) => {
        const tab = tabs().find((candidate) => candidate === value);
        if (tab) props.onTabChange(tab);
      }}
      layoutMode="fit"
      variant="active-pill"
      pillSize="form"
      direction={direction()}
      class="h-8 max-w-[32rem]"
    />
  );
  const content = (
    <>
      <If when={active() === "general"}>
        <ProjectGeneralTab
          updateProjectSetup={props.setupWrites?.updateProjectSetup}
          updateSharedProjectSetup={props.setupWrites?.updateSharedProjectSetup}
          ensureSharedSetupTrusted={props.setupWrites?.ensureSharedSetupTrusted}
          resetSharedSetupTrust={props.setupWrites?.resetSharedSetupTrust}
          form={identity()}
          projectRef={projectRef()}
          setupState={setup()}
          vscodeRuntime={props.vscodeRuntime}
          testID={id("general")}
        />
      </If>
      <If when={active() === "actions"}><ProjectActionsTab setupState={setup()} testID={id("actions")} /></If>
      <If when={active() === "worktrees"}>
        <ProjectWorktreesTab
          projectRef={projectRef()}
          setupState={setup()}
          onOpenWorktrees={props.onOpenWorktrees}
          checkIsGitRepository={props.checkIsGitRepository}
          updateProjectSetup={props.setupWrites?.updateProjectSetup}
          saveWorktreeSetupWaitEnabled={props.saveWorktreeSetupWaitEnabled}
          testID={id("worktrees")}
        />
      </If>
      <If when={active() === "environment"}>
        <ProjectEnvironmentSection projectRef={projectRef()} environmentApi={props.environmentApi} enterpriseMode={props.enterpriseMode} testID={id("environment")} />
      </If>
    </>
  );
  if (props.frame === "page") {
    const close = props.onCloseProject ? (
      <View ref={closeAnchor.ref} class={closeAnchor.highlightClass()}>
        <Button testID={id("close")} variant="ghost" size="xs" class="font-normal text-status-error hover:text-status-error" accessibilityLabel={t("settings.projects.page.actions.closeProject")} onPress={() => props.onCloseProject?.()}>
          <Icon name="close" class="size-3.5" />
          <Text>{t("settings.projects.page.actions.closeProject")}</Text>
        </Button>
      </View>
    ) : null;
    return (
      <View testID={props.testID} class="min-h-0 flex-1 bg-background">
        <SettingsPageLayout title={header} headerEnd={close} showSaveStatus outerClass="bg-background">
          <View class="mb-8">{strip}</View>
          <View>{content}</View>
        </SettingsPageLayout>
      </View>
    );
  }
  return (
    <View testID={props.testID} class="min-h-0 flex-1 flex-col @container">
      <View class={compact() ? "shrink-0 gap-6 px-4 pb-5 pt-6" : "shrink-0 gap-6 px-6 pb-5 pt-8"}>
        {header}
        {strip}
      </View>
      <ScrollableOverlay outerClass="min-h-0 flex-1" class="w-full">
        <View class={compact() ? "px-4 pb-6" : "px-6 pb-6"}>{content}</View>
      </ScrollableOverlay>
    </View>
  );
}
