import { Image, Text, View } from "nsh";
import type { JSX } from "nsh";

import type { MobileSidebarActions } from "@/apps/mobileSidebar/mobileSidebarState";
import type { MobileTreeGeometry } from "@/apps/mobileSidebar/mobileSidebarGeometry";
import type { SessionSidebarRow } from "@/components/session/sidebar/sessionSidebarRowModel";
import type { useRunWork } from "@/components/session/sidebar/sessions/useRunWork";
import type { useSessionDraftRow } from "@/components/session/sidebar/works/useSessionDraftRow";
import type { useWorktreeWork } from "@/components/session/sidebar/works/useWorktreeWork";
import { formatDirectoryName } from "@/lib/utils";

import { t } from "../lib/i18n";
import { ArrowsMerge } from "./arrows-merge";
import { cx } from "./class-names";
import { CollapsedActivityIndicator } from "./collapsed-activity-indicator";
import { ContextMenuItem } from "./context-menu";
import { DirectoryActionIndicator } from "./directory-action-indicator";
import { MenuAvailability } from "./dropdown-menu/menu-availability";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { icons } from "./icons";
import { LeadAvatarIcon } from "./lead-avatar-icon";
import { MachineStatusMark } from "./machine-status";
import type { MachineStatusMarkProps } from "./machine-status";
import { MobileGuestMarks } from "./mobile-guest-marks";
import type { MobileGuestMarksProps } from "./mobile-guest-marks";
import { MobileProjectIcon } from "./mobile-project-icon";
import type { MobileProjectIconProps } from "./mobile-project-icon";
import { MobileRowMenu } from "./mobile-row-menu";
import { MOBILE_ACTIVE_ROW_CLASS, MOBILE_ACTIVE_TITLE_CLASS, MobileRowChevron, MobileSlotChevron, MobileSwipeAction, MobileTwoLineLayout } from "./mobile-row-parts";
import { MobileRunProviderLogos } from "./mobile-run-provider-logos";
import type { MobileRunProviderLogosProps } from "./mobile-run-provider-logos";
import { MobileSessionRenameForm } from "./mobile-session-rename-form";
import { MobileSwipeActionsRow, ROW_ACTION_SLOT_WIDTH } from "./mobile-session-swipe";
import { SessionActivityDuration } from "./session-activity-duration";
import { TimelineProjectName, type TimelineRowProject } from "./session-timeline-row-body";
import { SpaceStatusMark } from "./space-status";
import type { SpaceStatusMarkProps } from "./space-status";
import { Spinner } from "./spinner";
import { TakeOverWorktreeItem } from "./take-over-worktree-item";
import type { TakeOverWorktreeItemProps } from "./take-over-worktree-item";

type WorktreeWork = Pick<ReturnType<typeof useWorktreeWork>,
  "worktree" | "space" | "spaceName" | "machineLocation" | "project" | "directory" | "label" | "secondName"
  | "branch" | "title" | "inWork" | "selected" | "finishing" | "worktreeRemoving" | "activityState" | "lead"
  | "durationSessionId" | "runningSessionId" | "pinned" | "workAction" | "canRename" | "canPin"
  | "canArchive" | "canDeleteWorktree" | "unavailable" | "canMarkUnread" | "hasUnread" | "toggleRead"
  | "toggleWork" | "saveTitle" | "open" | "finish">;
type RunWork = ReturnType<typeof useRunWork>;
type DraftWork = ReturnType<typeof useSessionDraftRow>;

type SharedProps = {
  geometry: MobileTreeGeometry;
  revealed?: boolean;
  renaming?: boolean;
  onRevealedChange?: (key: string, revealed: boolean) => void;
  onStartRename?: (key: string) => void;
  onStopRename?: () => void;
  mixedProject?: TimelineRowProject | null;
  projectIcon?: Omit<MobileProjectIconProps, "project" | "size">;
  showProjectName?: boolean;
  testID?: string;
};

