import { computed, signal, Text, View, windowSize } from "nsh";
import type { JSX, KeyEvent } from "nsh";

import { normalizePath } from "@/components/chat/composer/attachments/filePaths";
import type { DraftTargetProject } from "@/components/chat/composer/state/useDraftTarget";
import type { DraftMachineOption, MachineTargetOption, MachineWorktreeOption } from "@/components/chat/composer/state/machineTargetOptions";
import type { CreateMachineWorktree } from "@/components/chat/composer/ui/MachineTargetItems";
import { useKeybind } from "@/hooks/useKeybind";
import { spaceIdOfLocation } from "@/lib/locations/location";
import { matchesRankQuery, rankByQuery } from "@/lib/search/fuzzySearch";
import { setDraftLead } from "@/sync/session-lead";
import type { Theme } from "@/types/theme";

import { t } from "../lib/i18n";
import { useHook } from "../state/hooks/use-hook";
import { TooltipLabelWithShortcut } from "./action-toolbar/action-toolbar";
import { Button } from "./button";
import { ButtonIconSlotProvider } from "./button-icon-slot";
import { cx } from "./class-names";
import { Command } from "./command";
import type { CommandListItem } from "./command";
import { DraftBranchPicker } from "./draft-branch-picker";
import { DraftFolderTarget, useDraftFolderName } from "./draft-folder-target";
import { DraftKindToggle } from "./draft-kind-toggle";
import { DraftMachinePicker, MobileDraftMachineSheet, MobileDraftRemoteBranchSections } from "./draft-machine-picker";
import { ProjectLabel, projectRowText } from "./draft-project-label";
import { DraftsHerePicker } from "./drafts-here-picker";
import { DROPDOWN_MENU_POPUP_CLASS, DROPDOWN_MENU_POPUP_ENDING_CLASS, DROPDOWN_MENU_POPUP_STARTING_CLASS, MenuPopover } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { MobileOverlayPanel } from "./mobile-overlay-panel/mobile-overlay-panel";
import { MobileSheetRow, MobileSheetSearch, MobileSheetSection } from "./mobile-sheet-list/mobile-sheet-list";
import { rem } from "./root-size";
import { Tooltip } from "./tooltip";
import { takesTooltipPress } from "./tooltip-hold";
import { scaled, textLine } from "./root-size";

export { ProjectIcon, ProjectLabel } from "./draft-project-label";

const ADD_PROJECT_ITEM = "__add_project__";
const LOCAL_MACHINE = "local";
const PROJECT_SEARCH_HEIGHT = 32;
const projectRowHeight = () => scaled(12) + textLine(18);
const PROJECT_EMPTY_HEIGHT = 68;
const PROJECT_POPUP_MAX_HEIGHT = 600;

type BranchOption = {
  value: string;
  label: string;
  pending?: boolean;
  unavailable?: true;
  missing?: true;
};

export type DraftMachineState = {
  selectedMachineValue: string;
  selectedMachineOption: DraftMachineOption | null;
  selectedMachineLabel: string;
  selectedRemoteTarget: MachineTargetOption | null;
  selectedRemoteRoot: string | null;
  selectedRemoteWorktrees: readonly MachineWorktreeOption[];
};

export type DraftTargetShortcuts = { projectPicker?: string; worktreePicker?: string; addProject?: string; newLead?: string };

