import { computed, effect, signal, Text, untracked, View, windowSize } from "nsh";
import type { Bounds, InputRef, JSX, Point, ViewRef } from "nsh";

import type { ContentSearchStatus } from "@/hooks/useConversationSearch";
import { updateDesktopSettings } from "@/lib/persistence";
import type { SearchScope } from "@/lib/search/omniQuery";
import { createSidebarSectionFromTemplate, SIDEBAR_SECTION_NAME_MAX, SIDEBAR_SECTION_TEXT_MAX } from "@/lib/sidebarSections";
import type { CustomSidebarSection, SidebarSectionEntry } from "@/lib/sidebarSections";
import { useSessionMultiSelectStore } from "@/stores/useSessionMultiSelectStore";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { cx } from "./class-names";
import { DropdownMenu, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import type { IconName } from "./icons";
import { SearchInMenu } from "./search-in-menu";
import { SearchStatusMark } from "./search-status-mark";
import { SessionSearchInput } from "./session-search-input";
import { TooltipContent, TooltipView, useWebHeaderTooltip } from "./tooltip";

export type ProjectSortOrder = "manual" | "a-z" | "z-a" | "date-added" | "recent";
export type ListSessionGrouping = "project" | "time";
export type ProjectDisplayMode = "all" | "single";

type MenuKey =
  | "sessions.sidebar.header.listGrouping.label"
  | "sessions.sidebar.header.listGrouping.project"
  | "sessions.sidebar.header.listGrouping.time"
  | "sessions.sidebar.header.actions.sortProjects"
  | "sessions.sidebar.header.projectSort.manual"
  | "sessions.sidebar.header.projectSort.aToZ"
  | "sessions.sidebar.header.projectSort.zToA"
  | "sessions.sidebar.header.projectSort.dateAdded"
  | "sessions.sidebar.header.projectSort.recent"
  | "sessions.sidebar.header.projectDisplay.label"
  | "sessions.sidebar.header.projectDisplay.all"
  | "sessions.sidebar.header.projectDisplay.single"
  | "sessions.sidebar.header.displayMode.detailedZoneRows"
  | "sessions.sidebar.header.displayMode.showSubagents"
  | "sessions.sidebar.header.displayMode.showOtherMachines"
  | "sessions.sidebar.header.displayMode.splitByComputer"
  | "sessions.sidebar.header.displayMode.worktreeNameByBranch";

export type SidebarSearchInputRef = { current: InputRef | null };

export type SessionDisplay = {
  sections: readonly SidebarSectionEntry[];
  detailedZoneRows: boolean;
  showSubagentSessions: boolean;
  worktreeNameByBranch: boolean;
  projectSortOrder: ProjectSortOrder;
  sidebarGrouping: ListSessionGrouping;
  projectDisplayMode: ProjectDisplayMode;
  hasMachines?: boolean;
  splitByComputer?: boolean;
  showOtherMachines?: boolean;
  setDetailedZoneRows: (detailed: boolean) => void;
  setShowSubagentSessions: (show: boolean) => void;
  setWorktreeNameByBranch: (byBranch: boolean) => void;
  setProjectSortOrder: (order: ProjectSortOrder) => void;
  setSidebarGrouping: (grouping: ListSessionGrouping) => void;
  setProjectDisplayMode: (mode: ProjectDisplayMode) => void;
  setSplitByComputer?: (split: boolean) => void;
  toggleOtherMachines?: () => void;
};

export type SidebarListControlsSlot = {
  show: (controls: JSX.Element | null) => void;
};

export type SidebarHeaderProps = {
  hideDirectoryControls: boolean;
  showProjectDisplayControls: boolean;
  showSectionControls: boolean;
  showPagesSection: boolean;
  headerActionIconClass: string;
  headerActionButtonClass: string;
  listControlsSlot?: SidebarListControlsSlot | null;
  closeSessionSearch: () => void;
  sessionSearchInputRef: SidebarSearchInputRef;
  sessionSearchQuery: string;
  setSessionSearchQuery: (value: string) => void;
  searchScope: SearchScope;
  setSearchScope: (scope: SearchScope) => void;
  /** React's useSearchScopes: the scopes the search-in menu offers, none without message search. */
  searchScopes?: readonly SearchScope[];
  searchStatus: ContentSearchStatus;
  searchMatchCount: number | null;
  collapseAll: () => void;
  expandAll: () => void;
  sessionDisplay?: SessionDisplay;
  sectionsManagerOpen?: boolean;
  openSectionsManager?: () => void;
  closeSectionsManager?: () => void;
  sectionsManager?: (anchor: ViewRef, pressedTrigger: (point: Point) => boolean) => JSX.Element;
  canAddSidebarSection?: (sections: readonly SidebarSectionEntry[]) => boolean;
  editSection?: (section: CustomSidebarSection, isNew: boolean) => void;
  hasUnreadSession?: boolean;
  markAllSessionsViewed?: () => void;
  testID?: string;
};

const IDLE_BUTTON_CLASS = "text-muted-foreground hover:text-foreground hover:bg-transparent";

const DEFAULT_DISPLAY: SessionDisplay = {
  sections: [],
  detailedZoneRows: false,
  showSubagentSessions: true,
  worktreeNameByBranch: false,
  projectSortOrder: "manual",
  sidebarGrouping: "project",
  projectDisplayMode: "all",
  setDetailedZoneRows: () => undefined,
  setShowSubagentSessions: () => undefined,
  setWorktreeNameByBranch: () => undefined,
  setProjectSortOrder: () => undefined,
  setSidebarGrouping: () => undefined,
  setProjectDisplayMode: () => undefined,
};

type ChoiceLabel = { labelKey: MenuKey; icon: IconName };

function CheckMark() {
  return <Icon name="check" class="size-3.5 text-primary" />;
}

function ChoiceSubmenu<T extends string>(props: {
  choice: ChoiceLabel;
  options: readonly (readonly [T, MenuKey])[];
  current: T;
  onSelect: (value: T) => void;
  testID?: string;
}) {
  const currentLabel = () => {
    const key = props.options.find(([value]) => value === props.current)?.[1];
    return key ? t(key) : undefined;
  };
  return (
    <DropdownMenuSub
      testID={props.testID}
      label={t(props.choice.labelKey)}
      icon={props.choice.icon}
      detail={currentLabel()}
      contentClass="min-w-[160px]"
    >
      {props.options.map(([value, optionLabelKey]) => (
        <DropdownMenuItem
          testID={props.testID ? `${props.testID}-${value}` : undefined}
          closeOnSelect={false}
          class="justify-between"
          accessibilityLabel={t(optionLabelKey)}
          onSelect={() => props.onSelect(value)}
        >
          <Text>{t(optionLabelKey)}</Text>
          {props.current === value ? <CheckMark /> : null}
        </DropdownMenuItem>
      ))}
    </DropdownMenuSub>
  );
}

function ToggleItem(props: { choice: ChoiceLabel; checked: boolean; onToggle: () => void; testID?: string }) {
  return (
    <DropdownMenuItem
      testID={props.testID}
      closeOnSelect={false}
      class="gap-2"
      accessibilityLabel={t(props.choice.labelKey)}
      onSelect={props.onToggle}
    >
      <Icon name={props.choice.icon} class="size-3.5 text-muted-foreground" />
      <Text class="flex-1">{t(props.choice.labelKey)}</Text>
      {props.checked ? <CheckMark /> : null}
    </DropdownMenuItem>
  );
}

function DisplayModeMenu(props: { buttonClass: string; iconClass: string; testID?: string; children: JSX.Element }) {
  const hint = useWebHeaderTooltip();
  const label = () => t("sessions.sidebar.header.displayMode.label");
  return (
    <DropdownMenu
      align="start"
      contentClass="min-w-[200px]"
      onOpenChange={(open) => {
        if (open) hint.close();
      }}
      trigger={(
        <TooltipView
          testID={props.testID}
          role="button"
          accessibilityLabel={label()}
          class={cx(props.buttonClass, IDLE_BUTTON_CLASS)}
          {...hint.events}
          tooltip={(
            <TooltipContent side="bottom" sideOffset={4} testID={props.testID ? `${props.testID}-tooltip` : undefined} readOpen={hint.open}>
              <Text>{label()}</Text>
            </TooltipContent>
          )}
        >
          <Icon name="more" class={props.iconClass} />
        </TooltipView>
      )}
    >
      {props.children}
    </DropdownMenu>
  );
}

function CustomizeSectionsButton(props: {
  buttonClass: string;
  iconClass: string;
  expanded: boolean;
  buttonRef: (node: ViewRef | null) => void;
  onPress: () => void;
  testID?: string;
}) {
  const hint = useWebHeaderTooltip();
  const label = () => t("sessions.sidebar.sections.customize");
  return (
    <TooltipView
      ref={props.buttonRef}
      testID={props.testID}
      role="button"
      accessibilityLabel={label()}
      accessibilityState={{ expanded: props.expanded }}
      class={cx(props.buttonClass, IDLE_BUTTON_CLASS, props.expanded && "text-foreground")}
      onMouseEnter={hint.events.onMouseEnter}
      onMouseLeave={hint.events.onMouseLeave}
      onTouchStart={hint.events.onTouchStart}
      onFocus={hint.events.onFocus}
      onBlur={hint.events.onBlur}
      tooltip={<TooltipContent side="bottom" sideOffset={4} open={hint.open()}><Text>{label()}</Text></TooltipContent>}
      onPress={() => {
        hint.close();
        props.onPress();
      }}
    >
      <Icon name="list-settings" class={props.iconClass} />
    </TooltipView>
  );
}

function MarkAllReadItem(props: { hasUnread: boolean; onSelect?: () => void; testID?: string }) {
  return (
    <DropdownMenuItem
      testID={props.testID}
      disabled={!props.hasUnread}
      class="gap-2"
      icon="check-double"
      label={t("sessions.sidebar.header.actions.markAllRead")}
      onSelect={() => props.onSelect?.()}
    />
  );
}

export function SidebarHeader(props: SidebarHeaderProps) {
  const selectionModeEnabled = select(useSessionMultiSelectStore, (state) => state.enabled);
  const headerRef = signal<ViewRef | null>(null);
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const display = () => props.sessionDisplay ?? DEFAULT_DISPLAY;
  const showsSectionControls = computed(() => props.showSectionControls === true);
  const showsProjectControls = computed(() => props.showProjectDisplayControls === true);
  const managerOpen = computed(() => showsSectionControls() && props.sectionsManagerOpen === true);
  const sectionsTrigger = signal<ViewRef | null>(null);
  let triggerBox: Bounds | null = null;
  effect(() => {
    windowSize();
    const trigger = managerOpen() ? sectionsTrigger() : null;
    if (!trigger) return;
    let active = true;
    void trigger.measure().then((measured) => {
      if (active && measured) triggerBox = { origin: measured.pagePosition, size: measured.bounds.size };
    });
    return () => {
      active = false;
    };
  });
  const pressedTrigger = ({ x, y }: Point) => triggerBox !== null
    && x >= triggerBox.origin.x && x <= triggerBox.origin.x + triggerBox.size.width
    && y >= triggerBox.origin.y && y <= triggerBox.origin.y + triggerBox.size.height;
  const sectionsManager = () => {
    const anchor = headerRef();
    return anchor && managerOpen() ? untracked(() => props.sectionsManager?.(anchor, pressedTrigger)) ?? null : null;
  };

  const timeGrouping = computed(() => showsProjectControls() && display().sidebarGrouping === "time");
  const singleProjectMode = computed(() => showsProjectControls() && display().projectDisplayMode === "single" && !timeGrouping());
  const menuSection = (visible: () => boolean, items: () => JSX.Element) => () => (visible() ? [<DropdownMenuSeparator />, items()] : null);
  const displayMenuSections = (): JSX.Element[] => {
    const sections: JSX.Element[] = [
      <DropdownMenuItem
        testID={id("select-sessions")}
        class="gap-2"
        icon="checkbox-multiple"
        label={selectionModeEnabled()
          ? t("sessions.sidebar.header.actions.exitSelection")
          : t("sessions.sidebar.header.actions.selectSessions")}
        onSelect={() => useSessionMultiSelectStore.getState().toggleMode()}
      />,
    ];
    sections.push(menuSection(showsProjectControls, () => (
        <ChoiceSubmenu
          testID={id("grouping")}
          choice={{ labelKey: "sessions.sidebar.header.listGrouping.label", icon: display().sidebarGrouping === "time" ? "time" : "folders" }}
          options={[
            ["project", "sessions.sidebar.header.listGrouping.project"],
            ["time", "sessions.sidebar.header.listGrouping.time"],
          ] as const}
          current={display().sidebarGrouping}
          onSelect={(grouping) => {
            display().setSidebarGrouping(grouping);
            void updateDesktopSettings({ sidebarGrouping: grouping });
          }}
        />
    )));
    sections.push(menuSection(() => !timeGrouping(), () => [
        <ChoiceSubmenu
          testID={id("sort")}
          choice={{ labelKey: "sessions.sidebar.header.actions.sortProjects", icon: "arrow-up-down" }}
          options={[
            ["manual", "sessions.sidebar.header.projectSort.manual"],
            ["a-z", "sessions.sidebar.header.projectSort.aToZ"],
            ["z-a", "sessions.sidebar.header.projectSort.zToA"],
            ["date-added", "sessions.sidebar.header.projectSort.dateAdded"],
            ["recent", "sessions.sidebar.header.projectSort.recent"],
          ] as const}
          current={display().projectSortOrder}
          onSelect={(order) => {
            display().setProjectSortOrder(order);
            void updateDesktopSettings({ sidebarProjectSortOrder: order });
          }}
        />,
        showsProjectControls() ? (
          <ChoiceSubmenu
            testID={id("project-display")}
              choice={{ labelKey: "sessions.sidebar.header.projectDisplay.label", icon: "folder-open" }}
            options={[
              ["all", "sessions.sidebar.header.projectDisplay.all"],
              ["single", "sessions.sidebar.header.projectDisplay.single"],
            ] as const}
            current={display().projectDisplayMode}
            onSelect={(mode) => {
              display().setProjectDisplayMode(mode);
              void updateDesktopSettings({ sidebarProjectDisplayMode: mode });
            }}
          />
        ) : null,
        props.showProjectDisplayControls && display().hasMachines && !singleProjectMode() ? (
          <ToggleItem
            testID={id("split-by-computer")}
            choice={{ labelKey: "sessions.sidebar.header.displayMode.splitByComputer", icon: "computer" }}
            checked={display().splitByComputer === true}
            onToggle={() => {
              const next = display().splitByComputer !== true;
              display().setSplitByComputer?.(next);
              void updateDesktopSettings({ sidebarSplitByComputer: next });
            }}
          />
        ) : null,
      ]));
    sections.push(menuSection(showsSectionControls, () => [
        <ToggleItem
          testID={id("detailed-rows")}
          choice={{ labelKey: "sessions.sidebar.header.displayMode.detailedZoneRows", icon: "list-check-2" }}
          checked={display().detailedZoneRows}
          onToggle={() => {
            const next = !display().detailedZoneRows;
            display().setDetailedZoneRows(next);
            void updateDesktopSettings({ sidebarDetailedZoneRows: next });
          }}
        />,
        <ToggleItem
          testID={id("show-subagents")}
          choice={{ labelKey: "sessions.sidebar.header.displayMode.showSubagents", icon: "robot-2" }}
          checked={display().showSubagentSessions}
          onToggle={() => {
            const next = !display().showSubagentSessions;
            display().setShowSubagentSessions(next);
            void updateDesktopSettings({ sidebarShowSubagentSessions: next });
          }}
        />,
        display().hasMachines ? (
          <ToggleItem
            testID={id("show-other-machines")}
            choice={{ labelKey: "sessions.sidebar.header.displayMode.showOtherMachines", icon: "server" }}
            checked={display().showOtherMachines !== false}
            onToggle={() => display().toggleOtherMachines?.()}
          />
        ) : null,
        <ToggleItem
          testID={id("worktree-by-branch")}
          choice={{ labelKey: "sessions.sidebar.header.displayMode.worktreeNameByBranch", icon: "git-branch" }}
          checked={display().worktreeNameByBranch}
          onToggle={() => {
            const next = !display().worktreeNameByBranch;
            display().setWorktreeNameByBranch(next);
            void updateDesktopSettings({ sidebarWorktreeNameByBranch: next });
          }}
        />,
      ]));
    sections.push(menuSection(() => !singleProjectMode(), () => [
        <DropdownMenuItem
          testID={id("collapse-all")}
          class="gap-2"
          icon="contract-up-down"
          label={t("sessions.sidebar.header.displayMode.collapseAll")}
          onSelect={props.collapseAll}
        />,
        <DropdownMenuItem
          testID={id("expand-all")}
          class="gap-2"
          icon="expand-up-down"
          label={t("sessions.sidebar.header.displayMode.expandAll")}
          onSelect={props.expandAll}
        />,
      ]));
    sections.push(<DropdownMenuSeparator />, <MarkAllReadItem testID={id("mark-all-read")} hasUnread={props.hasUnreadSession === true} onSelect={props.markAllSessionsViewed} />);
    return sections;
  };

  const searchText = () => props.sessionSearchQuery.trim();
  const canSaveSearch = computed(() => {
    const text = searchText();
    return props.showSectionControls && text !== "" && !text.toLowerCase().startsWith("ses_")
      && (props.canAddSidebarSection?.(display().sections) ?? true);
  });
  const saveSearchAsSection = () => {
    const text = searchText();
    const section = createSidebarSectionFromTemplate("blank", text.slice(0, SIDEBAR_SECTION_NAME_MAX));
    props.editSection?.({ ...section, filter: { ...section.filter, text: [text.slice(0, SIDEBAR_SECTION_TEXT_MAX)] } }, true);
    props.closeSessionSearch();
  };

  const showsSearchTrailing = computed(() => props.sessionSearchQuery.trim() !== "" || props.searchScope !== "everything");
  const searchTrailing = () => (showsSearchTrailing() ? untracked(() => [
    <SearchStatusMark status={props.searchStatus} scope={props.searchScope} />,
    <SearchInMenu
      scope={props.searchScope}
      scopes={props.searchScopes}
      onChange={props.setSearchScope}
      actions={canSaveSearch() ? (
        <DropdownMenuItem
          testID={id("save-search")}
          class="gap-2"
          icon="stack"
          label={t("sessions.sidebar.sections.saveSearch")}
          onSelect={saveSearchAsSection}
        />
      ) : undefined}
    />,
  ]) : null);

  const listControls = () => untracked(() => [
    () => showsSectionControls() ? (
      <CustomizeSectionsButton
        testID={id("customize")}
        buttonClass={props.headerActionButtonClass}
        iconClass={props.headerActionIconClass}
        expanded={props.sectionsManagerOpen === true}
        buttonRef={sectionsTrigger.set}
        onPress={() => (props.sectionsManagerOpen ? props.closeSectionsManager : props.openSectionsManager)?.()}
      />
    ) : null,
    <DisplayModeMenu testID={id("display")} buttonClass={props.headerActionButtonClass} iconClass={props.headerActionIconClass}>
      {() => displayMenuSections()}
    </DisplayModeMenu>,
  ]);

  const searchOnly = computed(() => props.hideDirectoryControls);
  const topBarSlot = computed(() => (searchOnly() ? null : props.listControlsSlot ?? null));
  effect(() => {
    const slot = topBarSlot();
    if (!slot) return;
    slot.show(<View class="flex-row items-center gap-1.5 pe-2.5">{listControls()}</View>);
    return () => slot.show(null);
  });

  return () => {
    if (searchOnly()) {
      return (
        <View testID={props.testID} class="shrink-0 px-2 py-1">
          <SessionSearchInput
            inputRef={props.sessionSearchInputRef}
            value={props.sessionSearchQuery}
            onSearch={props.setSessionSearchQuery}
            onClose={props.closeSessionSearch}
            placeholder={t("sessions.sidebar.header.search.placeholder")}
            clearLabel={t("sessions.sidebar.header.search.clear")}
            trailing={[
              () => props.searchMatchCount !== null ? (
                <Text
                  testID={id("match-count")}
                  class="shrink-0 px-1 text-[12px] leading-[17px] tabular-nums text-muted-foreground"
                  accessibilityLabel={props.searchMatchCount === 1
                    ? t("sessions.sidebar.header.search.matchCountSingle", { count: 1 })
                    : t("sessions.sidebar.header.search.matchCountPlural", { count: props.searchMatchCount ?? 0 })}
                >
                  {String(props.searchMatchCount)}
                </Text>
              ) : null,
              searchTrailing,
            ]}
          />
        </View>
      );
    }
    return (
      <View ref={headerRef.set} testID={props.testID} class="shrink-0 px-2.5 py-1">
        <View class="min-h-8 gap-1">
          <View class="ms-[3px] min-h-8 flex-row items-center gap-1.5">
            <View class="min-w-0 flex-1">
              <SessionSearchInput
                inputRef={props.sessionSearchInputRef}
                value={props.sessionSearchQuery}
                onSearch={props.setSessionSearchQuery}
                onClose={props.closeSessionSearch}
                placeholder={t("settings.common.sidebar.searchPlaceholder")}
                label={t("sessions.sidebar.header.actions.searchSessions")}
                clearLabel={t("sessions.sidebar.header.search.clear")}
                quiet
                trailing={searchTrailing}
              />
            </View>
            {props.listControlsSlot ? null : listControls()}
          </View>
        </View>
        {sectionsManager()}
      </View>
    );
  };
}
