import { Text, View } from "nsh";
import type { JSX } from "nsh";
import type { GitWorktreeArchive } from "@/lib/api/types";
import { useProjectsStore } from "@/stores/useProjectsStore";
import type { WorktreeMetadata } from "@/types/worktree";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { cx } from "./class-names";
import { Icon } from "./icon";
import { SettingsInfoHint } from "./settings-info-hint";
import { SettingsSection } from "./settings-section";
import { Spinner } from "./spinner";

type ProjectRef = { id: string; path: string };

export type WorktreeSectionContentProps = {
  projectRef?: ProjectRef | null;
  deviceInfo?: { isMobile: boolean; isTablet: boolean };
  isGitRepository?: boolean | null;
  worktrees?: readonly WorktreeMetadata[];
  isLoadingWorktrees?: boolean;
  formatPathForDisplay?: (path: string) => string;
  onDeleteWorktree?: (worktree: WorktreeMetadata) => void;
  archives?: readonly GitWorktreeArchive[];
  archivedWorktreeLabel?: (archive: GitWorktreeArchive) => string;
  archiveBusyIds?: ReadonlySet<string>;
  onRestoreArchive?: (projectRef: ProjectRef, archive: GitWorktreeArchive) => void;
  onDeleteArchive?: (projectRef: ProjectRef, archive: GitWorktreeArchive) => void;
  archiveDialog?: JSX.Element;
  testID?: string;
};

const defaultArchiveLabel = (archive: GitWorktreeArchive): string =>
  archive.title || archive.branch || archive.path.split("/").filter(Boolean).pop() || archive.path;

const ROW_ACTION =
  "h-7 w-7 shrink-0 items-center justify-center rounded text-muted-foreground transition-opacity hover:bg-destructive/10 hover:text-destructive focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring";

