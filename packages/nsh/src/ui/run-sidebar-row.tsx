import { computed, signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import type { ProjectEntry } from "@/lib/api/types";
import type { MultiRunSummary } from "@/lib/multirun/runs";
import type { SessionNode } from "@/components/session/sidebar/types";
import type { CollapsedActivityState } from "@/components/session/sidebar/sessions/collapsedActivityState";
import { sessionTreeRowPaddingLeft } from "@/components/session/sidebar/sessions/sessionTreeGeometry";
import { t } from "../lib/i18n";
import { ArrowsMerge } from "./arrows-merge";
import { cx } from "./class-names";
import { CollapsedActivityIndicator } from "./collapsed-activity-indicator";
import { ContextMenu, ContextMenuItem, ContextMenuSeparator } from "./context-menu";
import { DropdownMenu, DropdownMenuItem, DropdownMenuSeparator } from "./dropdown-menu/dropdown-menu";
import { FileTreeChevron } from "./file-tree-row-parts";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { ProviderLogo } from "./provider-logo";
import { SessionTimelineRowBody } from "./session-timeline-row-body";
import { TooltipContent, TooltipView } from "./tooltip";

const MAX_LOGOS = 4;

export type RunSidebarRowWork = {
  isActive: boolean;
  sessionWorkEnabled: boolean;
  inWork: boolean;
  busy: boolean;
  open: () => void;
  openOverview: () => void;
  toggleWork: () => Promise<void>;
  rename: (title: string) => Promise<void>;
  archive: () => Promise<void>;
};

export type RunSidebarRowProps = {
  run: MultiRunSummary;
  depth: number;
  laneNodes: readonly SessionNode[];
  blockingSessionIds: readonly string[];
  detailed: boolean;
  projectId: string | null;
  projectLabel: string | null;
  mixed: boolean;
  expansionKey: string;
  expanded: boolean;
  alwaysShowActions: boolean;
  toggleParent: (key: string) => void;
  work?: RunSidebarRowWork;
  project?: ProjectEntry | null;
  activityState?: CollapsedActivityState;
  testID?: string;
};

const IDLE_WORK: RunSidebarRowWork = {
  isActive: false,
  sessionWorkEnabled: false,
  inWork: false,
  busy: false,
  open: () => undefined,
  openOverview: () => undefined,
  toggleWork: () => Promise.resolve(),
  rename: () => Promise.resolve(),
  archive: () => Promise.resolve(),
};

function ProviderLogos(props: { providerIDs: readonly string[]; ringClass: string }) {
  return (
    <View class="flex shrink-0 flex-row items-center">
      <Each of={props.providerIDs.slice(0, MAX_LOGOS)}>
        {(providerID, index) => (
          <View class={cx("h-4 w-4 items-center justify-center rounded-full bg-oc-shell border", props.ringClass, index() > 0 && "-ms-1")}>
            <ProviderLogo providerId={providerID()} class="h-3 w-3" />
          </View>
        )}
      </Each>
    </View>
  );
}

export function RunSidebarRow(props: RunSidebarRowProps) {
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const work = () => props.work ?? IDLE_WORK;
  const project = () => (props.detailed && props.mixed && props.projectId ? props.project ?? null : null);
  const laneCountLabel = () => {
    const count = props.run.lanes.length;
    return count === 1 ? t("sessions.sidebar.run.laneCountSingle", { count }) : t("sessions.sidebar.run.laneCountPlural", { count });
  };
  const activity = () => (props.activityState ? <CollapsedActivityIndicator state={props.activityState} /> : null);
  const expandable = computed(() => props.laneNodes.length > 0);
  const detailed = computed(() => props.detailed);
  const renaming = signal(false);
  const renameDraft = signal("");

  const openOverview = () => {
    if (!renaming()) work().openOverview();
  };
  const openRun = () => {
    if (!renaming()) work().open();
  };
  const toggle = () => props.toggleParent(props.expansionKey);
  const startRename = () => {
    renameDraft.set(props.run.title);
    renaming.set(true);
  };
  const saveRename = async () => {
    renaming.set(false);
    await work().rename(renameDraft());
  };

  const showMenuButton = () => props.alwaysShowActions;
  const hoverButtons = () => (work().sessionWorkEnabled ? 1 : 0) + (showMenuButton() ? 1 : 0);
  const hoverOut = () => (props.alwaysShowActions || hoverButtons() === 0 ? undefined : "group-hover:opacity-0 group-has-focus-visible:opacity-0");
  const hoverIn = () => (props.alwaysShowActions ? undefined : "opacity-0 group-hover:opacity-100 group-has-focus-visible:opacity-100");

  const chevron = () => (expandable() ? (
    <View
      testID={id("toggle")}
      role="button"
      class={cx("absolute inset-0 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground focus-visible:bg-interactive-hover", hoverIn())}
      accessibilityLabel={props.expanded ? t("sessions.sidebar.run.collapse") : t("sessions.sidebar.run.expand")}
      accessibilityState={{ expanded: props.expanded }}
      onPress={toggle}
    >
      <FileTreeChevron expanded={props.expanded} />
    </View>
  ) : null);
  const runMark = () => <ArrowsMerge class={cx(props.detailed ? "h-3 w-3" : "h-3.5 w-3.5", "shrink-0 text-muted-foreground")} />;
  const slot = () => (
    <View class="relative size-3.5 shrink-0 items-center justify-center">
      <View class={cx("items-center justify-center", expandable() && hoverOut())}>{runMark()}</View>
      {chevron()}
    </View>
  );

  const renameForm = () => (
    <View testID={id("rename")} class="flex h-[1.25rem] w-full min-w-0 flex-row items-center gap-1">
      <Input
        testID={id("rename-input")}
        bare
        autoFocus
        selectOnOpen
        value={renameDraft()}
        onChange={(value) => renameDraft.set(value)}
        onSubmit={() => void saveRename()}
        onEscape={() => renaming.set(false)}
        label={t("multirun.overview.rename.aria")}
        class="min-w-0 flex-1 h-[1.25rem] px-0"
        inputClass="text-[13.5px] text-foreground"
      />
      <View
        testID={id("rename-save")}
        role="button"
        accessibilityLabel={t("sessions.sidebar.session.rename.save")}
        onPress={() => void saveRename()}
        class="shrink-0 text-muted-foreground hover:text-foreground focus-visible:bg-interactive-hover"
      >
        <Icon name="check" class="size-3.5" />
      </View>
      <View
        testID={id("rename-cancel")}
        role="button"
        accessibilityLabel={t("sessions.sidebar.session.rename.cancel")}
        onPress={() => renaming.set(false)}
        class="shrink-0 text-muted-foreground hover:text-foreground focus-visible:bg-interactive-hover"
      >
        <Icon name="close" class="size-3.5" />
      </View>
    </View>
  );

  const titleNode = (): JSX.Element => (renaming() ? renameForm() : props.run.title);
  const titleTone = () => (renaming() ? "text-foreground" : work().isActive ? "text-interactive-selection-foreground" : "text-oc-title-rest");

  const body = () => (detailed() ? (
    <SessionTimelineRowBody
      project={project()}
      projectLabel={props.projectLabel}
      title={titleNode()}
      titleClassName={titleTone()}
      branchLabel={null}
      leadIcon={runMark()}
      metaLineLead={(
        <>
          {project() ? runMark() : null}
          <Text class="min-w-0 truncate text-[12px] leading-[17px] text-muted-foreground">{laneCountLabel()}</Text>
        </>
      )}
      leadToggle={chevron()}
      leadIconClassName={chevron() ? (props.alwaysShowActions ? "opacity-0" : "group-hover:opacity-0 group-has-focus-visible:opacity-0") : undefined}
      statusDot={activity()}
      pinnedMarker={null}
      timeSlot={null}
      directoryIndicator={null}
      prBadge={null}
      zombieIndicator={null}
      badges={<ProviderLogos providerIDs={props.run.providerIDs} ringClass="border-oc-shell opacity-60" />}
      hideMetaOnHoverClass={hoverOut() ?? ""}
    />
  ) : (
    <View class="relative flex min-w-0 flex-1 flex-row items-center gap-1">
      <If when={renaming()} else={(
        <Text testID={id("title")} class={cx("block min-w-0 flex-1 truncate text-[13.5px] leading-[20px] font-normal", titleTone())}>{props.run.title}</Text>
      )}>
        {renameForm()}
      </If>
      <View
        class={cx(
          "ms-auto flex shrink-0 flex-row items-center gap-1",
          renaming() && "hidden",
          props.alwaysShowActions ? (work().sessionWorkEnabled ? "pe-14" : "pe-7") : hoverOut(),
        )}
      >
        <ProviderLogos providerIDs={props.run.providerIDs} ringClass="border-oc-shell" />
        {activity()}
      </View>
    </View>
  ));

  const actionButtonClass = () => cx("items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:bg-interactive-hover", props.alwaysShowActions ? "h-6 w-6" : "h-4 w-4");
  const workLabel = () => (work().inWork ? t("sessions.sidebar.session.work.markDone") : t("sessions.sidebar.session.work.track"));

  const menuItems = (kind: "dropdown" | "context") => {
    const Item = kind === "dropdown" ? DropdownMenuItem : ContextMenuItem;
    const Separator = kind === "dropdown" ? DropdownMenuSeparator : ContextMenuSeparator;
    return (
      <>
        <Item testID={id(`${kind}-overview`)} onSelect={openOverview}>
          <ArrowsMerge class="h-4 w-4" />
          <Text>{t("sessions.sidebar.run.menu.openOverview")}</Text>
        </Item>
        <Item testID={id(`${kind}-rename`)} icon="edit" label={t("multirun.overview.rename.aria")} onSelect={startRename} />
        <Separator />
        <Item testID={id(`${kind}-archive`)} icon="archive" label={t("multirun.overview.archive.action")} onSelect={() => void work().archive()} />
      </>
    );
  };

  const paddingStart = () => parseFloat(sessionTreeRowPaddingLeft(props.depth)) + (props.detailed ? 4 : 0);

  return (
    <ContextMenu
      triggerFocusable={false}
      disabled={renaming()}
      testID={id("context-menu")}
      trigger={
        <View
          testID={props.testID}
          accessibilityState={{ selected: work().isActive }}
          style={{ paddingStart: paddingStart() }}
          focusable={false}
          onPress={openRun}
          class={cx(
            "group relative my-0.5 flex cursor-pointer select-none flex-row items-center rounded-md pe-2.5",
            props.detailed ? "py-1.5" : "py-[5px]",
            !props.detailed && "gap-1.5",
            work().isActive ? "bg-oc-selected text-interactive-selection-foreground" : "hover:bg-interactive-hover/60",
          )}
        >
          <If when={!props.detailed}>{slot()}</If>
          <View
            testID={id("open")}
            role="button"
            class="flex min-w-0 flex-1 flex-row items-center focus-visible:bg-interactive-hover"
            accessibilityLabel={t("sessions.sidebar.run.openOverviewAria", { title: props.run.title })}
            onPress={(event) => {
              if (event.clickCount === 2) startRename();
              else openRun();
            }}
          >
            {body()}
          </View>
          <View
            testID={id("actions")}
            class={cx(
              "absolute end-1 z-10 flex flex-row items-center gap-0.5",
              props.detailed ? "top-1.5 h-5" : "top-0 bottom-0",
              renaming() && "hidden",
              props.alwaysShowActions ? "opacity-100" : "opacity-0 group-hover:opacity-100 group-has-focus-visible:opacity-100",
            )}
          >
            <If when={work().sessionWorkEnabled}>
              <TooltipView
                testID={id("work")}
                role="button"
                class={cx(actionButtonClass(), work().inWork && "text-status-success hover:text-status-success")}
                accessibilityLabel={workLabel()}
                disabled={work().busy}
                onPress={() => void work().toggleWork()}
                tooltip={<TooltipContent side="top" sideOffset={6} delay={400}><Text>{workLabel()}</Text></TooltipContent>}
              >
                <Icon name={work().inWork ? "check" : "eye"} class={props.alwaysShowActions ? "h-4 w-4" : work().inWork ? "h-3 w-3" : "h-2.5 w-2.5"} />
              </TooltipView>
            </If>
            <DropdownMenu
              testID={id("menu")}
              align="end"
              contentClass="min-w-[180px]"
              trigger={
                <View
                  testID={id("menu-trigger")}
                  role="button"
                  class={cx(actionButtonClass(), !showMenuButton() && "pointer-fine:hidden")}
                  accessibilityLabel={t("sessions.sidebar.work.menu.label", { label: props.run.title })}
                >
                  <Icon name="more-2" class={props.alwaysShowActions ? "h-3.5 w-3.5" : "h-2.5 w-2.5"} />
                </View>
              }
            >
              {menuItems("dropdown")}
            </DropdownMenu>
          </View>
        </View>
      }
    >
      {menuItems("context")}
    </ContextMenu>
  );
}
