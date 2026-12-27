import { Clipboard, computed, Image, platform, signal, Text, untracked, View } from "nsh";
import type { JSX } from "nsh";

import type { FileManager } from "@/lib/api/files-api";
import { machinePathOf } from "@/lib/locations/location";
import { resolveProjectColor } from "@/lib/projectGlyphs";

import { t, translate } from "../lib/i18n";
import type { I18nKey } from "../lib/i18n";
import { ContextMenu } from "./context-menu";
import { DirectoryActionIndicator } from "./directory-action-indicator";
import { DropdownMenu, DropdownMenuItem } from "./dropdown-menu/dropdown-menu";
import { createShownFocus } from "./focus";
import { Icon } from "./icon";
import { icons } from "./icons";
import type { IconName } from "./icon";
import { ProjectMachineMark } from "./machine-status";
import { projectGlyph, ProjectPicture } from "./project-picture";
import { pressWithoutLift, SortableSidebarBlock } from "./sortable-sidebar-section";
import type { SidebarBlockSortable } from "./sortable-sidebar-section";
import { toast } from "./toast";
import { Tooltip, TooltipContent } from "./tooltip";
import { TooltipPressable } from "./tooltip-hold";

type ProjectIdentityProps = {
  id: string;
  projectLabel: string;
  projectIcon?: string;
  projectColor?: string;
  projectIconImage?: { mime: string; updatedAt: number; source: "custom" | "auto" };
  projectIconBackground?: string;
};

export type ProjectPickerOption = ProjectIdentityProps & { projectDescription: string };

export type MachineWorkRequest = { kind: "use-project"; directory: string; label: string };

export type ProjectIdentityResolvers = {
  resolveProjectIcon?: (projectIcon: string) => IconName | null;
  resolveProjectColor?: (projectColor: string | undefined) => string | null;
  projectIconImageSrc?: (projectId: string) => string | null;
};

export type SortableProjectItemProps = ProjectIdentityProps &
  ProjectIdentityResolvers & {
    disabled?: boolean;
    sortGroup?: string;
    projectDescription: string;
    projectDirectory?: string;
    underMachine?: boolean;
    isCollapsed: boolean;
    isRepo: boolean;
    hideDirectoryControls: boolean;
    mobileVariant: boolean;
    alwaysShowActions: boolean;
    onToggle: () => void;
    onNewSession: () => void;
    onNewLead?: () => void;
    onNewWorktreeSession?: () => void;
    onManageWorktrees?: () => void;
    onManageSpaces?: () => void;
    onOpenSourceBoard?: () => void;
    onNewFolder?: () => void;
    onOpenFolder?: () => void;
    fileManager?: FileManager;
    onRenameStart?: () => void;
    onArchiveAll?: () => void;
    onClose?: () => void;
    children?: JSX.Element;
    showCreateButtons?: boolean;
    hideHeader?: boolean;
    statusIndicator?: JSX.Element | null;
    openSidebarMenuKey: string | null;
    setOpenSidebarMenuKey: (key: string | null) => void;
    projectPickerOptions?: ProjectPickerOption[];
    onProjectSelect?: (projectId: string) => void;
    isDragging?: boolean;
    sortable?: SidebarBlockSortable;
    folderMissing?: boolean;
    hasPairedMachines?: boolean;
    directoryOnOwnServer?: boolean;
    openMachineWorkDialog?: (request: MachineWorkRequest) => void;
    copyText?: (value: string) => Promise<{ ok: boolean }>;
    revealLabelKey?: I18nKey;
    testID?: string;
  };

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

const LABEL = "text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const ICON_BUTTON = "h-6 w-6 max-[1025px]:pointer-coarse:min-h-9 max-[1025px]:pointer-coarse:min-w-9 items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring";

const platformRevealKey = (): I18nKey =>
  platform.os === "macos" ? "common.revealPath.finder" : platform.os === "windows" ? "common.revealPath.fileExplorer" : "common.revealPath.fileManager";

async function clipboardCopy(value: string): Promise<{ ok: boolean }> {
  return { ok: (await Clipboard.writeText(value)) !== "failed" };
}