export type MobileWorktreeRowProps = SharedProps & {
  row: Extract<SessionSidebarRow, { kind: "group-header" }>;
  onToggle: (groupKey: string) => void;
  work?: WorktreeWork;
  guestMarks?: Omit<MobileGuestMarksProps, "onOpenRow">;
  refMark?: { icon: IconName; color?: string | null; text?: string | null } | null;
  branchColor?: string | null;
  inPinnedZone?: boolean;
  duration?: { startedAt?: number; settledMs?: number };
  shownLeadAvatar?: NonNullable<WorktreeWork["lead"]>["avatar"];
  onPinWork?: () => void;
  onLeadAppearance?: () => void;
  onOpenSpaceActions?: (id: string) => void;
  requestWorktreeDelete?: MobileSidebarActions["requestWorktreeDelete"];
  takeOver?: Omit<TakeOverWorktreeItemProps, "path" | "Item" | "iconClassName">;
  spaceStatus?: Omit<SpaceStatusMarkProps, "spaceId">;
  machineStatus?: MachineStatusMarkProps["mark"];
};

export type MobileRunRowProps = SharedProps & {
  row: Extract<SessionSidebarRow, { kind: "run" }>;
  toggleParent: (key: string) => void;
  work?: RunWork;
  activityState?: WorktreeWork["activityState"];
  providerLogos?: MobileRunProviderLogosProps["providerLogos"];
};

export type MobileDraftRowProps = SharedProps & {
  row: Extract<SessionSidebarRow, { kind: "draft" }>;
  work?: DraftWork;
  branch?: string | null;
};

const TITLE = "min-w-0 flex-1 truncate text-start text-[16px] leading-[23px]";
const REST_TITLE = "text-oc-title-rest";
const MICRO = "text-[16px] leading-[23px]";
const ROW = "relative w-full flex-row items-center bg-background transition-colors";

function slotID(testID: string | undefined, part: string) {
  return testID ? `${testID}-${part}` : undefined;
}

function MobileSlotMark(props: { slotLeft: number; children: JSX.Element }) {
  return <View class="pointer-events-none absolute inset-y-0 z-10 w-3.5 items-center justify-center" style={{ start: props.slotLeft }}>{props.children}</View>;
}

function RowButton(props: { label: string; indent: number; onPress: () => void; testID?: string; children: JSX.Element }) {
  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={props.label}
      focusable
      onPress={props.onPress}
      class="h-9 min-w-0 flex-1 flex-row items-center gap-2.5 pe-3.5 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      style={{ paddingStart: props.indent }}
    >
      {props.children}
    </View>
  );
}

function ProjectMarks(props: SharedProps) {
  return (
    <>
      {props.mixedProject && <MobileProjectIcon {...props.projectIcon} project={props.mixedProject} size="xs" />}
      {props.mixedProject && props.showProjectName && <TimelineProjectName project={props.mixedProject} directoryName={props.mixedProject.path ? formatDirectoryName(props.mixedProject.path, null) : null} separated={false} />}
    </>
  );
}

type RowAction = { id: string; icon: IconName; label: string; onClick: () => void; disabled?: boolean; tone?: "success" | "destructive"; glyph?: JSX.Element };

function SwipeActions(props: { actions: readonly RowAction[]; revealed: boolean; testID?: string }) {
  return <Each of={props.actions} key={(action) => action.id}>
    {(action) => <MobileSwipeAction {...action()} revealed={props.revealed} testID={slotID(props.testID, `swipe-${action().id}`)} />}
  </Each>;
}

function MenuAction(props: { action: RowAction; testID?: string }) {
  return <ContextMenuItem
    testID={props.testID}
    icon={props.action.icon}
    label={props.action.label}
    disabled={props.action.disabled}
    variant={props.action.tone === "destructive" ? "destructive" : undefined}
    onSelect={props.action.onClick}
  />;
}

const TakeOverMenuItem = (props: { className?: string; onClick?: () => void; children?: JSX.Element }) => (
  <ContextMenuItem class={props.className} onSelect={props.onClick}>{props.children}</ContextMenuItem>
);

const workLabel = (inWork: boolean) => t(inWork ? "sessions.sidebar.session.work.markDone" : "sessions.sidebar.session.work.track");

