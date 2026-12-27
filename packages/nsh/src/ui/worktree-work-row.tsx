import { cleanup, effect, inputModality, keymap, platform, signal, Text, View, type JSX, type MouseEvent, type Point, type ViewRef } from "nsh";
import { Input } from "nsh/base";

import type { useWorktreeWork } from "@/components/session/sidebar/works/useWorktreeWork";
import type { SessionGroup } from "@/components/session/sidebar/types";
import { sessionDetailedRowPaddingLeft, sessionTreeRowPaddingLeft } from "@/components/session/sidebar/sessions/sessionTreeGeometry";
import type { RowGuestMark } from "@/lib/guests/marks";
import { pluginModeFromId, type ContextPanelMode } from "@/lib/surfaces/modes";

import { reportFocus } from "../host/focus";
import { t } from "../lib/i18n";
import { dialogOpen } from "./dialog/open-dialogs";
import { shiftKeyHeld } from "../state/shift-key-held";
import { cx } from "./class-names";
import { CollapsedActivityIndicator } from "./collapsed-activity-indicator";
import { ContextMenu, ContextMenuItem, ContextMenuSeparator, ContextMenuSub } from "./context-menu";
import { DirectoryActionIndicator } from "./directory-action-indicator";
import { DropdownMenu, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub } from "./dropdown-menu/dropdown-menu";
import { MenuAvailability } from "./dropdown-menu/menu-availability";
import { MenuTooltipScope, tooltipBlockedByMenu } from "./dropdown-menu/menu-window-dismiss";
import { contextSessionMenuSlots, dropdownSessionMenuSlots } from "./session-menu-slots";
import { FileTreeChevron } from "./file-tree-row-parts";
import { GuestRowMarkLines, GuestRowMarks } from "./guest-row-marks";
import { LeadAppearanceMenuItem } from "./hand-to-lead-menu";
import { createApartHint, createHintReach } from "./hint-reach";
import { Icon } from "./icon";
import { icons, type IconName } from "./icons";
import { LeadAvatarIcon } from "./lead-avatar-icon";
import { MachineStatusLines, MachineStatusMark } from "./machine-status";
import { PinToMenu, type PinToMenuProps } from "./pin-to-menu";
import { createPressFocus } from "./press-focus";
import { SessionActivityDuration } from "./session-activity-duration";
import { SessionReadShortcut } from "./session-read-menu-item";
import { TimelineProjectIcon, TimelineProjectName } from "./session-timeline-row-body";
import { SIDEBAR_REF_TOOLTIP_CLOSE_DELAY_MS, SidebarRefLinks } from "./sidebar-ref-links";
import { SidebarRowMarkTooltip } from "./sidebar-row-mark-tooltip";
import { SpaceMenuItems } from "./space-actions";
import { SpaceStatusLines, SpaceStatusMark } from "./space-status";
import { Spinner } from "./spinner";
import { StateIcon } from "./state-icon";
import { TakeOverWorktreeItem } from "./take-over-worktree-item";
import { TooltipContent, TooltipView } from "./tooltip";

export type WorktreeWork = ReturnType<typeof useWorktreeWork>;

export type WorkFolder = { id: string; name: string };

export type WorkFolders = {
  list: readonly WorkFolder[];
  currentFolderId: string | null;
  moveToFolder: (folderId: string | null) => void;
  newFolder: () => void;
};

export type WorkDeleteRequest = { sessions: WorktreeWork["sessions"]; mode: "worktree"; worktree: NonNullable<WorktreeWork["worktree"]>; skipDialogIfSafe: boolean };