export type DraftTargetProps = {
  projects: readonly DraftTargetProject[];
  selectedMachineId?: string | null;
  machineOptions?: readonly DraftMachineOption[];
  onMachineChange?: (machineId: string) => void;
  selectedProject: DraftTargetProject;
  selectedDirectory: string | null;
  selectedBranchLabel: string | null;
  selectedBranchIsKnown: boolean;
  hasUncommittedChanges: boolean;
  projectRootBranchOption: BranchOption | null;
  worktreeBranchOptions: readonly BranchOption[];
  spaceBranchOptions: readonly BranchOption[];
  machineBranchOptions: readonly MachineTargetOption[];
  machineWorktreeOptions?: readonly MachineWorktreeOption[];
  onCreateMachineWorktree?: CreateMachineWorktree;
  branchItems: readonly BranchOption[];
  showBranchSelector: boolean;
  onProjectChange: (projectId: string) => void;
  onDirectoryChange: (directory: string) => void;
  onRefreshTarget?: () => void;
  onCreateSpace?: () => void;
  onCreateCustomWorktree?: () => void;
  theme: Theme;
  machineState?: DraftMachineState;
  projectDisplayLabel?: (project: { label?: string; path: string }) => string;
  orderProjects?: (projects: readonly DraftTargetProject[]) => readonly DraftTargetProject[];
  selectedIsSpace?: boolean;
  isIntegrateCheckout?: (directory: string) => boolean;
  onAddProject?: () => void;
  onCreateQuickWorktree?: () => void;
  onAutoMachine?: () => void;
  shortcuts?: DraftTargetShortcuts;
  getComposerInput?: () => { focus: () => void } | null | undefined;
  testID?: string;
};

const FIT_LABEL_CLASS = "max-w-[16rem] truncate";
const FOLDED_LABEL_CLASS = "sr-only max-w-[16rem]";
const LABEL_CAP = 16;
const FOLD_ORDER = ["machine", "branch", "project"] as const;
type FoldPart = typeof FOLD_ORDER[number];
const NONE: ReadonlySet<FoldPart> = new Set();
const GAP = 0.375;
const ROW_PADDING = 0.25;
const SMALL_GLYPH = 0.875;
const GLYPH = 1;
const DOT = 0.375;
const TRIGGER = 0.375 + GLYPH + 0.375;
const TOUCH_LABEL = "max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";

const defaultDisplayLabel = (project: { label?: string; path: string }) => project.label?.trim() || project.path;

const machineStateOf = (props: DraftTargetProps): DraftMachineState =>
  props.machineState ?? {
    selectedMachineValue: props.selectedMachineId ?? LOCAL_MACHINE,
    selectedMachineOption: null,
    selectedMachineLabel: t("chat.chatInput.machines.thisComputer"),
    selectedRemoteTarget: null,
    selectedRemoteRoot: null,
    selectedRemoteWorktrees: [],
  };

