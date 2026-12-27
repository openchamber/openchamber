import { Image, signal, Text, untracked, View } from "nsh";
import type { ImageAsset } from "nsh";

import type { ProjectSetup } from "@/lib/openchamberConfig";
import type { ProjectSetupState } from "@/components/sections/projects/useProjectSetup";
import {
  PROJECT_ACTION_PLATFORMS,
  projectActionIconName,
  canWriteShared,
  deleteProjectAction,
  listProjectActions,
  saveProjectAction,
  setSharedActionHidden,
  type ProjectActionEntry,
} from "@/components/sections/projects/projectSetupModel";
import { isDesktopShell } from "@/lib/desktop";
import { useDesktopSshStore } from "@/stores/useDesktopSshStore";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { Button } from "./button";
import { cx } from "./class-names";
import { useConfirmDialog } from "./confirm-dialog";
import { ContextMenu, ContextMenuItem } from "./context-menu";
import { DropdownMenu, DropdownMenuItem } from "./dropdown-menu/dropdown-menu";
import { Icon, type IconName } from "./icon";
import { icons } from "./icons";
import { ProjectActionEditorDialog, type ProjectActionEditorTarget } from "./project-action-editor-dialog";
import { ProjectScopeChip, ProjectSetupUnavailable } from "./project-settings-bits";
import { SettingsCardPill } from "./settings-cards";
import { SettingsSection } from "./settings-section";
import { toast } from "./toast";

type MenuItem = { label: string; icon: IconName; destructive?: boolean; onSelect: () => void };

const ACTION_ICONS: ReadonlyMap<string, ImageAsset> = new Map(Object.entries(icons));

const platformLabels = (entry: ProjectActionEntry) =>
  entry.action.platforms?.map((value) => PROJECT_ACTION_PLATFORMS.find((platform) => platform.value === value)?.label ?? value).join(", ") ?? "";

const LABEL = "text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const MICRO = "text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";