export function MobileWorktreeRow(props: MobileWorktreeRowProps) {
  const setRevealed = (next: boolean) => props.onRevealedChange?.(props.row.key, next);
  const select = () => props.revealed ? setRevealed(false) : props.work?.open();
  const startRename = () => props.onStartRename?.(props.row.key);
  const stopRename = () => props.onStopRename?.();
  const after = (run: () => void) => () => { setRevealed(false); run(); };

  return () => {
    const { row, geometry, work } = props;
    const id = (part: string) => slotID(props.testID, part);
    const revealed = props.revealed === true;
    const label = work?.label ?? row.group.label;
    const space = work?.space ?? row.group.space;
    const machine = work?.machineLocation ?? row.group.machine;
    const worktree = work?.worktree ?? row.group.worktree;
    const selected = work?.selected === true;
    const activity = work?.activityState;
    const openLabel = t("sessions.sidebar.work.openAria", { label });
    const chevron = row.empty ? null : <MobileRowChevron
      testID={id("expand")} kind="work" label={label} expanded={!row.collapsed}
      onToggle={() => props.onToggle(row.groupKey)}
    />;
    const machineMark = machine && !row.underMachine ? <View role="image" accessibilityLabel={t("sessions.sidebar.group.machineNamed", { machine: machine.name })}>
      <Icon name="server" class="size-3.5 text-muted-foreground" />
    </View> : null;
    const branchMark = <View
      role="image"
      accessibilityLabel={t(space ? "sessions.sidebar.group.space" : "sessions.sidebar.work.worktreeMark")}
      class="shrink-0 text-muted-foreground"
    >
      <Image src={icons[space ? "instance" : "git-branch"]} class="size-3.5 tint-current" style={{ tintColor: !space ? props.branchColor ?? undefined : undefined }} />
    </View>;
    const title = <Text testID={id("title")} class={cx(TITLE, selected ? MOBILE_ACTIVE_TITLE_CLASS : REST_TITLE,
      !selected && (activity === "unread" || activity === "permission" || activity === "form") && "font-semibold text-foreground",
      !selected && activity === "active" && "text-foreground",
    )}>{label}</Text>;
    const lead = work?.lead ? <LeadAvatarIcon
      sessionId={work.lead.session.id} avatar={work.lead.avatar} className="-me-1 size-3 shrink-0"
      shownLeadAvatar={props.shownLeadAvatar}
      role="img" aria-hidden={false} aria-label={t("sessions.sidebar.session.leadMark")}
    /> : null;
    const placeStatus = worktree?.worktreeStatus === "missing" ? (
      <View role="image" accessibilityLabel={t("sessions.sidebar.group.worktreeMissing")}><Icon name="alert" class="size-3 text-status-warning" /></View>
    ) : space ? <SpaceStatusMark {...props.spaceStatus} spaceId={space.id} /> : machine ? <MachineStatusMark nodeId={machine.nodeId} mark={props.machineStatus} /> : null;
    const pin = work?.pinned && !props.inPinnedZone ? (
      <View role="image" accessibilityLabel={t("sessions.sidebar.session.status.pinned")}><Icon name="pushpin" class="size-3 text-muted-foreground" /></View>
    ) : null;
    const directoryMark = row.group.directory ? <DirectoryActionIndicator directory={row.group.directory} /> : null;
    const state = work?.worktreeRemoving || work?.finishing ? <Spinner class="size-3" /> : activity ? <CollapsedActivityIndicator state={activity} /> : null;
    const duration = work?.durationSessionId ? <SessionActivityDuration
      sessionId={work.durationSessionId} running={Boolean(work.runningSessionId)} className={cx("shrink-0", MICRO)}
      {...props.duration}
    /> : null;
    const marks = props.guestMarks ? <MobileGuestMarks {...props.guestMarks} onOpenRow={() => props.work?.open()} /> : null;
    const refMark = props.refMark;
    const ref = refMark ? (
      <View class={cx("shrink-0 flex-row items-center gap-0.5 text-muted-foreground", MICRO)}>
        <Image src={icons[refMark.icon]} class="size-3 tint-current" style={{ tintColor: refMark.color ?? undefined }} />
        {row.detailed && refMark.text && <Text class="leading-none tabular-nums">{refMark.text}</Text>}
      </View>
    ) : null;
    const rename = (indent: number, className?: string) => <MobileSessionRenameForm
      testID={id("rename")} initialTitle={work?.title ?? ""} indent={indent} className={className}
      placeholder={work?.branch ?? work?.spaceName ?? t("sessions.sidebar.work.rename.placeholder")}
      onCancel={stopRename} onSubmit={(next: string) => { stopRename(); void props.work?.saveTitle(next); }}
    />;
    const swipe: RowAction[] = [];
    const menu: RowAction[] = [];
    if (work?.canMarkUnread) menu.push({
      id: "read", icon: work.hasUnread ? "chat-check" : "checkbox-circle",
      label: t(work.hasUnread ? "sessions.sidebar.session.menu.markRead" : "sessions.sidebar.session.menu.markUnread"), onClick: work.toggleRead,
    });
    if (work?.workAction) {
      const action: RowAction = {
        id: "work", icon: work.inWork ? "check" : "eye", label: workLabel(work.inWork),
        disabled: work.finishing || work.worktreeRemoving, onClick: work.toggleWork,
      };
      menu.push(action);
      swipe.push({ ...action, tone: work.inWork ? "success" : undefined, onClick: after(action.onClick) });
    }
    const takeOverAt = menu.length;
    if (work?.canRename) {
      const action: RowAction = { id: "rename", icon: "edit", label: t("sessions.sidebar.work.menu.rename"), onClick: startRename };
      menu.push(action);
      swipe.push(action);
    }
    if (space) swipe.push({
      id: "space", icon: "more", label: t("spaces.actions.menuAria", { label }), onClick: after(() => props.onOpenSpaceActions?.(space.id)),
    });
    if (work?.canPin) {
      const action: RowAction = {
        id: "pin", icon: work.pinned ? "unpin" : "pushpin", label: t(work.pinned ? "sessions.sidebar.work.menu.unpin" : "sessions.sidebar.work.menu.pin"),
        onClick: () => props.onPinWork?.(),
      };
      menu.push(action);
      swipe.push({ ...action, onClick: after(action.onClick) });
    }
    if (work?.canArchive) {
      const action: RowAction = {
        id: "archive", icon: "archive", label: t("sessions.sidebar.work.menu.archive"), disabled: work.finishing, onClick: () => { void work.finish(true); },
      };
      menu.push(action);
      swipe.push({ ...action, onClick: after(action.onClick) });
    }
    if (work?.canDeleteWorktree && worktree) {
      const action: RowAction = {
        id: "delete", icon: "delete-bin", label: t("sessions.sidebar.group.actions.deleteWorktree"),
        onClick: () => { if (work.project) props.requestWorktreeDelete?.({ id: work.project.id, path: worktree.projectDirectory }, worktree); },
      };
      if (work.project) menu.push(action);
      swipe.push({ ...action, tone: "destructive", onClick: after(action.onClick) });
    }
    const menuItem = (action: RowAction) => <MenuAction action={action} testID={id(`menu-${action.id}`)} />;
    const actions = (
      <MenuAvailability reason={work?.unavailable ?? null}>
        {menu.slice(0, takeOverAt).map(menuItem)}
        {worktree && <TakeOverWorktreeItem {...props.takeOver} path={work?.directory ?? null} Item={TakeOverMenuItem} iconClassName="me-1 size-4" />}
        {menu.slice(takeOverAt).filter(({ id }) => id !== "archive" && id !== "delete").map(menuItem)}
        {work?.lead && <ContextMenuItem testID={id("menu-lead")} onSelect={() => props.onLeadAppearance?.()}>
          <LeadAvatarIcon sessionId={work.lead.session.id} avatar={work.lead.avatar} shownLeadAvatar={props.shownLeadAvatar} className="me-1 size-4" />
          <Text>{t("sessions.sidebar.session.menu.leadAppearance")}</Text>
        </ContextMenuItem>}
        {menu.filter(({ id }) => id === "archive" || id === "delete").map(menuItem)}
      </MenuAvailability>
    );
    return (
      <MobileRowMenu testID={id("menu")} disabled={revealed || props.renaming || work?.worktreeRemoving} menu={actions}>
        <MobileSwipeActionsRow
          testID={props.testID} revealed={revealed} onRevealedChange={setRevealed}
          actionsWidth={work?.unavailable ? 0 : swipe.length * ROW_ACTION_SLOT_WIDTH} dataActiveSession={selected}
          contentClassName={cx(ROW, selected && MOBILE_ACTIVE_ROW_CLASS, work?.worktreeRemoving && "opacity-60")}
          actions={<SwipeActions testID={props.testID} actions={work?.unavailable ? [] : swipe} revealed={revealed} />}
        >
          {row.detailed ? (
            <MobileTwoLineLayout
              testID={id("open")} indent={geometry.detailedLeft(row.depth)} onSelect={props.renaming ? undefined : select}
              ariaLabel={openLabel} chevron={chevron}
              firstLine={props.renaming ? rename(0, "h-[1lh] pe-0 text-[13.5px]") : <>{lead}{title}{placeStatus}{pin}{directoryMark}{state}{duration}</>}
              secondLine={<>
                {machineMark}<ProjectMarks {...props} />{branchMark}
                {work?.secondName && !(props.mixedProject && props.showProjectName && work.secondName === work.title)
                  && <Text class={cx("min-w-0 shrink truncate", MICRO)}>{work.secondName}</Text>}
                <View class="ms-auto shrink-0 flex-row items-center gap-1.5">{ref}{marks}</View>
              </>}
            />
          ) : <>
            {chevron ? <MobileSlotChevron slotLeft={geometry.slotLeft(row.depth)}>{chevron}</MobileSlotChevron>
              : <MobileSlotMark slotLeft={geometry.slotLeft(row.depth)}>{machineMark ?? branchMark}</MobileSlotMark>}
            {props.renaming ? rename(geometry.textLeft(row.depth)) : (
              <RowButton testID={id("open")} label={openLabel} indent={geometry.textLeft(row.depth)} onPress={select}>
                {chevron ? machineMark : null}{machineMark ? branchMark : null}{lead}{title}{placeStatus}{pin}{ref}{marks}{directoryMark}{state}{duration}
              </RowButton>
            )}
          </>}
        </MobileSwipeActionsRow>
      </MobileRowMenu>
    );
  };
}

