import { Text, View, computed } from "nsh";
import type { JSX } from "nsh";

import { canSessionBeUnread, isSessionUnread } from "@/sync/session-unread";
import type { PendingRequests } from "@/apps/usePendingRequests";
import { mobileSessionTitleClass } from "@/apps/mobileSessionTitle";
import type { MobileTreeGeometry } from "@/apps/mobileSidebar/mobileSidebarGeometry";
import type { SessionSidebarRow } from "@/components/session/sidebar/sessionSidebarRowModel";
import type { SessionRefLine } from "@/components/session/sidebar/sessions/useSessionRefLines";
import type { useSessionRowGuestMarks } from "@/components/session/sidebar/sessions/useRowGuestMarks";
import type { useSessionAiRenameAction } from "@/components/session/useSessionAiRenameAction";
import { rowPlaceIcon } from "@/components/session/sidebar/sessions/rowPlace";
import type { GuestActionEntry } from "@/lib/guests/actions";
import type { Session } from "@/lib/opencode/model";
import { normalizePath } from "@/apps/mobilePaths";
import { getSessionGoal } from "@/lib/sessionGoalMetadata";
import { getLeadAvatar } from "@/lib/sessionLead";
import { isOperatorChildSession } from "@/lib/sessionOperatorChild";
import { isDoneSuggested } from "@/lib/sessionWorkMetadata";
import type { BlockingRequestKind } from "@/sync/session-request-hooks";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { isChatCoveredByPage, useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { direction, t } from "../lib/i18n";
import { cx } from "./class-names";
import { ContextMenuItem, ContextMenuSeparator } from "./context-menu";
import { GuestIcon } from "./guest-rail-icon";
import { Icon, type IconName } from "./icon";
import { icons } from "./icons";
import { LeadAvatarIcon } from "./lead-avatar-icon";
import { MenuAvailability } from "./dropdown-menu/menu-availability";
import { MobileGuestMarks } from "./mobile-guest-marks";
import { MobileProjectIcon } from "./mobile-project-icon";
import { MobileRowMenu } from "./mobile-row-menu";
import { MOBILE_ACTIVE_ROW_CLASS, MobileRowChevron, MobileSlotChevron, MobileTwoLineLayout } from "./mobile-row-parts";
import { MobileSessionRenameForm } from "./mobile-session-rename-form";
import { MobileSessionGoalGlyph, MobileSessionPendingBadgeButtons, MobileSessionPendingBadges } from "./mobile-session-state-badges";
import { MobileSessionRowActions, MobileSwipeActionsRow, ROW_ACTION_SLOT_WIDTH, ROW_ACTIONS_WIDTH } from "./mobile-session-swipe";
import { useHasSessionTurnDuration } from "@/sync/session-turn-duration";
import { useHook } from "../state/hooks/use-hook";
import { PLAIN_SELECTED_LOOK, themeRowStyle, themeRowText, useSelectedLook, type RowActivity } from "./selected-row-look";
import { SessionActivityDuration } from "./session-activity-duration";
import { SessionActivityIndicator } from "./session-activity-indicator";
import { SessionReadMenuItem } from "./session-read-menu-item";
import { copySessionLink, toggleSessionMenuRead } from "./session-menu-actions";
import { TimelineProjectName } from "./session-timeline-row-body";
import { toast } from "./toast";
import { TrackBlockedByPinItem } from "./track-blocked-by-pin-item";

const MENU_ICON = "me-1 size-4";

type SessionRowModel = Extract<SessionSidebarRow, { kind: "session" }>;
type SessionTurnActivity = "running" | "workflow" | "subagent" | "shell" | "image" | "pullRequest" | "extensionWait";
type AiRename = ReturnType<typeof useSessionAiRenameAction>;
type GuestMarks = ReturnType<typeof useSessionRowGuestMarks>;
type SubtreeAction = "archive" | "delete";

export type MobileRowSwipe = { revealed: boolean; armed: boolean; renaming: boolean };
export type MobileRowStore = {
  setRevealed: (key: string, revealed: boolean) => void;
  arm: (key: string | null) => void;
  startRename: (key: string) => void;
  stopRename: () => void;
};
export type MobileSessionActions = {
  openMobileSession: (sessionId: string, directory: string | null, projectId: string | null, close: () => void) => void;
  selectMobileSession: (session: Session, projectId: string | null, close: () => void) => void;
  renameMobileSession: (sessionId: string, title: string) => Promise<void>;
  runMobileSubtreeAction: (action: SubtreeAction, session: Session) => Promise<void>;
  toggleMobileSessionPin: (session: Session, pinned: boolean) => void;
  toggleMobileSessionWork: (session: Session, sessionsInWork: readonly Session[]) => Promise<void>;
};
export type MobileLeadActions = {
  setSessionLead: (sessionId: string, directory: string | null, lead: boolean) => Promise<void>;
  handSessionToLead: (sessionId: string, leadId: string) => Promise<void>;
  takeOverSession: (sessionId: string, directory: string | null) => Promise<void>;
  openLeadAppearance: (session: Session) => void;
};

export type MobileSessionRowProps = {
  row: SessionRowModel;
  geometry: MobileTreeGeometry;
  toggleParent: (key: string) => void;
  close?: () => void;
  swipe?: MobileRowSwipe;
  rowStore?: MobileRowStore;
  sessionDirectory?: string;
  machineActionUnavailable?: string | null;
  aiRename?: AiRename;
  unread?: boolean;
  markedUnread?: boolean;
  turnActivity?: SessionTurnActivity | null;
  hasTurnDuration?: boolean;
  pinnedInWork?: boolean;
  pendingRequests?: PendingRequests;
  openPendingRequest?: (kind: BlockingRequestKind) => void;
  showsOpenHiddenSession?: boolean;
  pinned?: boolean;
  sessionsInWork?: readonly Session[];
  isChatDirectory?: boolean;
  detailedContext?: boolean;
  inPinnedZone?: boolean;
  expansionKey?: string;
  zoneProjectNames?: boolean;
  projectDirectoryName?: string | null;
  branch?: string | null;
  refLines?: readonly SessionRefLine[];
  guestMarks?: GuestMarks;
  phonePanelGuestIds?: ReadonlySet<string>;
  openGuestMarkSurface?: Parameters<typeof MobileGuestMarks>[0]["openGuestSurface"];
  guestActions?: readonly GuestActionEntry[];
  runGuestAction?: (entry: GuestActionEntry) => void;
  folderGoneLabel?: string | null;
  projectLeads?: readonly Session[];
  sessionActions?: MobileSessionActions;
  leadActions?: MobileLeadActions;
  testID?: string;
};

const PINNED_ZONE_KEY = "activity:pinned";

const sessionDirectoryOf = (session: Session): string => {
  const withProject: Session & { project?: { worktree?: string | null } | null } = session;
  return normalizePath(session.directory ?? withProject.project?.worktree ?? null);
};

const NO_PENDING: PendingRequests = { hasPermission: false, hasForm: false };
const NO_SWIPE: MobileRowSwipe = { revealed: false, armed: false, renaming: false };
const META = "text-[16px] leading-[23px]";
const isIconName = (name: string): name is IconName => Object.hasOwn(icons, name);
const tintClass = (color: string | null | undefined): string => {
  if (!color) return "text-muted-foreground";
  const token = /^var\(--([\w-]+)\)$/.exec(color)?.[1];
  return token ? `text-${token}` : `text-[${color}]`;
};
const LABEL = "text-[16px] leading-[23px]";

function SpaceIcon() {
  const name = rowPlaceIcon("space");
  return isIconName(name) ? <Icon name={name} class="size-3.5 shrink-0" /> : null;
}

function HandToLeadItems(props: { session: Session; leads: readonly Session[]; lead?: MobileLeadActions }) {
  return (
    <>
      <Each of={props.leads} key={(lead) => lead.id}>
        {(lead) => (
          <ContextMenuItem
            onSelect={() => {
              void props.lead?.handSessionToLead(props.session.id, lead().id).catch(() => toast.error(t("sessions.sidebar.session.handToLead.failed")));
            }}
          >
            <If when={getLeadAvatar(lead())}>{(avatar) => <LeadAvatarIcon sessionId={lead().id} avatar={avatar()} class="me-1 size-4" />}</If>
            <Text class="min-w-0 max-w-[15rem] truncate">{t("sessions.sidebar.session.menu.handToNamedLead", { title: lead().title || t("sessions.sidebar.session.untitled") })}</Text>
          </ContextMenuItem>
        )}
      </Each>
    </>
  );
}

export function MobileSessionRow(props: MobileSessionRowProps) {
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const session = () => props.row.node.session;
  const directory = () => props.sessionDirectory ?? sessionDirectoryOf(session());
  const close = () => props.close?.();
  const swipe = () => props.swipe ?? NO_SWIPE;
  const aiRename = (): AiRename => props.aiRename ?? {
    pending: false,
    disabled: true,
    hint: t("sessions.aiRename.checking"),
    run: () => {},
  };
  const title = () => session().title?.trim() || t("mobile.sessions.untitled");
  const isCurrent = computed(() => useSessionUIStore((state) => state.currentSessionId === session().id));
  const chatCovered = computed(() => useUIStore(isChatCoveredByPage));
  const active = () => isCurrent() && !chatCovered();
  const isStreaming = () => (props.turnActivity ?? null) !== null;
  const showUnread = () => !isStreaming() && props.unread === true && (!active() || props.markedUnread === true);
  // React computes the turn duration's presence from the session metadata and the activity
  // timing store; the row receives it as a prop only in the desktop tree.
  const look = useSelectedLook(PLAIN_SELECTED_LOOK.fill);
  const hasTurnDuration = useHook(() => useHasSessionTurnDuration(session().id, isStreaming()));
  const showActivityDuration = () => (isStreaming() || showUnread()) && hasTurnDuration() === true;
  const hasChildren = () => props.row.expanded !== undefined;
  const expanded = () => props.row.expanded === true;
  const pendingRequests = () => props.pendingRequests ?? NO_PENDING;
  const highlighted = () => active() || props.showsOpenHiddenSession === true;
  const topLevel = () => !session().parentID;
  const sessionWorkEnabled = computed(() => useUIStore((state) => state.sessionWorkEnabled));
  const sessionDoneHintEnabled = computed(() => useUIStore((state) => state.sessionDoneHintEnabled));
  const pinned = () => props.pinned === true;
  const ownsTrackableWork = () => sessionWorkEnabled() && props.row.ownsWork && topLevel() && props.isChatDirectory !== true;
  const pinBlocksWork = () => ownsTrackableWork() && pinned() && props.pinnedInWork !== true;
  const ownsWork = () => ownsTrackableWork() && !pinBlocksWork();
  const sessionsInWork = () => (ownsWork() ? props.sessionsInWork ?? [] : []);
  const work = () => (ownsWork()
    ? { inWork: sessionsInWork().length > 0, onToggle: () => { void props.sessionActions?.toggleMobileSessionWork(session(), sessionsInWork()); } }
    : undefined);
  const pin = () => (topLevel() && directory()
    ? { pinned: pinned(), onToggle: () => props.sessionActions?.toggleMobileSessionPin(session(), pinned()) }
    : undefined);
  const showDoneHint = () => sessionDoneHintEnabled() && Boolean(work()?.inWork) && !isStreaming() && isDoneSuggested(session());
  const detailed = computed(() => props.row.detailed === true || (props.detailedContext ?? props.row.renderContext === "timeline-mixed"));
  const project = computed(() => {
    const row = props.row;
    if (!detailed() || row.renderContext !== "timeline-mixed" || !row.projectId) return null;
    return useProjectsStore((state) => state.projects.find((entry) => entry.id === row.projectId) ?? null);
  });
  const zoneProjectNames = computed(() => props.zoneProjectNames ?? useProjectsStore((state) => state.projects.length > 1));
  const place = () => props.row.secondaryMeta?.place ?? null;
  const machineName = () => (place() === "machine" ? props.row.secondaryMeta?.machineName ?? null : null);
  const branch = () => {
    if (props.branch !== undefined) return props.branch;
    const meta = props.row.secondaryMeta;
    if (place() === "machine") return meta?.branchLabel ?? null;
    return meta ? meta.branchLabel ?? null : props.row.node.worktree?.branch ?? null;
  };
  const refLines = () => props.refLines ?? [];
  const primaryRef = () => refLines()[0] ?? null;
  const moreRefCount = () => Math.max(0, refLines().length - 1);

  const refMark = (withLabel: boolean) => {
    const ref = primaryRef();
    if (!ref) return null;
    return (
      <View testID={id("ref")} role="image" accessibilityLabel={refLines().map((line) => line.text).join(", ")} class="shrink-0 flex-row items-center gap-0.5">
        {isIconName(ref.icon) ? <Icon name={ref.icon} class={cx("size-3", tintClass(ref.color))} /> : null}
        {withLabel ? <Text class={`${META} leading-none tabular-nums text-muted-foreground`}>{ref.label}</Text> : null}
        {withLabel && moreRefCount() > 0 ? <Text class={`${META} leading-none tabular-nums text-muted-foreground`}>{`+${moreRefCount()}`}</Text> : null}
      </View>
    );
  };
  const machineMark = () => (place() === "machine" && !props.row.underMachine ? (
    <View
      testID={id("machine")}
      role="image"
      accessibilityLabel={machineName() ? t("sessions.sidebar.group.machineNamed", { machine: machineName() ?? "" }) : t("sessions.sidebar.group.machine")}
    >
      <Icon name="server" class="size-3.5 shrink-0 text-muted-foreground" />
    </View>
  ) : null);
  const marks = () => (
    <MobileGuestMarks
      testID={id("guest-mark")}
      marks={props.guestMarks ?? []}
      phonePanelGuestIds={props.phonePanelGuestIds}
      openGuestSurface={props.openGuestMarkSurface}
      onOpenRow={() => props.sessionActions?.selectMobileSession(session(), props.row.projectId, close)}
    />
  );
  const expansionKey = () => props.expansionKey ?? `${props.row.renderContext}:${props.row.archived ? "archived" : "active"}:${session().id}`;
  const toggle = () => (hasChildren() ? () => props.toggleParent(expansionKey()) : undefined);

  const setRevealed = (next: boolean) => props.rowStore?.setRevealed(props.row.key, next);
  const select = () => {
    if (swipe().revealed) {
      setRevealed(false);
      return;
    }
    props.sessionActions?.selectMobileSession(session(), props.row.projectId, close);
  };
  const stopRename = () => props.rowStore?.stopRename();
  const waitingOnUser = () => pendingRequests().hasPermission || pendingRequests().hasForm;
  const openPendingRequest = (kind: BlockingRequestKind) => {
    if (swipe().revealed) {
      setRevealed(false);
      return;
    }
    props.openPendingRequest?.(kind);
  };
  const hasPendingButtons = computed(() => waitingOnUser() && !swipe().renaming);
  const pendingBadgeButtons = () => (hasPendingButtons()
    ? <MobileSessionPendingBadgeButtons testID={id("request")} {...pendingRequests()} onOpen={openPendingRequest} />
    : null);
  const liveOutcome = computed(() => {
    const current = session();
    return useGlobalSessionsStore((state) => state.entityById.get(current.id)?.outcome ?? current.outcome);
  });
  const isFailed = () => !aiRename().pending && !isStreaming() && liveOutcome() === "failed";
  const liveState = () => {
    if (aiRename().pending) {
      return (
        <View testID={id("ai-renaming")} accessibilityElementsHidden>
          <Icon name="loader-4" class="size-3 shrink-0 animate-spin text-status-info" />
        </View>
      );
    }
    if ((isStreaming() || isFailed() || showUnread()) && !waitingOnUser()) {
      return <SessionActivityIndicator testID={id("activity")} state={props.turnActivity ?? (isFailed() ? "failed" : "unread")} />;
    }
    return null;
  };
  const timeSlot = () => (showActivityDuration() && !waitingOnUser()
    ? <SessionActivityDuration sessionId={session().id} running={isStreaming()} className={`shrink-0 ${META}`} />
    : null);
  const pinMarker = () => (
    <>
      {pinned() && !(props.inPinnedZone ?? props.row.key.startsWith(`${PINNED_ZONE_KEY}:`)) ? (
        <View testID={id("pinned")} accessibilityElementsHidden>
          <Icon name="pushpin" class="size-3 shrink-0 text-muted-foreground" />
        </View>
      ) : null}
      {props.folderGoneLabel ? (
        <View testID={id("folder-gone")} role="image" accessibilityLabel={props.folderGoneLabel}>
          <Icon name="alert" class="size-3 shrink-0 text-status-warning" />
        </View>
      ) : null}
    </>
  );
  const leadAvatar = () => getLeadAvatar(session());
  const leadAppearanceItem = () => {
    return <If when={topLevel() && !operatorChild() ? leadAvatar() : null}>{(avatar) => (
      <ContextMenuItem testID={id("menu-lead-appearance")} onSelect={() => props.leadActions?.openLeadAppearance(session())}>
        <LeadAvatarIcon sessionId={session().id} avatar={avatar()} class="me-1 size-4" />
        <Text>{t("sessions.sidebar.session.menu.leadAppearance")}</Text>
      </ContextMenuItem>
    )}</If>;
  };
  const leadMarker = () => {
    const avatar = leadAvatar();
    return avatar ? (
      <View testID={id("lead")} role="image" accessibilityLabel={t("sessions.sidebar.session.leadMark")} class="-me-1 size-3 shrink-0">
        <LeadAvatarIcon sessionId={session().id} avatar={avatar} class="size-3 shrink-0" />
      </View>
    ) : null;
  };
  const doneHint = () => (showDoneHint() ? (
    <View testID={id("done-hint")} accessibilityElementsHidden>
      <Icon name="check" class="size-3.5 shrink-0 text-muted-foreground" />
    </View>
  ) : null);
  const rowActivity = (): RowActivity => waitingOnUser() ? "waiting" : isStreaming() ? "busy" : isFailed() ? "failed" : "idle";
  const ownText = () => themeRowText(look(), { current: highlighted(), activity: rowActivity() }) ?? "text-foreground";
  const titleText = () => (
    <Text
      testID={id("title")}
      class={cx(`block min-w-0 flex-1 truncate ${LABEL}`, (highlighted() && look().themeTitle) || mobileSessionTitleClass({ active: highlighted(), repeat: props.row.repeat, unread: showUnread(), running: isStreaming(), pending: pendingRequests() }).replace(/^oc-title-rest$/, "text-oc-title-rest").replace(/(^| )text-foreground\b/, (_match: string, space: string) => space + ownText()))}
      style={{ writingDirection: "auto", textAlign: "start" }}
    >
      {title()}
    </Text>
  );
  const renameForm = (indent: () => number, className?: string) => (
    <MobileSessionRenameForm
      inTitleLine={className !== undefined}
      testID={id("rename")}
      initialTitle={title()}
      indent={indent()}
      aiRename={aiRename()}
      className={className}
      onSubmit={(next: string) => {
        stopRename();
        void props.sessionActions?.renameMobileSession(session().id, next);
      }}
      onCancel={stopRename}
    />
  );

  const renaming = computed(() => swipe().renaming);
  const expandable = computed(() => Boolean(toggle()));
  const chevron = () => expandable()
    ? <MobileRowChevron testID={id("chevron")} expanded={expanded()} label={title()} kind="session" onToggle={() => toggle()?.()} /> : null;
  const detailedContent = () => {
    const lead = () => <If when={project()}>{(current) => (
      <>
        <MobileProjectIcon testID={id("project")} project={current()} size="xs" />
        <If when={zoneProjectNames()}><TimelineProjectName project={current()} directoryName={props.projectDirectoryName} separated={false} /></If>
      </>
    )}</If>;
    const hasSecondLine = computed(() => Boolean(project() || branch() || (place() === "machine" && !props.row.underMachine) || getSessionGoal(session()) || primaryRef() || waitingOnUser()));
    return (
      <MobileTwoLineLayout
        testID={id("content")}
        indent={props.geometry.detailedLeft(props.row.depth)}
        onSelect={renaming() ? undefined : select}
        chevron={chevron()}
        firstLine={renaming()
          ? renameForm(() => 0, `h-[1.25rem] pe-0 ${LABEL}`)
          : (
            <>
              {leadMarker()}
              {titleText()}
              {doneHint()}
              {hasSecondLine() ? null : marks()}
              {pinMarker()}
              {liveState()}
              {timeSlot()}
            </>
          )}
        secondLine={hasSecondLine() ? (
          <>
            {machineMark()}
            {lead()}
            <If when={branch()}>{(name) => (
              <>
                <If when={place() === "space"} else={<Icon name="git-branch" class="size-3.5 shrink-0" />}>
                  <View role="image" accessibilityLabel={t("sessions.sidebar.group.space")}>
                    <SpaceIcon />
                  </View>
                </If>
          <Text testID={id("branch")} class={`block min-w-0 truncate ${META}`}>{name()}</Text>
              </>
            )}</If>
            <View class="ms-auto shrink-0 flex-row items-center gap-1.5">
              <MobileSessionGoalGlyph session={session()} />
              {refMark(true)}
              {marks()}
              {hasPendingButtons()
                ? <View accessibilityElementsHidden class="shrink-0 flex-row items-center gap-1.5 opacity-0"><MobileSessionPendingBadges {...pendingRequests()} /></View>
                : <MobileSessionPendingBadges {...pendingRequests()} />}
            </View>
          </>
        ) : null}
        secondLineEnd={pendingBadgeButtons()}
      />
    );
  };

  const oneLineContent = () => (
    <>
      {expandable() ? (
        <MobileSlotChevron slotLeft={props.geometry.slotLeft(props.row.depth)}>
          {chevron()}
        </MobileSlotChevron>
      ) : null}
      {renaming() ? renameForm(() => props.geometry.textLeft(props.row.depth)) : (
        <View
          testID={id("content")}
          role="button"
          accessibilityLabel={title()}
          class={cx("h-9 min-w-0 flex-1 flex-row items-center gap-2.5 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring", hasPendingButtons() ? "pe-2.5" : "pe-3.5")}
          style={{ paddingStart: props.geometry.textLeft(props.row.depth) }}
          onPress={select}
        >
          {leadMarker()}
          {titleText()}
          {doneHint()}
          <MobileSessionGoalGlyph session={session()} />
          {refMark(false)}
          {machineMark()}
          {marks()}
          {hasPendingButtons() ? null : <MobileSessionPendingBadges {...pendingRequests()} />}
          {pinMarker()}
          {liveState()}
          {timeSlot()}
        </View>
      )}
      {hasPendingButtons() ? <View testID={id("pending")} class="h-9 shrink-0 flex-row items-center gap-2.5 pe-3.5">{pendingBadgeButtons()}</View> : null}
    </>
  );

  const operatorChild = () => isOperatorChildSession(session());
  const readSession = computed(() => useGlobalSessionsStore((state) =>
    state.entityById.get(session().id) ?? session()
  ));
  const menu = (): JSX.Element => (
    <MenuAvailability reason={props.machineActionUnavailable ?? null}>
      <SessionReadMenuItem
        sessionId={session().id}
        Item={ContextMenuItem}
        showShortcut={false}
        available={canSessionBeUnread(readSession())}
        unread={isSessionUnread(readSession())}
        toggleSessionRead={(_sessionId, unread) => toggleSessionMenuRead(session(), unread, directory())}
      />
      <ContextMenuItem testID={id("menu-rename")} icon="edit" iconClass={MENU_ICON} onSelect={() => props.rowStore?.startRename(props.row.key)} label={t("sessions.sidebar.session.menu.rename")} />
      <If when={pin()}>{(action) => (
        <ContextMenuItem
          testID={id("menu-pin")}
          icon={action().pinned ? "unpin" : "pushpin"} iconClass={MENU_ICON}
          onSelect={() => action().onToggle()}
          label={action().pinned ? t("sessions.sidebar.session.menu.unpin") : t("sessions.sidebar.session.menu.pin")}
        />
      )}</If>
      <If when={work()} else={<If when={pinBlocksWork()}><TrackBlockedByPinItem Item={ContextMenuItem} touch /></If>}>{(action) => (
        <ContextMenuItem
          testID={id("menu-work")}
          icon={action().inWork ? "check" : "eye"} iconClass={MENU_ICON}
          onSelect={() => action().onToggle()}
          label={action().inWork ? t("sessions.sidebar.session.work.markDone") : t("sessions.sidebar.session.work.track")}
        />
      )}</If>
      <If when={topLevel() && !operatorChild()}>
        <ContextMenuItem
          testID={id("menu-lead")}
          icon="lead" iconClass={MENU_ICON}
          onSelect={() => { void props.leadActions?.setSessionLead(session().id, directory() || null, !leadAvatar()).catch(() => toast.error(t("sessions.sidebar.session.lead.failed"))); }}
          label={leadAvatar() ? t("sessions.sidebar.session.menu.stopLead") : t("sessions.sidebar.session.menu.makeLead")}
        />
      </If>
      {leadAppearanceItem()}
      <If when={topLevel() && !operatorChild() && !leadAvatar()}><HandToLeadItems session={session()} leads={props.projectLeads ?? []} lead={props.leadActions} /></If>
      <If when={operatorChild()}>
        <ContextMenuItem
          testID={id("menu-take-over")}
          icon="user" iconClass={MENU_ICON}
          onSelect={() => { void props.leadActions?.takeOverSession(session().id, directory() || null).catch(() => toast.error(t("sessions.sidebar.session.takeOver.failed"))); }}
          label={t("sessions.sidebar.session.menu.takeOver")}
        />
      </If>
      <ContextMenuItem testID={id("menu-copy-link")} icon="link" iconClass={MENU_ICON} onSelect={() => { void copySessionLink(session().id); }} label={t("sessions.sidebar.session.menu.copySessionLink")} />
      <ContextMenuItem testID={id("menu-archive")} icon="archive" iconClass={MENU_ICON} onSelect={() => { void props.sessionActions?.runMobileSubtreeAction("archive", session()); }} label={t("sessions.sidebar.bulkActions.archive")} />
      {(props.guestActions ?? []).length > 0 ? <ContextMenuSeparator /> : null}
      {(props.guestActions ?? []).map((entry) => (
        <ContextMenuItem onSelect={() => props.runGuestAction?.(entry)}>
          <GuestIcon icon={entry.icon} iconSrc={entry.iconSrc} class={cx("me-1 size-4", !entry.iconSrc && "text-muted-foreground")} />
          <Text>{entry.action.label}</Text>
        </ContextMenuItem>
      ))}
    </MenuAvailability>
  );

  return (
    <MobileRowMenu disabled={swipe().renaming || swipe().revealed} menu={menu()}>
      <MobileSwipeActionsRow
        testID={props.testID}
        actionsWidth={props.machineActionUnavailable ? 0 : ROW_ACTIONS_WIDTH + (work() ? ROW_ACTION_SLOT_WIDTH : 0) + (pin() ? ROW_ACTION_SLOT_WIDTH : 0)}
        revealed={swipe().revealed}
        onRevealedChange={setRevealed}
        dataActiveSession={highlighted()}
        sessionId={session().id}
        sessionActivity={rowActivity()}
        contentStyle={themeRowStyle(look(), { current: highlighted(), activity: rowActivity(), rtl: direction() === "rtl" })}
        contentClassName={cx("relative w-full flex-row items-center bg-background transition-colors", highlighted() && !props.row.repeat && MOBILE_ACTIVE_ROW_CLASS)}
        actions={(
          <MobileSessionRowActions
            testID={id("action")}
            sessionId={session().id}
            title={title()}
            revealed={swipe().revealed}
            confirmingDelete={swipe().armed}
            onArchive={() => { setRevealed(false); void props.sessionActions?.runMobileSubtreeAction("archive", session()); }}
            onRequestDelete={() => props.rowStore?.arm(props.row.key)}
            onConfirmDelete={() => { setRevealed(false); void props.sessionActions?.runMobileSubtreeAction("delete", session()); }}
            onRequestRename={() => props.rowStore?.startRename(props.row.key)}
            onRevealedChange={setRevealed}
            work={work()}
            pin={pin()}
          />
        )}
      >
        {detailed() ? detailedContent() : oneLineContent()}
      </MobileSwipeActionsRow>
    </MobileRowMenu>
  );
}