function ActionsGrid(props: { setup: ProjectSetup; setupState: ProjectSetupState; testID?: string }) {
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const { confirm, dialog: confirmDialog } = useConfirmDialog({ cancel: t("dialog.common.actions.cancel") }, id("confirm"));
  const editing = signal<{ target: ProjectActionEditorTarget; entry: ProjectActionEntry | null } | null>(null);
  const isMobile = select(useUIStore, (state) => state.isMobile);
  const desktopSshInstances = select(useDesktopSshStore, (state) => state.instances);
  const entries = () => listProjectActions(props.setup);
  const shareable = () => canWriteShared(props.setup);

  const settle = async (ok: boolean): Promise<boolean> => {
    if (!ok) toast.error(t("settings.projects.actions.toast.saveFailed"));
    await props.setupState.reload();
    return ok;
  };

  const remove = async (entry: ProjectActionEntry): Promise<boolean> => {
    const { setup, write } = untracked(() => ({ setup: props.setup, write: props.setupState.write }));
    if (entry.source === "shared") {
      const confirmed = await confirm({
        title: t("settings.projects.actions.confirmDelete.title", { name: entry.action.name }),
        message: t("settings.projects.actions.confirmDelete.message"),
        action: t("settings.projects.actions.menu.delete"),
        destructive: true,
      });
      if (!confirmed) return false;
    }
    return settle(await deleteProjectAction(setup, write, entry));
  };

  const menuFor = (entry: ProjectActionEntry): MenuItem[] => {
    if (entry.source === "personal") {
      return [{ label: t("settings.projects.actions.menu.delete"), icon: "delete-bin", destructive: true, onSelect: () => void remove(entry) }];
    }
    const items: MenuItem[] = [{
      label: entry.hidden ? t("settings.projects.actions.menu.show") : t("settings.projects.shared.actions.hide"),
      icon: entry.hidden ? "eye" : "eye-off",
      onSelect: () => void setSharedActionHidden(props.setup, props.setupState.write, entry.action.id, !entry.hidden).then(settle),
    }];
    if (shareable()) {
      items.push({ label: t("settings.projects.actions.menu.deleteForEveryone"), icon: "delete-bin", destructive: true, onSelect: () => void remove(entry) });
    }
    return items;
  };

  return (
    <>
      <If when={props.setup.shared.status === "invalid"}>
        <Text testID={id("invalid")} class="mb-3 text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-warning">
          {t("settings.projects.shared.invalid", { path: props.setup.shared.path, reason: props.setup.shared.reason ?? "" })}
        </Text>
      </If>
      <View testID={id("list")} class="max-w-[704px] overflow-hidden rounded-xl border border-interactive-border">
        <Each of={entries()} key={(entry) => `${entry.source}:${entry.action.id}`}>
          {(entry, index) => {
            const rowID = (part?: string) => id(part ? `action-${entry().action.id}-${part}` : `action-${entry().action.id}`);
            const menu = () => menuFor(entry());
            return (
              <ContextMenu
                popupClass="w-fit min-w-40"
                trigger={
                  <View
                    testID={rowID()}
                    class={cx("flex flex-row items-center gap-2 pe-2 transition-colors hover:bg-interactive-hover", index() > 0 && "border-t border-interactive-border")}
                  >
                    <View
                      testID={rowID("edit")}
                      role="button"
                      accessibilityLabel={entry().action.name}
                      onPress={() => editing.set({ target: { action: entry().action, source: entry().source }, entry: entry() })}
                      class="flex min-w-0 flex-1 flex-row items-center gap-3 py-2 ps-3 text-start"
                    >
                      <Image
                        src={ACTION_ICONS.get(projectActionIconName(entry().action.icon)) ?? icons.play}
                        accessibilityElementsHidden
                        class={cx("shrink-0 size-4 tint-current text-muted-foreground", entry().hidden && "opacity-60")}
                      />
                      <View class={cx("min-w-0 flex-1", entry().hidden && "opacity-60")}>
                        <Text testID={rowID("name")} class={`block truncate ${LABEL} text-foreground`}>{entry().action.name}</Text>
                        <Text testID={rowID("command")} class={`block truncate font-mono ${MICRO} text-muted-foreground`} style={{ direction: "ltr" }}>
                          {entry().action.command}
                        </Text>
                      </View>
                      <If when={entry().action.platforms?.length}>
                        <Text testID={rowID("platforms")} class={`hidden shrink-0 ${MICRO} text-muted-foreground @xl:flex`}>{platformLabels(entry())}</Text>
                      </If>
                      <If when={entry().hidden}>
                        <SettingsCardPill tone="neutral">{t("settings.projects.actions.hiddenBadge")}</SettingsCardPill>
                      </If>
                      <ProjectScopeChip source={entry().source} />
                    </View>
                    <DropdownMenu
                      testID={rowID("menu")}
                      align="end"
                      contentClass="w-fit min-w-40"
                      trigger={
                        <Button
                          testID={rowID("menu-trigger")}
                          variant="ghost"
                          size="icon"
                          class="h-7 w-7 shrink-0 text-muted-foreground"
                          accessibilityLabel={t("settings.projects.actions.menuAria")}
                        >
                          <Icon name="more" class="size-4" />
                        </Button>
                      }
                    >
                      <Each of={menu()} key={(item) => item.label}>
                        {(item, itemIndex) => (
                          <DropdownMenuItem
                            testID={rowID(`menu-${itemIndex()}`)}
                            variant={item().destructive ? "destructive" : "default"}
                            icon={item().icon}
                            label={item().label}
                            onSelect={item().onSelect}
                          />
                        )}
                      </Each>
                    </DropdownMenu>
                  </View>
                }
              >
                <Each of={menu()} key={(item) => item.label}>
                  {(item) => (
                    <ContextMenuItem
                      variant={item().destructive ? "destructive" : "default"}
                      icon={item().icon}
                      label={item().label}
                      onSelect={item().onSelect}
                    />
                  )}
                </Each>
              </ContextMenu>
            );
          }}
        </Each>
        <View
          testID={id("new")}
          role="button"
          onPress={() => editing.set({ target: { action: null, source: "personal" }, entry: null })}
          class={cx(
            "flex w-full flex-row items-center gap-3 py-2.5 ps-3 text-start text-muted-foreground transition-colors hover:bg-interactive-hover hover:text-foreground",
            entries().length > 0 && "border-t border-interactive-border",
          )}
        >
          <Icon name="add" class="size-4 shrink-0" />
          <Text class={LABEL}>{t("settings.projects.actions.new")}</Text>
        </View>
      </View>
      <ProjectActionEditorDialog
        target={editing()?.target ?? null}
        canShare={shareable()}
        isMobile={isMobile()}
        isDesktopShellApp={isDesktopShell()}
        desktopSshInstances={desktopSshInstances()}
        onLoadDesktopSsh={useDesktopSshStore.getState().load}
        onOpenChange={(open: boolean) => {
          if (!open) editing.set(null);
        }}
        onSave={async (action: Parameters<typeof saveProjectAction>[2], to: Parameters<typeof saveProjectAction>[4]) =>
          settle(await saveProjectAction(props.setup, props.setupState.write, action, editing()?.entry?.source ?? null, to))}
        onDelete={async () => {
          const current = editing()?.entry;
          return current ? remove(current) : false;
        }}
      />
      {confirmDialog}
    </>
  );
}

export type ProjectActionsTabProps = {
  setupState: ProjectSetupState;
  testID?: string;
};

export function ProjectActionsTab(props: ProjectActionsTabProps) {
  const ready = () => (props.setupState.load.state === "ready" ? props.setupState.load.setup : null);
  return (
    <SettingsSection
      testID={props.testID}
      title={t("settings.projects.actions.title")}
      info={t("settings.projects.actions.info")}
      settingsItem="projects.actions"
    >
      <If when={ready()} else={<ProjectSetupUnavailable setupState={props.setupState} />}>
        {(setup) => <ActionsGrid testID={props.testID} setup={setup()} setupState={props.setupState} />}
      </If>
    </SettingsSection>
  );
}