export function MobileRunRow(props: MobileRunRowProps) {
  const setRevealed = (next: boolean) => props.onRevealedChange?.(props.row.key, next);
  const select = () => props.revealed ? setRevealed(false) : props.work?.open();
  const startRename = () => props.onStartRename?.(props.row.key);
  const stopRename = () => props.onStopRename?.();
  const after = (run: () => void) => () => { setRevealed(false); run(); };
  return () => {
    const { row, geometry, work } = props;
    const id = (part: string) => slotID(props.testID, part);
    const revealed = props.revealed === true;
    const { run } = row;
    const mark = <ArrowsMerge class="size-3.5 shrink-0 text-muted-foreground" />;
    const activity = props.activityState ? <CollapsedActivityIndicator state={props.activityState} /> : null;
    const chevron = row.laneNodes.length ? <MobileRowChevron
      testID={id("expand")} kind="run" label={run.title} expanded={row.expanded} onToggle={() => props.toggleParent(row.expansionKey)}
    /> : null;
    const title = <Text testID={id("title")} class={cx(TITLE, work?.isActive ? MOBILE_ACTIVE_TITLE_CLASS : REST_TITLE)}>{run.title}</Text>;
    const rename = (indent: number, className?: string) => <MobileSessionRenameForm
      testID={id("rename")} initialTitle={run.title} indent={indent} className={className}
      onSubmit={(next: string) => { stopRename(); void props.work?.rename(next); }} onCancel={stopRename}
    />;
    const ariaLabel = t("sessions.sidebar.run.openOverviewAria", { title: run.title });
    const actions: RowAction[] = [];
    if (work?.sessionWorkEnabled) actions.push({
      id: "work", icon: work.inWork ? "check" : "eye", tone: work.inWork ? "success" : undefined,
      label: workLabel(work.inWork), disabled: work.busy, onClick: after(() => { void work.toggleWork(); }),
    });
    actions.push(
      { id: "overview", icon: "git-merge", glyph: <ArrowsMerge class="size-[18px]" />, label: t("sessions.sidebar.run.menu.openOverview"), onClick: after(() => props.work?.openOverview()) },
      { id: "rename", icon: "edit", label: t("multirun.overview.rename.aria"), onClick: startRename },
      { id: "archive", icon: "archive", label: t("multirun.overview.archive.action"), disabled: work?.busy, onClick: after(() => { void props.work?.archive(); }) },
    );
    const providerLogos = <MobileRunProviderLogos providerIDs={run.providerIDs} providerLogos={props.providerLogos} />;
    const laneCount = run.lanes.length;
    return <MobileSwipeActionsRow
      testID={props.testID} actionsWidth={actions.length * ROW_ACTION_SLOT_WIDTH} revealed={revealed}
      onRevealedChange={setRevealed} dataActiveSession={work?.isActive}
      contentClassName={cx(ROW, work?.isActive && MOBILE_ACTIVE_ROW_CLASS)}
      actions={<SwipeActions actions={actions} testID={props.testID} revealed={revealed} />}
    >
      {row.detailed ? (
        <MobileTwoLineLayout
          testID={id("open")} indent={geometry.detailedLeft(row.depth)} onSelect={props.renaming ? undefined : select} ariaLabel={ariaLabel}
          chevron={chevron} firstLine={props.renaming ? rename(0, "h-[1lh] pe-0 text-[13.5px]") : <>{title}{activity}</>}
          secondLine={<>
            <ProjectMarks {...props} />{mark}
            <Text class={cx("min-w-0 flex-auto truncate", MICRO)}>
              {t(laneCount === 1 ? "sessions.sidebar.run.laneCountSingle" : "sessions.sidebar.run.laneCountPlural", { count: laneCount })}
            </Text>
            {providerLogos}
          </>}
        />
      ) : <>
        {chevron ? <MobileSlotChevron slotLeft={geometry.slotLeft(row.depth)}>{chevron}</MobileSlotChevron>
          : <MobileSlotMark slotLeft={geometry.slotLeft(row.depth)}>{mark}</MobileSlotMark>}
        {props.renaming ? rename(geometry.textLeft(row.depth)) : (
          <RowButton testID={id("open")} label={ariaLabel} indent={geometry.textLeft(row.depth)} onPress={select}>
            {title}{providerLogos}{activity}
          </RowButton>
        )}
      </>}
    </MobileSwipeActionsRow>;
  };
}