export function DraftTargetSelectors(props: DraftTargetProps) {
  const openPicker = signal<"machine" | "project" | "worktree" | null>(null);
  const projectQuery = signal("");
  const projectSearchAtBottom = signal(false);
  let keyboardClose = false;
  let projectFocusReturn = false;
  const finalFocus = () => keyboardClose ? props.getComposerInput?.() : true;
  const pickerKeyDown = (event: KeyEvent) => {
    if (openPicker() === null || event.key !== "Escape") return;
    keyboardClose = true;
    openPicker.set(null);
  };
  const part = (suffix: string) => (props.testID ? `${props.testID}-${suffix}` : undefined);
  const displayLabel = (project: { label?: string; path: string }) => (props.projectDisplayLabel ?? defaultDisplayLabel)(project);
  const machine = () => machineStateOf(props);
  const selectedIsSpace = () => props.selectedIsSpace ?? spaceIdOfLocation(props.selectedDirectory) !== null;
  const rowWidth = signal(0);
  const trailingWidth = signal(0);
  const labelWidths = { machine: signal(0), branch: signal(0), project: signal(0) };
  const folderName = useDraftFolderName(() => ({}));
  const labels = {
    machine: () => props.onMachineChange && (props.machineOptions?.length ?? 0) > 0 ? machine().selectedMachineLabel : null,
    branch: () => props.showBranchSelector ? props.selectedBranchLabel ?? t("chat.chatInput.branch") : null,
    project: () => props.selectedProject.kind === "chat" ? t("chat.chatInput.chooseProject") : projectRowText(props.selectedProject),
  };
  const chrome = {
    machine: () => TRIGGER + SMALL_GLYPH + GAP + (machine().selectedMachineOption?.unavailable ? SMALL_GLYPH + GAP : 0),
    branch: () => TRIGGER + (selectedIsSpace() ? SMALL_GLYPH + GAP : 0) + (props.hasUncommittedChanges ? DOT + GAP : 0),
    project: () => TRIGGER + (props.selectedProject.kind !== "chat" && props.selectedProject.iconImage ? SMALL_GLYPH : GLYPH) + GAP,
  };
  const folded = computed((): ReadonlySet<FoldPart> => {
    if (rowWidth() <= 0) return NONE;
    let free = rowWidth() - rem(ROW_PADDING) - trailingWidth() - (folderName() ? rem(GAP) : 0);
    const room = new Map<FoldPart, number>();
    for (const key of FOLD_ORDER) {
      if (labels[key]() === null) continue;
      const label = Math.min(labelWidths[key](), rem(LABEL_CAP)) + rem(GAP);
      room.set(key, label - (key === "branch" && !selectedIsSpace() ? rem(SMALL_GLYPH + GAP) : 0));
      free -= rem(chrome[key]() + GAP) + label;
    }
    const result = new Set<FoldPart>();
    for (const [key, freed] of room) {
      if (free >= -0.5) break;
      result.add(key);
      free += freed;
    }
    return result;
  });
  const isFolded = (key: FoldPart) => folded().has(key);
  const labelClass = (key: FoldPart) => isFolded(key) ? FOLDED_LABEL_CLASS : FIT_LABEL_CLASS;
  const probe = (key: FoldPart, style: string) => (
    <Text class={cx("shrink-0 whitespace-nowrap", style)} onTextLayout={({ lines }) => labelWidths[key].set(lines[0]?.bounds.size.width ?? 0)}>
      {labels[key]() ?? ""}
    </Text>
  );
  const openProjectPicker = () => {
    projectQuery.set("");
    openPicker.set("project");
  };
  useHook(() => {
    useKeybind("open_draft_project_picker", openProjectPicker);
    useKeybind("open_draft_worktree_picker", () => {
      if (!props.showBranchSelector) return false;
      props.onRefreshTarget?.();
      openPicker.set("worktree");
    });
  });
  const selectedIsWorktree = () => {
    const directory = props.selectedDirectory;
    return directory !== null && [...props.worktreeBranchOptions, ...machine().selectedRemoteWorktrees].some((option) => option.value === directory);
  };
  const ordered = () => (props.orderProjects ? props.orderProjects(props.projects) : props.projects);
  const filteredProjects = () =>
    openPicker() === "project" ? rankByQuery(ordered(), projectQuery(), (project) => [displayLabel(project), project.path]) : ordered();

  // The search row, then 30px rows with the list's 4px bottom padding; the empty state when nothing matches.
  const projectPopupHeight = () => {
    const rows = projectItems().length;
    // React's cap: min(600px, 100vh - 10rem).
    const cap = Math.max(scaled(PROJECT_SEARCH_HEIGHT) + projectRowHeight(), Math.min(PROJECT_POPUP_MAX_HEIGHT, windowSize().height - scaled(160)));
    return Math.min(scaled(PROJECT_SEARCH_HEIGHT) + (rows > 0 ? rows * projectRowHeight() + scaled(8) : scaled(PROJECT_EMPTY_HEIGHT)), cap);
  };
  const projectItems = (): CommandListItem[] => [
    ...filteredProjects().map((project) => ({ id: project.id, label: displayLabel(project), checked: project.id === props.selectedProject.id })),
    ...(props.selectedMachineId == null
      ? [{ id: ADD_PROJECT_ITEM, label: t("chat.chatInput.draftPicker.addProject"), shortcut: props.shortcuts?.addProject }]
      : []),
  ];

  const selectProject = (id: string) => {
    if (id === ADD_PROJECT_ITEM) {
      openPicker.set(null);
      props.onAddProject?.();
      return;
    }
    if (!filteredProjects().some((project) => project.id === id)) return;
    props.onProjectChange(id);
    projectFocusReturn = true;
    openPicker.set(null);
  };

  const projectTrigger = () => (
    <Tooltip
      side="top"
      sideOffset={8}
      content={
        <TooltipLabelWithShortcut
          label={props.selectedProject.kind === "chat" ? t("chat.chatInput.draftPicker.projectTitle") : displayLabel(props.selectedProject)}
          shortcut={props.shortcuts?.projectPicker}
        />
      }
    >
      <Button
        testID={part("project")}
        variant="ghost"
        size="sm"
        accessibilityLabel={props.selectedProject.kind === "chat" ? t("chat.chatInput.chooseProject") : displayLabel(props.selectedProject)}
        class="h-7 w-fit shrink-0 justify-start gap-1 overflow-hidden !px-1.5 hover:bg-transparent"
        onPress={() => {
          projectQuery.set("");
          openPicker.set(openPicker() === "project" ? null : "project");
        }}
      >
        <ButtonIconSlotProvider value={null}>
          <View class="min-w-0 flex-row items-center gap-1.5">
            {props.selectedProject.kind === "chat" ? (
              <View class="min-w-0 flex-row items-center gap-1.5">
                <Icon name="chat-4" class="size-4 shrink-0 text-muted-foreground" />
                {isFolded("project") ? null : (
                  <Text class={`${FIT_LABEL_CLASS} whitespace-nowrap text-[13.5px] leading-[20px]`}>{t("chat.chatInput.chooseProject")}</Text>
                )}
              </View>
            ) : (
              <ProjectLabel project={props.selectedProject} theme={props.theme} labelClassName={labelClass("project")} fitLabel="project" glyphClass="size-4 shrink-0" />
            )}
            <Icon name="arrow-down-s" class="size-4 shrink-0 opacity-50" />
          </View>
        </ButtonIconSlotProvider>
      </Button>
    </Tooltip>
  );

  return (
    <View
      testID={props.testID}
      class="relative mb-1.5 min-w-0 flex-row items-center gap-1.5 overflow-hidden px-0.5"
      onLayout={({ bounds }) => rowWidth.set(bounds.size.width)}
    >
      <View
        accessibilityElementsHidden
        class="invisible pointer-events-none absolute inset-0 flex-row items-start text-[13.5px] leading-[20px]"
      >
        {probe("machine", "")}
        {probe("branch", TOUCH_LABEL)}
        {probe("project", cx("font-medium", props.selectedProject.kind === "chat" ? "" : TOUCH_LABEL))}
      </View>
      {props.onMachineChange ? (
        <DraftMachinePicker
          testID={part("machine")}
          options={props.machineOptions ?? []}
          selectedValue={machine().selectedMachineValue}
          selectedLabel={machine().selectedMachineLabel}
          selectedUnavailable={machine().selectedMachineOption?.unavailable}
          labelClassName={labelClass("machine")}
          open={openPicker() === "machine"}
          onOpenChange={(open: boolean, isKeydown: boolean) => {
            keyboardClose = isKeydown;
            openPicker.set(open ? "machine" : null);
          }}
          onKeyDown={pickerKeyDown}
          finalFocus={finalFocus}
          onSelect={(machineId: string) => {
            props.onMachineChange?.(machineId);
            openPicker.set(null);
          }}
          onAuto={props.selectedProject.kind === "chat" ? undefined : props.onAutoMachine}
        />
      ) : null}
      <MenuPopover
        open={openPicker() === "project"}
        onOpenChange={({ open, reason }) => {
          if (open && takesTooltipPress()) return;
          if (open) projectFocusReturn = false;
          else if (reason === "cancel") projectFocusReturn = true;
          openPicker.set(open ? "project" : null);
        }}
        onClose={() => {
          if (!projectFocusReturn) return;
          projectFocusReturn = false;
          props.getComposerInput?.()?.focus();
        }}
        onPosition={({ placement }) => projectSearchAtBottom.set(placement === "top")}
        placement="bottom"
        align="start"
        offset={4}
        popupClass={`${DROPDOWN_MENU_POPUP_CLASS} w-72 flex-col p-0`}
        popupStartingClass={DROPDOWN_MENU_POPUP_STARTING_CLASS}
        popupEndingClass={DROPDOWN_MENU_POPUP_ENDING_CLASS}
        trigger={projectTrigger()}
      >
        {/* A definite height, as React's CommandList caps it at 600px: the command's list fills its
            parent, and a popup sized by its content gave it none, so the list drew at 0 height. */}
        <View testID={part("project-popup")} role="dialog" accessibilityLabel={t("chat.chatInput.draftPicker.projectTitle")} class="min-h-0 flex-col"
          style={{ height: projectPopupHeight() }}>
          <Command
            testID={part("project-command")}
            items={projectItems()}
            shouldFilter={false}
            query={projectQuery()}
            onQueryChange={(query) => projectQuery.set(query)}
            onSelect={selectProject}
            onCancel={() => {
              projectFocusReturn = true;
              openPicker.set(null);
            }}
            placeholder={t("chat.chatInput.draftPicker.searchProjects")}
            empty={t("chat.chatInput.draftPicker.noProjectsFound")}
            accessibilityLabel={t("chat.chatInput.draftPicker.searchProjects")}
            searchAtBottom={projectSearchAtBottom()}
            autoFocus
            ref={(command) => {
              const selected = props.selectedProject.id;
              if (filteredProjects().some((entry) => entry.id === selected)) queueMicrotask(() => command.highlight(selected));
            }}
            renderItem={(item) => {
              if (item.id === ADD_PROJECT_ITEM) {
                return (
                  <View class="min-w-0 flex-1 flex-row items-center gap-2">
                    <Icon name="folder-add" class="size-4 shrink-0 text-muted-foreground" />
                    <Text class="min-w-0 flex-1 truncate whitespace-nowrap">{item.label}</Text>
                    {item.shortcut ? <Text class="shrink-0 ps-3 text-[12.5px] leading-[18px] text-muted-foreground">{item.shortcut}</Text> : null}
                  </View>
                );
              }
              const project = filteredProjects().find((entry) => entry.id === item.id);
              return (
                <View class="min-w-0 flex-1 flex-row items-center gap-2">
                  <View class="min-h-[1.375rem] min-w-0 flex-1 justify-center">{project ? <ProjectLabel project={project} theme={props.theme} glyphClass="size-4 shrink-0" /> : null}</View>
                  {item.checked ? <Icon name="check" class="size-4 shrink-0 text-muted-foreground" /> : null}
                </View>
              );
            }}
          />
        </View>
      </MenuPopover>

      {props.showBranchSelector ? (
        <DraftBranchPicker
          testID={part("branch")}
          open={openPicker() === "worktree"}
          onOpenChange={(open: boolean) => openPicker.set(open ? "worktree" : null)}
          selectedValue={props.selectedDirectory ?? props.branchItems[0]?.value ?? normalizePath(props.selectedProject.path) ?? ""}
          selectedDirectory={props.selectedDirectory}
          selectedBranchLabel={props.selectedBranchLabel}
          selectedBranchIsKnown={props.selectedBranchIsKnown}
          selectedIsSpace={selectedIsSpace()}
          selectedIsWorktree={selectedIsWorktree()}
          hasUncommittedChanges={props.hasUncommittedChanges}
          labelFolded={isFolded("branch")}
          labelClass={labelClass("branch")}
          getComposerInput={props.getComposerInput}
          shortcut={props.shortcuts?.worktreePicker ?? ""}
          projectRootBranchOption={props.projectRootBranchOption}
          worktreeBranchOptions={props.worktreeBranchOptions}
          spaceBranchOptions={props.spaceBranchOptions}
          remote={props.selectedMachineId != null ? {
            root: machine().selectedRemoteRoot,
            target: machine().selectedRemoteTarget,
            machineLabel: machine().selectedMachineLabel,
            unavailable: machine().selectedMachineOption?.unavailable,
            worktrees: machine().selectedRemoteWorktrees,
            onCreateWorktree: props.onCreateMachineWorktree,
          } : null}
          onSelect={props.onDirectoryChange}
          onRefresh={props.onRefreshTarget}
          onCreateQuickWorktree={() => props.onCreateQuickWorktree?.()}
          onCreateCustomWorktree={props.onCreateCustomWorktree}
          onCreateSpace={props.onCreateSpace}
        />
      ) : null}
      <DraftFolderTarget inRow testID={part("folder")} />
      <View class="ms-auto shrink-0 flex-row items-center gap-2" onLayout={({ bounds }) => trailingWidth.set(bounds.size.width)}>
        <DraftsHerePicker />
        <DraftKindToggle testID={part("kind")} setDraftLead={setDraftLead} shortcut={props.shortcuts?.newLead} />
      </View>
    </View>
  );
}

