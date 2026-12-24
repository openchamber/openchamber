import { signal, Text, View, windowSize } from "nsh";
import type { JSX, KeyEvent } from "nsh";

import { normalizePath } from "@/components/chat/composer/attachments/filePaths";
import type { DraftTargetProject } from "@/components/chat/composer/state/useDraftTarget";
import type { DraftMachineOption, MachineTargetOption, MachineWorktreeOption } from "@/components/chat/composer/state/machineTargetOptions";
import type { CreateMachineWorktree } from "@/components/chat/composer/ui/MachineTargetItems";
import { useKeybind } from "@/hooks/useKeybind";
import { matchesRankQuery, rankByQuery } from "@/lib/search/fuzzySearch";
import { setDraftLead } from "@/sync/session-lead";
import type { Theme } from "@/types/theme";

import { t } from "../lib/i18n";
import { useHook } from "../state/hooks/use-hook";
import { TooltipLabelWithShortcut } from "./action-toolbar/action-toolbar";
import { Button } from "./button";
import { Command } from "./command";
import type { CommandListItem } from "./command";
import { DraftBranchPicker } from "./draft-branch-picker";
import { DraftFolderTarget } from "./draft-folder-target";
import { DraftKindToggle } from "./draft-kind-toggle";
import { DraftMachinePicker, MobileDraftMachineSheet, MobileDraftRemoteBranchSections } from "./draft-machine-picker";
import { ProjectLabel } from "./draft-project-label";
import { DraftsHerePicker } from "./drafts-here-picker";
import { DROPDOWN_MENU_POPUP_CLASS, DROPDOWN_MENU_POPUP_ENDING_CLASS, DROPDOWN_MENU_POPUP_STARTING_CLASS, MenuPopover } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { MobileOverlayPanel } from "./mobile-overlay-panel/mobile-overlay-panel";
import { MobileSheetRow, MobileSheetSearch, MobileSheetSection } from "./mobile-sheet-list/mobile-sheet-list";
import { Tooltip } from "./tooltip";
import { takesTooltipPress } from "./tooltip-hold";

export { ProjectIcon, ProjectLabel } from "./draft-project-label";

const ADD_PROJECT_ITEM = "__add_project__";
const LOCAL_MACHINE = "local";
const PROJECT_SEARCH_HEIGHT = 32;
const PROJECT_ROW_HEIGHT = 30;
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
    const cap = Math.max(PROJECT_SEARCH_HEIGHT + PROJECT_ROW_HEIGHT, Math.min(PROJECT_POPUP_MAX_HEIGHT, windowSize().height - 160));
    return Math.min(PROJECT_SEARCH_HEIGHT + (rows > 0 ? rows * PROJECT_ROW_HEIGHT + 8 : PROJECT_EMPTY_HEIGHT), cap);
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
        class="h-7 w-fit shrink-0 justify-start gap-1 overflow-hidden px-1.5 hover:bg-transparent"
        onPress={() => {
          projectQuery.set("");
          openPicker.set(openPicker() === "project" ? null : "project");
        }}
      >
        <View class="min-w-0 flex-row items-center gap-1.5">
          {props.selectedProject.kind === "chat" ? (
            <View class="min-w-0 flex-row items-center gap-1.5">
              <Icon name="chat-4" class="size-4 shrink-0 text-muted-foreground" />
              <Text class={`${FIT_LABEL_CLASS} whitespace-nowrap text-[13.5px] leading-[20px]`}>{t("chat.chatInput.chooseProject")}</Text>
            </View>
          ) : (
            <ProjectLabel project={props.selectedProject} theme={props.theme} labelClassName={FIT_LABEL_CLASS} fitLabel="project" glyphClass="size-4 shrink-0" />
          )}
          <Icon name="arrow-down-s" class="size-4 shrink-0 opacity-50" />
        </View>
      </Button>
    </Tooltip>
  );

  return (
    <View testID={props.testID} class="mb-1.5 min-w-0 flex-row items-center gap-1.5 overflow-hidden px-0.5">
      {props.onMachineChange ? (
        <DraftMachinePicker
          options={props.machineOptions ?? []}
          selectedValue={machine().selectedMachineValue}
          selectedLabel={machine().selectedMachineLabel}
          selectedUnavailable={machine().selectedMachineOption?.unavailable}
          labelClassName={FIT_LABEL_CLASS}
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
                  <View class="min-h-[22px] min-w-0 flex-1 justify-center">{project ? <ProjectLabel project={project} theme={props.theme} glyphClass="size-4 shrink-0" /> : null}</View>
                  {item.checked ? <Icon name="check" class="size-4 shrink-0 text-muted-foreground" /> : null}
                </View>
              );
            }}
          />
        </View>
      </MenuPopover>

      {props.showBranchSelector ? (
        <DraftBranchPicker
          open={openPicker() === "worktree"}
          onOpenChange={(open: boolean) => openPicker.set(open ? "worktree" : null)}
          selectedValue={props.selectedDirectory ?? props.branchItems[0]?.value ?? normalizePath(props.selectedProject.path) ?? ""}
          selectedDirectory={props.selectedDirectory}
          selectedBranchLabel={props.selectedBranchLabel}
          selectedBranchIsKnown={props.selectedBranchIsKnown}
          selectedIsSpace={props.selectedIsSpace === true}
          selectedIsWorktree={selectedIsWorktree()}
          hasUncommittedChanges={props.hasUncommittedChanges}
          labelFolded={false}
          labelClass={FIT_LABEL_CLASS}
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
      <View class="min-w-0 shrink">
        <DraftFolderTarget testID={part("folder")} />
      </View>
      <View class="ms-auto shrink-0 flex-row items-center gap-2">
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