export function MobileDraftRow(props: MobileDraftRowProps) {
  const setRevealed = (next: boolean) => props.onRevealedChange?.(props.row.key, next);
  const select = () => props.revealed ? setRevealed(false) : props.work?.open();
  return () => {
    const { row, geometry, work } = props;
    const id = (part: string) => slotID(props.testID, part);
    const pen = <Icon name="edit" class="size-3 text-muted-foreground" />;
    const firstLine = work?.firstLine ?? row.draft.text.split(/\r?\n/).find((line) => line.trim())?.trim() ?? "";
    const attachmentCount = work?.attachmentCount ?? row.draft.attachments.length;
    const attachment = firstLine && attachmentCount > 0 ? <Icon testID={id("attachment")} name="attachment-2" class="size-3 text-muted-foreground" /> : null;
    const detailed = row.detailed && Boolean(props.mixedProject || props.branch || attachment);
    const label = work?.label ?? (firstLine || t(attachmentCount === 1 ? "sessions.sidebar.draft.attachmentsSingle" : "sessions.sidebar.draft.attachmentsPlural", { count: attachmentCount }));
    const ariaLabel = t("sessions.sidebar.draft.openAria", { label });
    const title = <Text testID={id("title")} class={cx(TITLE, "italic", work?.selected ? MOBILE_ACTIVE_TITLE_CLASS : REST_TITLE)}>{label}</Text>;
    return <MobileSwipeActionsRow
      testID={props.testID} actionsWidth={ROW_ACTION_SLOT_WIDTH} revealed={props.revealed === true}
      onRevealedChange={setRevealed} dataActiveSession={work?.selected} contentClassName={cx(ROW, work?.selected && MOBILE_ACTIVE_ROW_CLASS)}
      actions={<MobileSwipeAction
        testID={id("swipe-discard")} icon="close" tone="destructive" label={t("sessions.sidebar.draft.discard")}
        revealed={props.revealed === true} onClick={() => { setRevealed(false); props.work?.discard(); }}
      />}
    >
      {detailed ? <MobileTwoLineLayout
        testID={id("open")} indent={geometry.detailedLeft(row.depth)} onSelect={select} ariaLabel={ariaLabel} chevron={null} firstLine={title}
        secondLine={<>
          <ProjectMarks {...props} />{pen}
          {props.branch && <Text class={cx("min-w-0 shrink truncate", MICRO)}>{props.branch}</Text>}
          {attachment && <View class="ms-auto shrink-0 flex-row items-center">{attachment}</View>}
        </>}
      /> : <>
        <MobileSlotMark slotLeft={geometry.slotLeft(row.depth)}>{pen}</MobileSlotMark>
        <RowButton testID={id("open")} label={ariaLabel} indent={geometry.textLeft(row.depth)} onPress={select}>{title}{attachment}</RowButton>
      </>}
    </MobileSwipeActionsRow>;
  };
}