export type ProjectPickerSheetProps = {
  open: boolean;
  onClose: () => void;
  projects: readonly DraftTargetProject[];
  selectedProjectId: string;
  onSelectProject: (projectId: string) => void;
  theme: Theme;
  title: string;
  searchPlaceholder: string;
  addProjectLabel?: string;
  projectDisplayLabel?: (project: { label?: string; path: string }) => string;
  onAddProject?: () => void;
  testID?: string;
};

export function ProjectPickerSheet(props: ProjectPickerSheetProps) {
  const query = signal("");
  const part = (suffix: string) => (props.testID ? `${props.testID}-${suffix}` : undefined);
  const displayLabel = (project: { label?: string; path: string }) => (props.projectDisplayLabel ?? defaultDisplayLabel)(project);
  return (
    <MobileOverlayPanel
      testID={props.testID}
      open={props.open}
      title={props.title}
      onClose={() => {
        query.set("");
        props.onClose();
      }}
      subheader={<MobileSheetSearch value={query()} onChange={(value) => query.set(value)} placeholder={props.searchPlaceholder} />}
    >
      {rankByQuery(props.projects, query(), (project) => [displayLabel(project), project.path]).map((project) => (
        <MobileSheetRow
          testID={part(`project-${project.id}`)}
          selected={project.id === props.selectedProjectId}
          accessibilityLabel={displayLabel(project)}
          content={<ProjectLabel project={project} theme={props.theme} />}
          onPress={() => {
            props.onSelectProject(project.id);
            props.onClose();
          }}
        />
      ))}
      {props.addProjectLabel ? (
        <MobileSheetRow
          testID={part("add-project")}
          icon="folder-add"
          label={props.addProjectLabel}
          onPress={() => {
            props.onClose();
            props.onAddProject?.();
          }}
        />
      ) : null}
    </MobileOverlayPanel>
  );
}