function ProjectIcon(props: ProjectIdentityProps & ProjectIdentityResolvers & { hidden?: boolean; class?: string }) {
  return () => {
    if (props.hidden) return null;
    const resolved = props.projectIcon ? props.resolveProjectIcon?.(props.projectIcon) ?? projectGlyph(props.projectIcon) : null;
    const tint = (props.resolveProjectColor ?? resolveProjectColor)(props.projectColor) ?? null;
    const glyph = (extra: () => string) => (
      <Image
        src={icons[resolved ?? "folder"]}
        accessibilityElementsHidden
        class={`size-3.5 tint-current ${resolved ? "" : "text-muted-foreground"} ${extra()}`}
        style={tint ? { tintColor: tint } : undefined}
      />
    );
    if (!props.projectIconImage) return glyph(() => props.class ?? "");
    const src = props.projectIconImageSrc?.(props.id) ?? null;
    return (
      <View
        class={`size-3.5 items-center justify-center overflow-hidden rounded-[3px] ${props.class ?? ""}`}
        style={props.projectIconBackground ? { backgroundColor: props.projectIconBackground } : undefined}
      >
        {src ? <Image src={src} accessibilityElementsHidden class="size-full" /> : <ProjectPicture project={{ id: props.id, iconImage: props.projectIconImage }} fallback={glyph(() => "")} />}
      </View>
    );
  };
}