export type WorktreeWorkRowProps = {
  group: SessionGroup;
  groupKey: string;
  projectId: string | null;
  depth: number;
  detailed: boolean;
  mixed: boolean;
  inPinnedZone: boolean;
  collapsed: boolean;
  empty: boolean;
  underMachine?: boolean;
  alwaysShowActions: boolean;
  mobileVariant: boolean;
  onToggle: (groupKey: string) => void;
  setSessionSwitcherOpen: (open: boolean) => void;
  work?: WorktreeWork;
  shiftKeyHeld?: boolean;
  zoneProjectNames?: boolean;
  guestMarks?: readonly RowGuestMark[];
  folders?: WorkFolders;
  pinMenu?: Pick<PinToMenuProps, "pinLists" | "canCreateList" | "requestNewPinList">;
  openTrackerItem?: (url: string, directory: string | null) => void;
  openGuestUrl?: (url: string) => void;
  openGuestSurface?: (request: { mode: ContextPanelMode; directory: string | null | undefined; supported: boolean }) => void;
  requestDelete?: (request: WorkDeleteRequest) => void;
  testID?: string;
};

const MENU_SLOTS = { Item: DropdownMenuItem, Separator: DropdownMenuSeparator, Sub: DropdownMenuSub, menu: dropdownSessionMenuSlots };
const CONTEXT_SLOTS = { Item: ContextMenuItem, Separator: ContextMenuSeparator, Sub: ContextMenuSub, menu: contextSessionMenuSlots };
type Slots = typeof MENU_SLOTS;

const sub = (testID: string | undefined, part: string) => (testID ? `${testID}-${part}` : undefined);

const isIconName = (name: string): name is IconName => Object.hasOwn(icons, name);

const px = (value: string) => (value.match(/-?\d+(\.\d+)?px/g) ?? []).reduce((sum, part) => sum + Number.parseFloat(part), 0);

function TintedIcon(props: { name: string; color?: string | null; class: string }) {
  return () => isIconName(props.name)
    ? <StateIcon name={props.name} color={props.color} class={cx(!props.color && "text-muted-foreground", props.class)} />
    : null;
}

const touch = platform.idiom === "phone" || platform.idiom === "pad";

function WorkAction(props: { testID?: string; label: string; name?: string; disabled?: boolean; onPress: () => void; class: string; children: JSX.Element }) {
  const hint = createApartHint();
  return (
    <TooltipView
      testID={props.testID}
      role="button"
      focusable
      accessibilityLabel={props.name ?? props.label}
      disabled={props.disabled}
      onPress={props.onPress}
      onMouseLeave={hint.leave}
      onTouchStartCapture={hint.leave}
      class={props.class}
      tooltip={<TooltipContent side="top" sideOffset={6} delay={400} apart={hint}><Text>{props.label}</Text></TooltipContent>}
    >
      {props.children}
    </TooltipView>
  );
}