export type MobileDraftTargetSheetsProps = DraftTargetProps & {
  openPicker: "machine" | "project" | "branch" | null;
  onOpenPickerChange: (picker: "machine" | "project" | "branch" | null) => void;
};

export function MobileDraftTargetSheets(props: MobileDraftTargetSheetsProps) {
  const branchQuery = signal("");
  const part = (suffix: string) => (props.testID ? `${props.testID}-${suffix}` : undefined);
  const machine = () => machineStateOf(props);
  const ordered = () => (props.orderProjects ? props.orderProjects(props.projects) : props.projects);
  const close = () => {
    branchQuery.set("");
    props.onOpenPickerChange(null);
  };
  const matches = (label: string) => matchesRankQuery([label], branchQuery());
  const selectedValue = () => props.selectedDirectory ?? props.branchItems[0]?.value ?? normalizePath(props.selectedProject.path) ?? "";
  const renderRow = (value: string, label: JSX.Element, key?: string, icon?: IconName): JSX.Element => (
    <MobileSheetRow
      testID={part(`branch-${key ?? value}`)}
      icon={icon}
      selected={value === selectedValue()}
      label={label}
      onPress={() => {
        props.onDirectoryChange(value);
        close();
      }}
    />
  );

  const localSections = () => (
    <>
      {props.projectRootBranchOption && matches(props.projectRootBranchOption.label) ? (
        <MobileSheetSection title={t("chat.chatInput.projectRoot")}>
          {renderRow(props.projectRootBranchOption.value, props.projectRootBranchOption.label)}
        </MobileSheetSection>
      ) : null}
      <MobileSheetSection title={t("chat.chatInput.worktrees")}>
        <MobileSheetRow
          testID={part("worktree-quick")}
          icon="flashlight"
          label={t("chat.chatInput.worktreeQuick")}
          onPress={() => {
            close();
            props.onCreateQuickWorktree?.();
          }}
        />
        {props.onCreateCustomWorktree ? (
          <MobileSheetRow
            testID={part("worktree-custom")}
            icon="worktree"
            label={t("chat.chatInput.worktreeCustom")}
            onPress={() => {
              close();
              props.onCreateCustomWorktree?.();
            }}
          />
        ) : null}
        {rankByQuery(props.worktreeBranchOptions, branchQuery(), (option) => [option.label]).map((option) =>
          renderRow(option.value, `${option.pending ? "⏳ " : ""}${option.label}`),
        )}
        {props.selectedDirectory && !props.selectedBranchIsKnown && props.isIntegrateCheckout?.(props.selectedDirectory) !== true && matches(props.selectedBranchLabel ?? "")
          ? renderRow(props.selectedDirectory, props.selectedBranchLabel ?? "", "unknown-current")
          : null}
      </MobileSheetSection>
      {props.spaceBranchOptions.length > 0 || props.onCreateSpace ? (
        <MobileSheetSection title={t("spaces.picker.section")}>
          {rankByQuery(props.spaceBranchOptions, branchQuery(), (option) => [option.label]).map((option) =>
            renderRow(option.value, option.label, undefined, "instance"),
          )}
          {props.onCreateSpace ? (
            <MobileSheetRow
              testID={part("space-new")}
              icon="add"
              label={t("spaces.picker.new")}
              onPress={() => {
                close();
                props.onCreateSpace?.();
              }}
            />
          ) : null}
        </MobileSheetSection>
      ) : null}
    </>
  );

  return (
    <>
      {props.onMachineChange ? (
        <MobileDraftMachineSheet
          testID={part("machine-sheet")}
          open={props.openPicker === "machine"}
          onClose={close}
          options={props.machineOptions ?? []}
          selectedValue={machine().selectedMachineValue}
          onSelect={(machineId: string) => props.onMachineChange?.(machineId)}
          onAuto={props.selectedProject.kind === "chat" ? undefined : props.onAutoMachine}
        />
      ) : null}
      <ProjectPickerSheet
        testID={part("project-sheet")}
        open={props.openPicker === "project"}
        onClose={close}
        projects={ordered()}
        selectedProjectId={props.selectedProject.id}
        onSelectProject={props.onProjectChange}
        theme={props.theme}
        title={t("chat.chatInput.draftPicker.projectTitle")}
        searchPlaceholder={t("chat.chatInput.draftPicker.searchProjects")}
        addProjectLabel={props.selectedMachineId == null ? t("chat.chatInput.draftPicker.addProject") : undefined}
        projectDisplayLabel={props.projectDisplayLabel}
        onAddProject={props.onAddProject}
      />
      <MobileOverlayPanel
        testID={part("branch-sheet")}
        open={props.openPicker === "branch"}
        title={t("chat.chatInput.branch")}
        onClose={close}
        subheader={<MobileSheetSearch value={branchQuery()} onChange={(value) => branchQuery.set(value)} placeholder={t("chat.chatInput.draftPicker.searchBranches")} />}
      >
        {props.selectedMachineId != null ? (
          <MobileDraftRemoteBranchSections
            remoteRoot={machine().selectedRemoteRoot}
            remoteTarget={machine().selectedRemoteTarget}
            machineLabel={machine().selectedMachineLabel}
            unavailable={machine().selectedMachineOption?.unavailable}
            worktrees={machine().selectedRemoteWorktrees}
            onCreateWorktree={props.onCreateMachineWorktree}
            onClose={close}
            query={branchQuery()}
            renderRow={renderRow}
          />
        ) : (
          localSections()
        )}
      </MobileOverlayPanel>
    </>
  );
}