export function WorktreeSectionContent(props: WorktreeSectionContentProps) {
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const activeProject = () => useProjectsStore((state) => state.getActiveProject());

  return () => {
    const alwaysShowActions = Boolean(props.deviceInfo?.isMobile || props.deviceInfo?.isTablet);
    const active = activeProject();
    const projectRefProp = props.projectRef ?? null;
    const projectPath = projectRefProp?.path ?? active?.path ?? null;
    const projectRef: ProjectRef | null =
      projectRefProp?.id && projectRefProp.path
        ? { id: projectRefProp.id, path: projectRefProp.path }
        : active?.id && projectPath
          ? { id: active.id, path: projectPath }
          : null;
    const displayPath = (path: string) => props.formatPathForDisplay?.(path) ?? path;
    const actionVisibility = alwaysShowActions ? "opacity-100" : "opacity-0 transition-opacity group-hover:opacity-100";

    if (!projectPath || props.isGitRepository === false) {
      return (
        <SettingsSection testID={props.testID} title={t("settings.projects.page.section.worktree")}>
          <Text testID={id("state")} class="text-[12.5px] leading-[18px] text-muted-foreground">
            {!projectPath ? t("settings.openchamber.worktrees.state.selectProject") : t("settings.openchamber.worktrees.state.gitOnly")}
          </Text>
        </SettingsSection>
      );
    }

    const worktrees = props.worktrees ?? [];
    const archives = projectRef ? props.archives ?? [] : [];
    const labelOf = props.archivedWorktreeLabel ?? defaultArchiveLabel;

    return (
      <SettingsSection
        testID={props.testID}
        title={t("settings.openchamber.worktrees.list.title")}
        titleAccessory={<SettingsInfoHint>{t("settings.openchamber.worktrees.list.tooltip")}</SettingsInfoHint>}
      >
        <>
          {props.isLoadingWorktrees ? (
            <Text testID={id("state")} class="text-[12.5px] leading-[18px] text-muted-foreground">
              {t("settings.openchamber.worktrees.list.loading")}
            </Text>
          ) : worktrees.length === 0 ? (
            <Text testID={id("state")} class="text-[12.5px] leading-[18px] text-muted-foreground">
              {t("settings.openchamber.worktrees.list.empty")}
            </Text>
          ) : (
            <View testID={id("worktrees")} class="gap-1">
              {worktrees.map((worktree, index) => (
                <View testID={id(`worktree-${index}`)} class="group w-full flex-row items-center gap-2 py-1.5">
                  <View class="min-w-0 flex-1">
                    <View class="min-w-0 flex-row items-center gap-2">
                      <Text testID={id(`worktree-${index}-label`)} class="min-w-0 truncate whitespace-nowrap text-[12.5px] leading-[18px] text-foreground">
                        {worktree.label || worktree.branch || t("settings.openchamber.worktrees.list.detachedHead")}
                      </Text>
                    </View>
                    <Text testID={id(`worktree-${index}-path`)} class="truncate whitespace-nowrap text-[12px] leading-[17px] text-muted-foreground">
                      {displayPath(worktree.path)}
                    </Text>
                  </View>
                  <View
                    testID={id(`worktree-${index}-delete`)}
                    role="button"
                    focusable
                    accessibilityLabel={t("settings.openchamber.worktrees.list.deleteWorktreeAria", {
                      name: worktree.branch || worktree.label || worktree.path,
                    })}
                    onPress={() => props.onDeleteWorktree?.(worktree)}
                    class={cx(ROW_ACTION, actionVisibility)}
                  >
                    <Icon name="delete-bin" class="h-4 w-4" />
                  </View>
                </View>
              ))}
            </View>
          )}
          {projectRef && archives.length > 0 ? (
            <View testID={id("archives")} class="mt-4 gap-1">
              <Text class="text-[13.5px] leading-[20px] font-medium text-foreground">{t("settings.openchamber.worktrees.archived.title")}</Text>
              {archives.map((archive, index) => {
                const label = labelOf(archive);
                const busy = props.archiveBusyIds?.has(archive.id) === true;
                return (
                  <View testID={id(`archive-${index}`)} class="group w-full flex-row items-center gap-2 py-1.5">
                    <View class="min-w-0 flex-1">
                      <Text testID={id(`archive-${index}-label`)} class="min-w-0 truncate whitespace-nowrap text-start text-[12.5px] leading-[18px] text-foreground">
                        {label}
                      </Text>
                      <Text testID={id(`archive-${index}-path`)} class="truncate whitespace-nowrap text-[12px] leading-[17px] text-muted-foreground">
                        {`${archive.branch && archive.branch !== label ? `${archive.branch} · ` : ""}${displayPath(archive.path)}`}
                      </Text>
                    </View>
                    <Button
                      testID={id(`archive-${index}-restore`)}
                      size="xs"
                      variant="outline"
                      class="shrink-0"
                      disabled={busy}
                      onPress={() => props.onRestoreArchive?.(projectRef, archive)}
                      accessibilityLabel={t("sessions.archive.worktree.restoreAria", { label })}
                    >
                      {busy ? <Spinner class="size-3" /> : <Icon name="inbox-unarchive" class="size-3.5" />}
                      <Text>{t("sessions.archive.worktree.restore")}</Text>
                    </Button>
                    <View
                      testID={id(`archive-${index}-delete`)}
                      role="button"
                      focusable
                      disabled={busy}
                      accessibilityState={{ disabled: busy }}
                      accessibilityLabel={t("sessions.archive.worktree.deleteAria", { label })}
                      onPress={() => props.onDeleteArchive?.(projectRef, archive)}
                      class={cx(ROW_ACTION, actionVisibility)}
                    >
                      <Icon name="delete-bin" class="h-4 w-4" />
                    </View>
                  </View>
                );
              })}
            </View>
          ) : null}
          {props.archiveDialog ?? null}
        </>
      </SettingsSection>
    );
  };
}
