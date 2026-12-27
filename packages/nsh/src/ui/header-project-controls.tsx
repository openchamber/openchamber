import { computed, effect, inputModality, platform, signal, Text, View, windowSize } from "nsh";

import type { ProjectActionsRunner } from "@/components/layout/useProjectActionsRunner";
import type { ProjectActionsContext } from "@/hooks/useProjectActionsContext";
import { isDesktopLocalOriginActive, isDesktopShell, openDesktopPath, openDesktopProjectInApp } from "@/lib/desktop";
import { isDesktopSshRuntimeActive, openDesktopProjectInAppOverSsh } from "@/lib/desktopSsh";
import { traitsOf } from "@/lib/locations/traits";
import { AUTO_DISCOVER_ACTION_ID, resolveProjectActionIconName } from "@/lib/projectActions";
import { useOpenInAppsStore } from "@/stores/useOpenInAppsStore";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { select, snapshot } from "../state/bind";
import { TooltipLabelWithShortcut } from "./action-toolbar/action-toolbar";
import { cx } from "./class-names";
import { ContextMenu, ContextMenuItem, ContextMenuSeparator } from "./context-menu";
import { Icon } from "./icon";
import { icons } from "./icons";
import type { IconName } from "./icon";
import { OpenInAppButton } from "./open-in-app-button";
import { ProjectActionAgentBadge, ProjectActionRunIndicator } from "./project-action-run-indicator";
import { Tooltip } from "./tooltip";
import { TooltipPressable } from "./tooltip-hold";

const MICRO = "text-[12px] leading-[17px]";
const LABEL = "text-[13.5px] leading-[20px]";
const DEFAULT_SHORTCUT = platform.os === "macos" ? "⌘ + ⌥ + R" : "Ctrl + Alt + R";

const registeredIcon = (name: string): name is IconName => Object.hasOwn(icons, name);
const actionIcon = (action: { id: string; icon?: string | null }): IconName => {
  const name = resolveProjectActionIconName(action);
  return registeredIcon(name) ? name : "play";
};

export type HeaderProjectActionProps = {
  buttonClassName: string;
  runner?: ProjectActionsRunner | null;
  runStartedByAgentByActionId?: Readonly<Record<string, boolean>>;
  previewUrl?: string | null;
  allActionsShortcut?: string;
  testID?: string;
};