export function WorktreeWorkRow(props: WorktreeWorkRowProps) {
  const renaming = signal(false);
  const renameDraft = signal("");
  const renameFocus = reportFocus("input", { value: renameDraft });
  const work = () => props.work;

  let unbind: (() => void) | undefined;
  const release = () => {
    unbind?.();
    unbind = undefined;
  };
  cleanup(release);

  const menuScope = MenuTooltipScope();
  let pressedAt: Point | null = null;
  const hintDisabled = () => renaming() || dialogOpen() || tooltipBlockedByMenu(menuScope);
  const reach = createHintReach({ closeDelay: SIDEBAR_REF_TOOLTIP_CLOSE_DELAY_MS, accepts: () => !pressedAt && !hintDisabled() });
  const hover = (enter: boolean) => (event: MouseEvent) => {
    const { x, y } = event.pagePosition;
    if (pressedAt && Math.hypot(x - pressedAt.x, y - pressedAt.y) >= 1) pressedAt = null;
    if (enter) reach.trigger.onMouseEnter();
    else reach.trigger.onMouseLeave(event);
  };
  effect(() => {
    if (hintDisabled()) reach.hide();
  });
  let openButton: ViewRef | null = null;
  const pressFocus = createPressFocus();
  const focusPressed = () => {
    if (!touch && reach.over()) openButton?.focus();
  };
  const menuChanged = (open: boolean) => {
    if (open || inputModality() !== "keyboard") return;
    pressedAt = null;
    reach.menuClosed();
  };

  const always = () => props.alwaysShowActions;
  const shiftHeld = () => props.shiftKeyHeld ?? shiftKeyHeld();
  const openWork = (altKey = false) => {
    const current = work();
    if (!current || renaming()) return;
    if (altKey && current.canMarkUnread) {
      current.toggleRead();
      return;
    }
    current.open();
  };
  const startRename = () => {
    const current = work();
    if (!current?.canRename) return;
    renameDraft.set(current.title ?? "");
    renaming.set(true);
  };
  const saveRename = async () => {
    renaming.set(false);
    await work()?.saveTitle(renameDraft());
  };

  const menuItems = (current: () => WorktreeWork, slots: Slots, prefix: string | undefined) => {
    const deleteWorktree = () => {
      const { worktree, sessions } = current();
      if (worktree) props.requestDelete?.({ sessions, mode: "worktree", worktree, skipDialogIfSafe: shiftHeld() });
    };
    return (
      <MenuAvailability reason={current().unavailable}>
        <If when={current().workAction}>
          <slots.Item
            testID={sub(prefix, "track")}
            icon={current().inWork ? "check" : "eye"}
            disabled={current().finishing || current().worktreeRemoving}
            label={current().inWork ? t("sessions.sidebar.session.work.markDone") : t("sessions.sidebar.session.work.track")}
            onSelect={() => current().toggleWork()}
          />
        </If>
        <If when={current().canRename}>
          <slots.Item testID={sub(prefix, "rename")} icon="edit" label={t("sessions.sidebar.work.menu.rename")} onSelect={startRename} />
        </If>
        <If when={current().canMarkUnread}>
          <slots.Item testID={sub(prefix, "read")} icon={current().hasUnread ? "chat-check" : "checkbox-circle"} onSelect={() => current().toggleRead()}>
            <Text class="flex-1">{current().hasUnread ? t("sessions.sidebar.session.menu.markRead") : t("sessions.sidebar.session.menu.markUnread")}</Text>
            <If when={!always()}><SessionReadShortcut /></If>
          </slots.Item>
        </If>
        <If when={current().canPin}>
          <PinToMenu
            slots={slots.menu}
            current={current().pinList}
            onPin={(list: Parameters<WorktreeWork["setPin"]>[1]) => { void current().setPin(true, list); }}
            onUnpin={() => { void current().setPin(false); }}
            pinLists={props.pinMenu?.pinLists}
            canCreateList={props.pinMenu?.canCreateList}
            requestNewPinList={props.pinMenu?.requestNewPinList}
          />
        </If>
        <If when={current().lead}>{(held) => <LeadAppearanceMenuItem session={held().session} avatar={held().avatar} Item={slots.Item} />}</If>
        <If when={current().worktree}><TakeOverWorktreeItem path={current().directory} Item={slots.Item} /></If>
        <If when={props.folders}>{(folders) => (
          <slots.Sub testID={sub(prefix, "folders")} icon="folder" label={t("sessions.sidebar.folders.moveToFolder")} contentClass="min-w-[160px]">
            <Each of={folders().list} key={(folder) => folder.id}>{(folder) => (
              <slots.Item testID={sub(prefix, `folder-${folder().id}`)} onSelect={() => folders().moveToFolder(folder().id)}>
                <Text class="min-w-0 flex-1 truncate">{folder().name}</Text>
                <If when={folder().id === folders().currentFolderId}><Icon name="check" class="h-4 w-4 text-primary" /></If>
              </slots.Item>
            )}</Each>
            <If when={folders().list.length > 0}><slots.Separator /></If>
            <slots.Item testID={sub(prefix, "new-folder")} icon="add" label={t("sessions.sidebar.folders.newFolderEllipsis")} onSelect={() => folders().newFolder()} />
            <If when={folders().currentFolderId}>
              <slots.Item testID={sub(prefix, "remove-folder")} label={t("sessions.sidebar.folders.removeFromFolder")} onSelect={() => folders().moveToFolder(null)} />
            </If>
          </slots.Sub>
        )}</If>
        <If when={current().space}>{(space) => (
          <>
            <If when={props.folders !== undefined}><slots.Separator /></If>
            <SpaceMenuItems spaceId={space().id} slots={slots.menu} />
          </>
        )}</If>
        <If when={current().canDeleteWorktree}>
          <slots.Separator />
          <If when={current().canArchive}>
            <slots.Item testID={sub(prefix, "archive")} icon="archive" label={t("sessions.sidebar.work.menu.archive")} onSelect={() => { void current().finish(true); }} />
          </If>
          {/* Shown only to a host that answers it: no dead "Delete worktree" item. */}
          <If when={props.requestDelete !== undefined}>
            <slots.Item
              testID={sub(prefix, "delete")}
              icon="delete-bin"
              class={shiftHeld() ? "text-destructive" : undefined}
              label={shiftHeld() ? t("sessions.sidebar.group.actions.deleteWorktreeAndBranch") : t("sessions.sidebar.group.actions.deleteWorktree")}
              onSelect={deleteWorktree}
            />
          </If>
        </If>
      </MenuAvailability>
    );
  };

  const actions = (current: () => WorktreeWork) => {
    const buttonClass = () => cx("items-center justify-center rounded-md text-muted-foreground hover:text-foreground", always() ? "h-6 w-6" : "h-4 w-4");
    const iconClass = () => always() ? "h-3.5 w-3.5" : "h-2.5 w-2.5";
    return (
      <View
        testID={sub(props.testID, "actions")}
        class={cx(
          "absolute end-1 z-10 flex-row items-center gap-0.5",
          props.detailed ? "top-1.5 h-5" : "top-1/2 -translate-y-1/2",
          renaming() && "hidden",
          always() ? "opacity-100" : "opacity-0 group-hover:opacity-100 group-has-focus-visible:opacity-100",
        )}
      >
        {current().workAction ? (
          <WorkAction
            testID={sub(props.testID, "track")}
            label={current().inWork ? t("sessions.sidebar.session.work.markDone") : t("sessions.sidebar.session.work.track")}
            disabled={Boolean(current().unavailable) || current().finishing || current().worktreeRemoving}
            onPress={() => current().toggleWork()}
            class={cx(buttonClass(), current().inWork && "text-status-success hover:text-status-success")}
          >
            <Icon name={current().inWork ? "check" : "eye"} class={current().inWork ? (always() ? "h-4 w-4" : "h-3 w-3") : iconClass()} />
          </WorkAction>
        ) : null}
        {shiftHeld() && current().canArchive ? (
          <WorkAction
            testID={sub(props.testID, "archive")}
            label={t("sessions.sidebar.work.menu.archive")}
            disabled={Boolean(current().unavailable) || current().finishing}
            onPress={() => { void current().finish(true); }}
            class={buttonClass()}
          >
            <Icon name="archive" class={always() ? "h-4 w-4" : "h-3 w-3"} />
          </WorkAction>
        ) : current().canNewChat ? (
          <WorkAction
            testID={sub(props.testID, "new-chat")}
            label={t("sessions.sidebar.project.actions.newDraftSession")}
            name={t("sessions.sidebar.group.actions.newDraftInGroupAria", { label: current().label })}
            onPress={() => current().newChat()}
            class={buttonClass()}
          >
            <Icon name="add" class={always() ? "h-4 w-4" : "h-3 w-3"} />
          </WorkAction>
        ) : null}
        <DropdownMenu
          testID={sub(props.testID, "menu")}
          align="end"
          contentClass="min-w-[180px]"
          trigger={
            <View
              testID={sub(props.testID, "menu-trigger")}
              role="button"
              focusable
              accessibilityLabel={t("sessions.sidebar.work.menu.label", { label: current().label })}
              class={cx(buttonClass(), !always() && "pointer-fine:hidden")}
            >
              <Icon name="more-2" class={iconClass()} />
            </View>
          }
        >
          {menuItems(current, MENU_SLOTS, sub(props.testID, "menu"))}
        </DropdownMenu>
      </View>
    );
  };

  const content = (work: () => WorktreeWork) => () => {
    const current = work();
    const {
      space, spaceName, machineLocation, openDirectory, lead: workLead, worktreeRemoving, project, projectLabel, refs, selected,
      title, branch, label, secondName, finishing, canArchive, canNewChat, pinned, workAction, activityState,
      runningSessionId, durationSessionId,
    } = current;
    const namesProject = props.mixed && props.zoneProjectNames === true && project !== null && project !== undefined;
    const lineName = namesProject && secondName === title ? null : secondName;
    const guestMarks = props.guestMarks ?? [];
    const openGuestMark = (mark: RowGuestMark) => {
      if (!mark.panel) {
        if (mark.url) props.openGuestUrl?.(mark.url);
        return;
      }
      current.open();
      props.openGuestSurface?.({ mode: pluginModeFromId(mark.guestId), directory: openDirectory, supported: true });
    };
    const marks = guestMarks.length > 0 ? <GuestRowMarks marks={guestMarks} onOpen={openGuestMark} /> : null;
    const pinnedLabel = t("sessions.sidebar.session.status.pinned");
    const pinnedMark = pinned && !props.inPinnedZone ? (
      <SidebarRowMarkTooltip
        label={pinnedLabel}
        renderTrigger={(bindings) => (
          <View {...bindings} class="shrink-0 flex-row items-center" accessibilityLabel={pinnedLabel}>
            <Icon name="pushpin" class="h-3 w-3 text-muted-foreground" />
          </View>
        )}
      />
    ) : null;
    const expandable = !props.empty;
    const expanded = !props.collapsed;
    const always = props.alwaysShowActions;

    const shiftArchive = () => canArchive && shiftHeld();

    const stateMark = worktreeRemoving || finishing
      ? <Spinner class="h-3 w-3" />
      : activityState ? <CollapsedActivityIndicator state={activityState} /> : null;
    const markedMachine = props.underMachine ? null : machineLocation;
    const machineMark = (size: string) => markedMachine ? (
      <View role="image" accessibilityLabel={t("sessions.sidebar.group.machineNamed", { machine: markedMachine.name })}>
        <Icon name="server" class={`${size} shrink-0 text-muted-foreground`} />
      </View>
    ) : null;
    const workMark = (size: string) => space ? (
      <View role="image" accessibilityLabel={t("sessions.sidebar.group.space")}>
        <Icon name="instance" class={`${size} shrink-0 text-muted-foreground`} />
      </View>
    ) : (
      <View role="image" accessibilityLabel={t("sessions.sidebar.work.worktreeMark")}>
        <TintedIcon name="worktree" color={refs.prColor} class={size} />
      </View>
    );
    const toggleButton = (absolute: boolean) => (
      <View
        testID={sub(props.testID, "toggle")}
        role="button"
        focusable
        accessibilityLabel={expanded ? t("sessions.sidebar.group.collapseAria", { label }) : t("sessions.sidebar.group.expandAria", { label })}
        accessibilityState={{ expanded }}
        onPress={() => props.onToggle(props.groupKey)}
        class={cx(
          "h-3.5 w-3.5 items-center justify-center rounded-md text-muted-foreground hover:text-foreground",
          absolute && !always && "absolute inset-0 opacity-0 group-hover:opacity-100 group-has-focus-visible:opacity-100",
        )}
      >
        <FileTreeChevron expanded={expanded} />
      </View>
    );
    const slotMark = machineMark("h-3.5 w-3.5") ?? workMark("h-3.5 w-3.5");
    const slot = (
      <View class="relative size-3.5 shrink-0 items-center justify-center">
        {always ? (expandable ? toggleButton(false) : slotMark) : (
          <>
            <View class={cx("items-center justify-center", expandable && "group-hover:opacity-0 group-has-focus-visible:opacity-0")}>{slotMark}</View>
            {expandable ? toggleButton(true) : null}
          </>
        )}
      </View>
    );
    const leadIcon = props.mixed && project
      ? <TimelineProjectIcon project={project} label={namesProject ? null : projectLabel} />
      : workMark("h-3 w-3");
    const lead = expandable ? (
      <View class="relative size-3 shrink-0 items-center justify-center">
        <View class={always ? "opacity-0" : "group-hover:opacity-0 group-has-focus-visible:opacity-0"}>{leadIcon}</View>
        <View class={cx("absolute inset-0 items-center justify-center rounded-sm", !always && "opacity-0 group-hover:opacity-100 group-has-focus-visible:opacity-100")}>
          {toggleButton(false)}
        </View>
      </View>
    ) : leadIcon;

    const refMark = refs.prSummary
      ? space ? { icon: "git-pull-request", color: refs.prColor, label: refs.prLabel ?? refs.prReference, text: refs.prReference, url: refs.prSummary.url } : null
      : refs.primaryIssue
        ? { icon: refs.primaryIssue.icon, color: refs.primaryIssue.color, label: refs.issueItems.map((item) => item.text).join(", "), text: refs.primaryIssue.label, url: refs.primaryIssue.url }
        : null;
    const ref = refMark ? (
      <SidebarRowMarkTooltip
        label={refMark.label ?? ""}
        onPress={refMark.url ? () => refMark.url && props.openTrackerItem?.(refMark.url, project?.path ?? props.group.directory ?? null) : undefined}
        renderTrigger={(bindings) => (
          <View
            {...bindings}
            testID={sub(props.testID, "ref")}
            role="button"
            focusable
            disabled={!refMark.url}
            accessibilityLabel={refMark.label ?? undefined}
            class="shrink-0 flex-row items-center gap-0.5 rounded text-[12px] leading-[17px] text-muted-foreground"
          >
            <TintedIcon name={refMark.icon} color={refMark.color} class="h-3 w-3" />
            {props.detailed && refMark.text ? <Text class="leading-none">{refMark.text}</Text> : null}
          </View>
        )}
      />
    ) : null;
    const tooltipLinks = refs.prSummary ? refs.prLinks : refs.issueItems;
    const hoverButtons = () => (workAction ? 1 : 0) + (shiftArchive() || canNewChat ? 1 : 0) + (always ? 1 : 0);
    const hideOnHover = () => always || hoverButtons() === 0 ? undefined : "group-hover:opacity-0 group-has-focus-visible:opacity-0";
    const titleClass = selected
      ? "text-interactive-selection-foreground"
      : activityState === "unread" || activityState === "permission" || activityState === "form"
        ? "font-semibold text-foreground"
        : activityState === "active" ? "text-foreground" : "text-oc-title-rest";

    const titleNode = renaming() ? (
      <View
        testID={sub(props.testID, "rename")}
        class="min-w-0 flex-1 flex-row items-center gap-1"
        onFocusIn={() => {
          release();
          unbind = keymap.bind("escape", () => renaming.set(false), { forFocus: true, when: "always", overFocused: true });
        }}
        onFocusOut={release}
      >
        <Input
          ref={renameFocus.ref}
          testID={sub(props.testID, "rename-input")}
          onFocus={renameFocus.onFocus}
          onBlur={renameFocus.onBlur}
          autoFocus
          selectTextOnFocus
          value={renameDraft()}
          onChange={({ value }) => renameDraft.set(value)}
          submitBehavior="submit"
          onSubmit={() => void saveRename()}
          placeholder={branch ?? spaceName ?? t("sessions.sidebar.work.rename.placeholder")}
          accessibilityLabel={t("sessions.sidebar.work.rename.aria")}
          class="h-5 min-w-0 flex-1 bg-transparent px-0 text-[13.5px] text-foreground placeholder:text-muted-foreground"
        />
        <View testID={sub(props.testID, "rename-save")} role="button" focusable accessibilityLabel={t("sessions.sidebar.session.rename.save")} onPress={() => void saveRename()} class="shrink-0 text-muted-foreground hover:text-foreground">
          <Icon name="check" class="size-3.5" />
        </View>
        <View testID={sub(props.testID, "rename-cancel")} role="button" focusable accessibilityLabel={t("sessions.sidebar.session.rename.cancel")} onPress={() => renaming.set(false)} class="shrink-0 text-muted-foreground hover:text-foreground">
          <Icon name="close" class="size-3.5" />
        </View>
      </View>
    ) : (
      <>
        {workLead ? (
          <View class="size-3 shrink-0 items-center justify-center" role="image" accessibilityLabel={t("sessions.sidebar.session.leadMark")}>
            <LeadAvatarIcon sessionId={workLead.session.id} avatar={workLead.avatar} class="size-3" />
          </View>
        ) : null}
        <Text testID={sub(props.testID, "label")} class={cx("min-w-0 flex-1 truncate text-[13.5px] leading-[20px]", titleClass)}>{label}</Text>
      </>
    );

    const tooltip = () => (
      <TooltipContent side="right" sideOffset={8} class="max-w-xs" reach={reach} readOpen={touch ? undefined : reach.open}>
        <View class="min-w-44 flex-col gap-1.5 text-[12px] leading-[16px]">
          <Text class="min-w-0 truncate font-medium text-foreground">{title ?? label}</Text>
          {projectLabel ? (
            <View class="min-w-0 flex-row items-center gap-1.5 text-muted-foreground">
              <Icon name="folder" class="h-3 w-3 shrink-0" />
              <Text class="min-w-0 truncate">{projectLabel}</Text>
            </View>
          ) : null}
          {branch && branch !== (title ?? label) ? (
            <View class="min-w-0 flex-row items-center gap-1.5 text-muted-foreground">
              <Icon name="git-branch" class="h-3 w-3 shrink-0" />
              <Text class="min-w-0 truncate">{branch}</Text>
            </View>
          ) : null}
          {spaceName && spaceName !== (title ?? label) ? (
            <View class="min-w-0 flex-row items-center gap-1.5 text-muted-foreground">
              <Icon name="instance" class="h-3 w-3 shrink-0" />
              <Text class="min-w-0 truncate">{spaceName}</Text>
            </View>
          ) : null}
          {machineLocation ? (
            <View class="min-w-0 flex-row items-center gap-1.5 text-muted-foreground">
              <Icon name="server" class="h-3 w-3 shrink-0" />
              <Text class="min-w-0 truncate">{machineLocation.name}</Text>
            </View>
          ) : null}
          {machineLocation ? <MachineStatusLines nodeId={machineLocation.nodeId} /> : null}
          {tooltipLinks.length > 0 ? <SidebarRefLinks items={tooltipLinks} directory={project?.path ?? props.group.directory ?? null} /> : null}
          {guestMarks.length > 0 ? <GuestRowMarkLines marks={guestMarks} /> : null}
          {space ? <SpaceStatusLines spaceId={space.id} /> : null}
        </View>
      </TooltipContent>
    );

    return (
      <>
        <View class={cx("w-full min-w-0 flex-1 flex-row items-center gap-1.5", props.detailed && "h-5")}>
          {props.detailed ? null : slot}
          {!props.detailed && markedMachine && expandable && always ? <View class="size-3.5 shrink-0 items-center justify-center">{machineMark("h-3.5 w-3.5")}</View> : null}
          {!props.detailed && markedMachine ? <View class="size-3.5 shrink-0 items-center justify-center">{workMark("h-3.5 w-3.5")}</View> : null}
          <TooltipView
            ref={(node) => { openButton = node; pressFocus.ref(node); }}
            testID={sub(props.testID, "open")}
            role="button"
            focusable
            accessibilityLabel={t("sessions.sidebar.work.openAria", { label })}
            onPress={(event) => {
              openWork(event.modifiers.alt === true);
              if (event.clickCount === 2) startRename();
            }}
            onMouseEnter={hover(true)}
            onMouseLeave={hover(false)}
            onPressDown={pressFocus.onPressDown}
            onFocus={() => { reach.focus.onFocus(); pressFocus.onFocus(); }}
            onBlur={() => { reach.focus.onBlur(); pressFocus.onBlur(); }}
            onTouchStartCapture={(event) => {
              pressedAt = touch ? null : { x: event.pageX, y: event.pageY };
              reach.hide();
            }}
            tooltip={tooltip()}
            class="relative h-5 min-w-0 flex-1 flex-row items-center gap-1"
          >
            {titleNode}
            <View class={cx("ms-auto shrink-0 flex-row items-center gap-1", renaming() && "hidden", always ? (workAction ? "pe-20" : "pe-14") : hideOnHover())}>
              {props.group.worktree?.worktreeStatus === "missing" ? (
                <View class="items-center text-status-warning" accessibilityLabel={t("sessions.sidebar.group.worktreeMissing")}>
                  <Icon name="alert" class="h-3 w-3" />
                </View>
              ) : null}
              {space ? <SpaceStatusMark spaceId={space.id} /> : null}
              {machineLocation ? <MachineStatusMark nodeId={machineLocation.nodeId} /> : null}
              {pinnedMark}
              {props.detailed ? null : ref}
              {props.detailed ? null : marks}
              {props.group.directory ? <DirectoryActionIndicator directory={props.group.directory} /> : null}
              {stateMark ? <View>{stateMark}</View> : null}
              {durationSessionId ? <SessionActivityDuration sessionId={durationSessionId} running={Boolean(runningSessionId)} className="text-[12px] leading-[17px]" /> : null}
            </View>
          </TooltipView>
        </View>
        {props.detailed ? (
          <View class="h-4 w-full min-w-0 flex-row items-center gap-1">
            {markedMachine ? (
              <SidebarRowMarkTooltip
                label={t("sessions.sidebar.group.machineNamed", { machine: markedMachine.name })}
                renderTrigger={(bindings) => <View {...bindings} class="size-3 shrink-0 items-center justify-center">{machineMark("h-3 w-3")}</View>}
              />
            ) : null}
            {lead}
            {namesProject ? <TimelineProjectName project={project} fallback={projectLabel} separated={false} /> : null}
            {props.mixed && project && space ? workMark("h-3 w-3") : null}
            {props.mixed && project && !space && lineName && lineName === branch ? workMark("h-3 w-3") : null}
            {lineName ? <Text class="min-w-0 truncate text-[12px] leading-[17px] text-muted-foreground">{lineName}</Text> : null}
            <View class="ms-auto shrink-0 flex-row items-center gap-1">{ref}{marks}</View>
          </View>
        ) : null}
      </>
    );
  };

  return (
    <If when={work()}>{(current) => (
      <ContextMenu
        disabled={renaming()}
        triggerFocusable={false}
        onPointerOpen={focusPressed}
        onOpenChange={menuChanged}
        triggerTestID={props.testID}
        triggerClass={cx("my-0.5", current().worktreeRemoving && "opacity-60")}
        popupClass="min-w-[180px]"
        trigger={
          <View
            testID={sub(props.testID, "box")}
            style={{ paddingStart: px(props.detailed ? sessionDetailedRowPaddingLeft(props.depth) : sessionTreeRowPaddingLeft(props.depth)) }}
            role="none"
            focusable={false}
            onPress={(event) => openWork(event.modifiers.alt === true)}
            class={cx(
              "group relative cursor-pointer rounded-md pe-2.5",
              props.detailed ? "flex-col gap-px py-1.5" : "flex-row items-center gap-1.5 py-[5px]",
              current().selected ? "bg-oc-selected" : "hover:bg-interactive-hover/60",
            )}
          >
            {content(current)}
            {actions(current)}
          </View>
        }
      >
        {menuItems(current, CONTEXT_SLOTS, sub(props.testID, "context"))}
      </ContextMenu>
    )}</If>
  );
}