function ProjectHeaderIdentity(
  props: ProjectIdentityProps &
    ProjectIdentityResolvers & {
      isCollapsed?: boolean;
      alwaysShowActions?: boolean;
      keepIconWithCollapse?: boolean;
      revealed?: boolean;
      projectDirectory?: string;
      underMachine?: boolean;
      machineClass?: string;
      labelClass?: string;
      labelTestID?: string;
    },
) {
  return () => {
    const hasCollapseControl = props.isCollapsed !== undefined;
    const chevronInSlot = hasCollapseControl && !props.keepIconWithCollapse;
    const always = props.alwaysShowActions === true;
    const chevronShown = () => always || props.revealed === true;
    const chevron = props.isCollapsed ? "arrow-right-s" : "arrow-down-s";
    return (
      <>
        <View class="relative h-3.5 w-3.5 shrink-0 items-center justify-center">
          {chevronInSlot ? (
            <View class={`h-3.5 w-3.5 items-center justify-center text-muted-foreground ${always ? "" : "absolute inset-0"} ${chevronShown() ? "opacity-100" : "opacity-0"}`}>
              <Icon name={chevron} class="h-3.5 w-3.5" />
            </View>
          ) : null}
          <ProjectIcon
            {...props}
            hidden={chevronInSlot && always}
            class={chevronInSlot && !always && props.revealed ? "opacity-0" : ""}
          />
        </View>
        <Text testID={props.labelTestID} class={`min-w-0 shrink truncate font-medium text-foreground ${LABEL} ${props.labelClass ?? ""}`}>
          {props.projectLabel}
        </Text>
        <ProjectMachineMark directory={props.projectDirectory} underMachine={props.underMachine} class={props.machineClass} />
        {hasCollapseControl && props.keepIconWithCollapse ? (
          <Icon name={chevron} class="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        ) : null}
      </>
    );
  };
}

function MenuItemRow(props: { icon: IconName; label: string; onSelect: () => void; destructive?: boolean; testID?: string }) {
  return (
    <DropdownMenuItem testID={props.testID} class={props.destructive ? "text-destructive" : undefined} onSelect={props.onSelect}>
      <Icon name={props.icon} class="me-1.5 h-4 w-4" />
      <Text>{props.label}</Text>
    </DropdownMenuItem>
  );
}

function NewSessionMenu(props: { onNewSession: () => void; onNewLead: (() => void) | undefined; testID?: string; children: JSX.Element }) {
  const position = "absolute inset-y-0 end-0.5 z-10 items-center justify-center";
  return () => {
    if (!props.onNewLead) return <View class={position}>{props.children}</View>;
    const onNewLead = props.onNewLead;
    return (
      <View class={position}>
        <ContextMenu testID={part(props.testID, "menu")} popupClass="min-w-[160px]" trigger={props.children}>
          <MenuItemRow testID={part(props.testID, "menu-new-session")} icon="add" label={t("sessions.sidebar.project.actions.newSession")} onSelect={props.onNewSession} />
          <MenuItemRow testID={part(props.testID, "menu-new-lead")} icon="lead" label={t("sessions.sidebar.project.actions.newLead")} onSelect={onNewLead} />
        </ContextMenu>
      </View>
    );
  };
}

export function SortableProjectItem(props: SortableProjectItemProps) {
  const contextMenuOpen = signal(false);
  const hovered = signal(false);
  const focusWithin = createShownFocus();
  const handleFocused = signal(false);
  const id = props.testID;
  const menuInstanceKey = () => `project:${props.id}`;
  const isMenuOpen = () => props.openSidebarMenuKey === menuInstanceKey();
  const revealed = () => hovered() || focusWithin.shown() || handleFocused() || isMenuOpen();

  const handleMenuOpenChange = (open: boolean) => {
    if (open) contextMenuOpen.set(false);
    props.setOpenSidebarMenuKey(open ? menuInstanceKey() : null);
  };

  const handleCopyPath = () => {
    const directory = props.projectDirectory;
    if (!directory) return;
    void (props.copyText ?? clipboardCopy)(machinePathOf(directory))
      .then((result) => {
        if (result.ok) {
          toast.success(t("sessions.sidebar.project.copyPath.success"));
          return;
        }
        toast.error(t("sessions.sidebar.project.copyPath.error"));
      })
      .catch(() => toast.error(t("sessions.sidebar.project.copyPath.error")));
  };

  const projectMenuItems = (prefix: string | undefined): JSX.Element => {
    const create = props.showCreateButtons !== false;
    const controls = !props.hideDirectoryControls;
    const directory = props.projectDirectory;
    const canSendToMachine = props.hasPairedMachines === true && controls && Boolean(directory) && props.directoryOnOwnServer !== true;
    const fileManager = props.fileManager;
    const revealKey: I18nKey =
      fileManager === "finder"
        ? "common.revealPath.finder"
        : fileManager === "explorer"
          ? "sessions.sidebar.project.actions.showInExplorer"
          : fileManager === "other"
            ? "sessions.sidebar.project.actions.showInFileManager"
            : props.revealLabelKey ?? platformRevealKey();
    const item = (name: string) => part(prefix, name);
    return (
      <>
        {create && !props.isRepo && controls && props.onNewSession ? (
          <MenuItemRow testID={item("new-session")} icon="add" label={t("sessions.sidebar.project.actions.newSession")} onSelect={props.onNewSession} />
        ) : null}
        {create && controls && props.onNewLead ? (
          <MenuItemRow testID={item("new-lead")} icon="lead" label={t("sessions.sidebar.project.actions.newLead")} onSelect={props.onNewLead} />
        ) : null}
        {props.isRepo && controls && props.onManageWorktrees ? (
          <MenuItemRow testID={item("worktrees")} icon="git-branch" label={t("sessions.sidebar.project.actions.manageWorktrees")} onSelect={props.onManageWorktrees} />
        ) : null}
        {props.isRepo && controls && props.onManageSpaces ? (
          <MenuItemRow testID={item("spaces")} icon="instance" label={t("spaces.page.menuItem")} onSelect={props.onManageSpaces} />
        ) : null}
        {props.isRepo && controls && props.onOpenSourceBoard ? (
          <MenuItemRow testID={item("source-board")} icon="git-pull-request" label={t("sourceBoard.title")} onSelect={props.onOpenSourceBoard} />
        ) : null}
        {canSendToMachine && directory ? (
          <MenuItemRow
            testID={item("machine")}
            icon="server"
            label={t("machineWork.send.menu")}
            onSelect={() => props.openMachineWorkDialog?.({ kind: "use-project", directory, label: props.projectLabel })}
          />
        ) : null}
        {controls && props.onNewFolder ? (
          <MenuItemRow testID={item("new-folder")} icon="folder-add" label={t("sessions.sidebar.folders.newFolderEllipsis")} onSelect={props.onNewFolder} />
        ) : null}
        {props.onOpenFolder ? (
          <MenuItemRow testID={item("reveal")} icon="folder-received" label={translate(revealKey)} onSelect={props.onOpenFolder} />
        ) : null}
        {directory ? (
          <MenuItemRow testID={item("copy-path")} icon="link" label={t("sessions.sidebar.project.actions.copyPath")} onSelect={handleCopyPath} />
        ) : null}
        {props.onRenameStart ? (
          <MenuItemRow testID={item("edit")} icon="pencil-ai" label={t("sessions.sidebar.project.actions.edit")} onSelect={props.onRenameStart} />
        ) : null}
        {props.onArchiveAll ? (
          <MenuItemRow testID={item("archive-all")} icon="archive" label={t("sessions.sidebar.project.actions.archiveAll")} onSelect={props.onArchiveAll} />
        ) : null}
        {props.onClose ? (
          <MenuItemRow testID={item("close")} icon="close" destructive label={t("sessions.sidebar.project.actions.closeProject")} onSelect={props.onClose} />
        ) : null}
      </>
    );
  };

  const identity = (extra: { isCollapsed?: boolean; keepIconWithCollapse?: boolean; alwaysShowActions?: boolean }) => (
    <ProjectHeaderIdentity
      id={props.id}
      projectLabel={props.projectLabel}
      projectIcon={props.projectIcon}
      projectColor={props.projectColor}
      projectIconImage={props.projectIconImage}
      projectIconBackground={props.projectIconBackground}
      resolveProjectIcon={props.resolveProjectIcon}
      resolveProjectColor={props.resolveProjectColor}
      projectIconImageSrc={props.projectIconImageSrc}
      revealed={revealed()}
      projectDirectory={props.projectDirectory}
      underMachine={props.underMachine}
      machineClass={coveredFade()}
      labelTestID={part(id, "label")}
      {...extra}
    />
  );

  const create = () => props.showCreateButtons !== false;
  const controls = () => !props.hideDirectoryControls;
  const always = () => props.alwaysShowActions;
  const coveredFade = () => (!always() && revealed() ? "opacity-0" : "");
  const hoverAction = () => (always() || revealed() ? "opacity-100" : "opacity-0");
  const keepRow = pressWithoutLift(() => always() || revealed());
  const reserve = () => (always() ? (props.isRepo && controls() ? "pe-20" : "pe-14") : "");
  const isProjectPicker = computed(() => Boolean(props.projectPickerOptions && props.onProjectSelect));
  const inBlock = computed(() => Boolean(props.sortable));

  return () => {
    const toggleButton = isProjectPicker() ? (
      <DropdownMenu
        testID={part(id, "picker")}
        align="start"
        contentClass="max-h-[360px] w-64"
        trigger={
          <View
            testID={part(id, "toggle")}
            role="button"
            accessibilityLabel={t("sessions.sidebar.project.selectAria", { project: props.projectLabel })}
            class={`min-w-0 max-[1025px]:pointer-coarse:min-h-9 flex-1 flex-row items-center gap-1.5 rounded-md ${reserve()}`}
          >
            {identity({})}
            <Icon name="arrow-down-s" class={`h-3.5 w-3.5 shrink-0 text-muted-foreground ${coveredFade()}`} />
            {props.projectDirectory ? <DirectoryActionIndicator directory={props.projectDirectory} class={`ms-auto ${coveredFade()}`} /> : null}
          </View>
        }
      >
        {(props.projectPickerOptions ?? []).map((option) => (
          <DropdownMenuItem
            testID={part(id, `option-${option.id}`)}
            accessibilityLabel={option.projectLabel}
            class="justify-between gap-3"
            onSelect={() => props.onProjectSelect?.(option.id)}
          >
            <View class="min-w-0 flex-row items-center gap-1.5">
              <ProjectHeaderIdentity
                {...option}
                resolveProjectIcon={props.resolveProjectIcon}
                resolveProjectColor={props.resolveProjectColor}
                projectIconImageSrc={props.projectIconImageSrc}
              />
            </View>
            {option.id === props.id ? <Icon name="check" class="h-4 w-4 shrink-0 text-interactive-selection-foreground" /> : null}
          </DropdownMenuItem>
        ))}
      </DropdownMenu>
    ) : (
      <Tooltip content={<Text>{props.projectDescription}</Text>} side="right" sideOffset={8} triggerClass="min-w-0 flex-1">
        <TooltipPressable
          testID={part(id, "toggle")}
          role="button"
          accessibilityLabel={props.projectLabel}
          accessibilityState={{ expanded: !props.isCollapsed }}
          onPress={() => props.onToggle()}
          class={`min-w-0 max-[1025px]:pointer-coarse:min-h-9 flex-1 flex-row items-center gap-1.5 rounded-md focus-visible:ring-2 focus-visible:ring-ring ${reserve()}`}
        >
          {identity({ isCollapsed: props.isCollapsed, alwaysShowActions: always(), keepIconWithCollapse: props.mobileVariant })}
          {props.folderMissing ? (
            <View
              testID={part(id, "folder-missing")}
              role="image"
              accessibilityLabel={t("sessions.sidebar.project.folderMissing")}
              tooltip={<TooltipContent><Text>{t("sessions.sidebar.project.folderMissing")}</Text></TooltipContent>}
              class={`shrink-0 items-center text-status-warning ${coveredFade()}`}
            >
              <Icon name="alert" class="h-3 w-3" />
            </View>
          ) : null}
          {props.statusIndicator ? <View class={`ms-1 shrink-0 items-center ${coveredFade()}`}>{props.statusIndicator}</View> : null}
          {props.projectDirectory ? <DirectoryActionIndicator directory={props.projectDirectory} class={`ms-auto ${coveredFade()}`} /> : null}
        </TooltipPressable>
      </Tooltip>
    );

    const header = (
      <View
        testID={part(id, "header")}
        class={`-ms-2.5 -me-2 ${props.mobileVariant ? "bg-background" : "bg-oc-shell"}`}
        onMouseEnter={() => hovered.set(true)}
        onMouseLeave={() => hovered.set(false)}
        onFocusIn={() => focusWithin.set(true)}
        onFocusOut={() => focusWithin.set(false)}
      >
        <View testID={part(id, "header-row")} class={`relative flex-row items-center gap-1 py-1 ps-4 pe-3.5 ${handleFocused() ? "bg-interactive-hover" : ""}`}>
          {toggleButton}
          <View class={`absolute inset-y-0 z-10 flex-row items-center gap-1 ${create() ? "end-7" : "end-0.5"}`}>
            {create() && props.isRepo && controls() && props.onNewWorktreeSession ? (
              <Tooltip content={<Text>{t("sessions.sidebar.project.actions.newWorktreeEllipsis")}</Text>} side="bottom" sideOffset={4}>
                <TooltipPressable
                  testID={part(id, "new-worktree")}
                  role="button"
                  accessibilityLabel={t("sessions.sidebar.project.actions.newWorktree")}
                  onPress={() => props.onNewWorktreeSession?.()}
                  onTouchStart={keepRow}
                  class={`${ICON_BUTTON} ${hoverAction()}`}
                >
                  <Icon name="worktree" class="h-3.5 w-3.5" />
                </TooltipPressable>
              </Tooltip>
            ) : null}
            {controls() ? (
              <DropdownMenu
                testID={part(id, "menu")}
                open={isMenuOpen()}
                onOpenChange={(open) => handleMenuOpenChange(open)}
                align="end"
                contentClass="min-w-[180px]"
                trigger={
                  <View
                    testID={part(id, "menu-button")}
                    role="button"
                    accessibilityLabel={t("sessions.sidebar.project.actions.projectMenu")}
                    onTouchStart={keepRow}
                    class={`${ICON_BUTTON} ${isMenuOpen() ? "opacity-100" : hoverAction()} ${(controls() && always()) || props.mobileVariant ? "" : "hidden"}`}
                  >
                    <Icon name="more-2" class="h-3 w-3" />
                  </View>
                }
              >
                {projectMenuItems(part(id, "menu"))}
              </DropdownMenu>
            ) : null}
          </View>
          {create() && props.onNewSession ? (
            <NewSessionMenu testID={part(id, "add")} onNewSession={props.onNewSession} onNewLead={controls() ? props.onNewLead : undefined}>
              <Tooltip
                content={<Text>{props.isRepo ? t("sessions.sidebar.project.actions.newDraftSession") : t("sessions.sidebar.project.actions.newSession")}</Text>}
                side="bottom"
                sideOffset={4}
              >
                <TooltipPressable
                  testID={part(id, "new-session")}
                  role="button"
                  accessibilityLabel={props.isRepo ? t("sessions.sidebar.project.actions.newDraftSession") : t("sessions.sidebar.project.actions.newSession")}
                  onPress={() => props.onNewSession()}
                  onTouchStart={pressWithoutLift(() => true)}
                  class={`${ICON_BUTTON} ${hoverAction()}`}
                >
                  <Icon name="add" class="h-4 w-4" />
                </TooltipPressable>
              </Tooltip>
            </NewSessionMenu>
          ) : null}
        </View>
      </View>
    );

    const body = (
      <>
        {props.hideHeader ? null : (
          <ContextMenu
            testID={part(id, "context")}
            open={contextMenuOpen()}
            onOpenChange={(open) => contextMenuOpen.set(open)}
            disabled={props.hideDirectoryControls}
            popupClass="min-w-[180px]"
            trigger={header}
          >
            {projectMenuItems(part(id, "context"))}
          </ContextMenu>
        )}
        {props.children}
      </>
    );
    const sortable = untracked(() => props.sortable);
    if (inBlock() && sortable) {
      return (
        <SortableSidebarBlock
          testID={id}
          class="relative"
          keyboard
          onKeyboardFocusChange={handleFocused.set}
          disabled={props.disabled === true}
          sortable={sortable}
          source={(element) => ({ id: props.id, type: "project", sortGroup: props.sortGroup ?? "projects", rowKey: `project:${props.id}:header`, element })}
        >
          {body}
        </SortableSidebarBlock>
      );
    }
    return <View testID={id} class={`relative ${props.isDragging ? "opacity-0" : ""}`}>{body}</View>;
  };
}