export function HeaderProjectAction(props: HeaderProjectActionProps) {
  const menuOpen = signal(false);
  const actionFocusVisible = signal(false);
  const previewFocusVisible = signal(false);
  const part = (suffix: string) => (props.testID ? `${props.testID}-${suffix}` : undefined);
  const clearActionFocus = () => actionFocusVisible.set(false);

  const observe = computed(() => props.runner?.observe);
  effect(() => observe()?.());

  const shown = computed(() => (props.runner?.available ? props.runner.shown : null));
  const visible = computed(() => shown() !== null);
  const shownRun = computed(() => {
    const action = shown();
    return action ? (props.runner?.runOf(action) ?? null) : null;
  });
  const startedByAgent = (id: string | undefined) => id !== undefined && props.runStartedByAgentByActionId?.[id] === true;
  const disabled = computed(() => props.runner?.isLoading === true || shownRun()?.status === "stopping");
  const label = () => {
    const action = shown();
    if (!action) return "";
    if (shownRun()) return t("projectActions.actions.stopNamedAria", { name: action.name });
    return action.id === AUTO_DISCOVER_ACTION_ID ? action.name : t("projectActions.actions.runNamedAria", { name: action.name });
  };
  const hasPreview = computed(() => shownRun() !== null && Boolean(props.previewUrl));

  const preview = () => hasPreview() ? (
    <Tooltip testID={part("preview-tooltip")} side="bottom" delay={0}
      open={previewFocusVisible() ? true : undefined}
      content={<Text>{t("projectActions.actions.openPreview")}</Text>}>
      <TooltipPressable
        testID={part("preview")}
        role="button"
        accessibilityLabel={t("projectActions.actions.openPreview")}
        class={cx("flex-row", props.buttonClassName)}
        onFocus={() => previewFocusVisible.set(inputModality() === "keyboard")}
        onBlur={() => previewFocusVisible.set(false)}
        onPress={() => {
          previewFocusVisible.set(false);
          const run = shownRun();
          if (run && props.previewUrl) snapshot(useUIStore).openContextPreview(run.directory, props.previewUrl);
        }}
      >
        <Icon name="global" class="size-4" />
      </TooltipPressable>
    </Tooltip>
  ) : null;

  const indicator = () => {
    const run = shownRun();
    if (run) return <ProjectActionRunIndicator run={run} large />;
    const action = shown();
    return action ? <Icon name={actionIcon(action)} class="size-4" /> : null;
  };

  const actionItems = () => (props.runner?.actions ?? []).map((entry) => {
    const run = props.runner?.runOf(entry) ?? null;
    const agent = run !== null && startedByAgent(entry.id);
    const sharedBadge = entry.source === "shared" ? t("projectActions.menu.sharedBadge") : null;
    const agentBadge = agent ? t("projectActions.menu.agentBadge") : null;
    const badgeProps = { run, startedByAgent: agent };
    return (
      <ContextMenuItem
        testID={part(`action-${entry.id}`)}
        class="gap-2"
        accessibilityLabel={[entry.name, sharedBadge, agentBadge].filter(Boolean).join(" ")}
        onSelect={() => {
          props.runner?.select(entry);
          props.runner?.toggle(entry);
        }}
      >
        <Icon name={actionIcon(entry)} class="size-3.5 text-muted-foreground" />
        <Text class={cx(LABEL, "min-w-0 shrink truncate whitespace-nowrap text-foreground")}>{entry.name}</Text>
        {sharedBadge ? (
          <Text class="shrink-0 rounded bg-surface-subtle px-1 pb-px text-[12px] leading-none text-muted-foreground">{sharedBadge}</Text>
        ) : null}
        <ProjectActionAgentBadge {...badgeProps} />
        <ProjectActionRunIndicator run={run} className="ms-auto" />
      </ContextMenuItem>
    );
  });

  return () => visible() ? (
    <>
      {preview}
      <ContextMenu
        testID={part("menu")}
        open={menuOpen()}
        onOpenChange={(open) => menuOpen.set(open)}
        popupClass={`w-60 max-h-[${windowSize().height * 0.7}px]`}
        alignOffset={-242}
        trigger={
          <Tooltip
            testID={part("tooltip")}
            side="bottom"
            delay={0}
            disabled={disabled()}
            open={menuOpen() ? false : actionFocusVisible() && !disabled() ? true : undefined}
            content={
              <View class="flex-col gap-0.5">
                <Text>{label()}</Text>
                {shownRun() && startedByAgent(shown()?.id) ? <Text class={cx(MICRO, "text-muted-foreground")}>{t("projectActions.run.startedByAgent")}</Text> : null}
                <View class={cx(MICRO, "text-muted-foreground")}>
                  <TooltipLabelWithShortcut label={t("projectActions.header.allActions")} shortcut={props.allActionsShortcut ?? DEFAULT_SHORTCUT} />
                </View>
              </View>
            }
          >
            <TooltipPressable
              testID={props.testID}
              role="button"
              accessibilityLabel={label()}
              disabled={disabled()}
              accessibilityState={{ disabled: disabled() }}
              class={cx("flex-row", props.buttonClassName, menuOpen() && "text-foreground")}
              onFocus={() => {
                clearActionFocus();
                if (disabled()) return;
                actionFocusVisible.set(inputModality() === "keyboard");
              }}
              onBlur={clearActionFocus}
              onPress={() => {
                const action = shown();
                if (disabled() || !action) return;
                actionFocusVisible.set(false);
                props.runner?.toggle(action);
              }}
            >
              {indicator}
            </TooltipPressable>
          </Tooltip>
        }
      >
        <ContextMenuItem testID={part("add")} class="gap-2"
          accessibilityLabel={t("projectActions.actions.addNewAction")} onSelect={() => props.runner?.openSettings()}>
          <Icon name="add" class="size-3.5 text-muted-foreground" />
          <Text class={cx(LABEL, "text-foreground")}>{t("projectActions.actions.addNewAction")}</Text>
        </ContextMenuItem>
        <ContextMenuSeparator />
        {actionItems}
      </ContextMenu>
    </>
  ) : null;
}

export type HeaderProjectControlsProps = HeaderProjectActionProps & {
  projectActionsContext?: ProjectActionsContext | null;
};

function HeaderOpenInApp(props: { directory: string; buttonClassName: string; testID?: string }) {
  const apps = select(useOpenInAppsStore, (state) => state);
  const local = () => isDesktopShell() && isDesktopLocalOriginActive() && !isDesktopSshRuntimeActive();
  return (
    <OpenInAppButton
      testID={props.testID}
      directory={props.directory}
      buttonClassName={props.buttonClassName}
      triggerClass="self-center"
      isDesktopLocal={local()}
      isDesktopSsh={isDesktopSshRuntimeActive()}
      foreignDisk={traitsOf(props.directory).foreignDisk}
      availableApps={apps().availableApps}
      selectedAppId={apps().selectedAppId}
      isCacheStale={apps().isCacheStale}
      isScanning={apps().isScanning}
      initialize={apps().initialize}
      loadInstalledApps={apps().loadInstalledApps}
      selectApp={apps().selectApp}
      openDesktopProjectInApp={openDesktopProjectInApp}
      openDesktopPath={openDesktopPath}
      openDesktopProjectInAppOverSsh={openDesktopProjectInAppOverSsh}
    />
  );
}

export function HeaderProjectControls(props: HeaderProjectControlsProps) {
  const directory = computed(() => props.projectActionsContext?.directory ?? null);
  return () => {
    const path = directory();
    if (path === null) return null;
    return (
      <>
        <HeaderOpenInApp testID={props.testID ? `${props.testID}-open-in` : undefined} directory={path} buttonClassName={props.buttonClassName} />
        <HeaderProjectAction
          testID={props.testID}
          buttonClassName={props.buttonClassName}
          runner={props.runner}
          runStartedByAgentByActionId={props.runStartedByAgentByActionId}
          previewUrl={props.previewUrl}
          allActionsShortcut={props.allActionsShortcut}
        />
      </>
    );
  };
}
