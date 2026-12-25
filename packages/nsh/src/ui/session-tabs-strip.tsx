import { computed, effect, PanResponder, platform, Scroll, signal, Text, View } from "nsh";
import type { JSX, ScrollRef } from "nsh";

import { sessionTabRevealDelta, SESSION_TAB_EDGE_FADE_PX } from "@/components/layout/sessionTabReveal";
import { useOptionalThemeSystem } from "@/contexts/useThemeSystem";
import type { Session } from "@/lib/opencode/model";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { getLeadAvatar } from "@/lib/sessionLead";
import { themes } from "@/lib/theme/themes";
import { resolveGlobalSessionDirectory, useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { GLOBAL_SESSION_TAB_SCOPE, useSessionTabsStore } from "@/stores/useSessionTabsStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { t } from "../lib/i18n";
import { select, snapshot } from "../state/bind";
import { useHook } from "../state/hooks/use-hook";
import { TooltipLabelWithShortcut } from "./action-toolbar/action-toolbar";
import { ContextMenu } from "./context-menu";
import { createShownFocus } from "./focus";
import { Icon } from "./icon";
import { LeadAvatarIcon } from "./lead-avatar-icon";
import { SessionActivityIndicator } from "./session-activity-indicator";
import { contextSessionMenuSlots } from "./session-menu-slots";
import type { SessionMenuSlots } from "./session-menu-slots";
import { SessionProjectIcon } from "./session-project-icon";
import type { SessionProjectMark } from "./session-project-icon";
import { ProjectPicture } from "./project-picture";
import {
  activateSessionTab,
  closeSessionTab,
  openTabInSidePanel,
  registerTabCloseTarget,
  sessionTabScope,
  toggleTabRead,
  useSessionTabsWiring,
  useSessionTabWiring,
} from "./session-tab-wiring";
import { Tooltip } from "./tooltip";
import { TooltipPressable } from "./tooltip-hold";

type SessionTab = { id: string; session: Session };

export type SessionTurnActivity = "running" | "workflow" | "subagent" | "shell" | "image" | "pullRequest" | "extensionWait";

export type SessionTabMenuArgs = {
  session: Session;
  open: boolean;
  isActive: boolean;
  select: () => void;
  closeOtherTabs: () => void;
  components: SessionMenuSlots;
};

export type SessionTabScope = {
  chats: (runtimeKey: string) => string;
  forDirectory: (runtimeKey: string, directory: string | null) => string | null;
  seed: (directory: string | null, sessions: readonly Session[], projectPaths: readonly string[]) => readonly string[];
};

export type SessionTabsStripProps = {
  renderMenu: (args: SessionTabMenuArgs) => JSX.Element;
  onMenuOpenChangeComplete?: (open: boolean) => void;
  suppressActiveTabControls?: boolean;
  menuReturnsFocus?: () => boolean;
  children?: JSX.Element;
  sessionTurnActivity?: (sessionId: string) => SessionTurnActivity | null;
  pendingRequest?: (sessionId: string) => "permission" | "form" | null;
  isSessionUnread?: (sessionId: string) => boolean;
  isSessionMarkedUnread?: (sessionId: string) => boolean;
  isAiRenamePending?: (sessionId: string, directory: string | null) => boolean;
  sessionProjectMark?: (directory: string | null, projectID: string | null) => SessionProjectMark;
  multiRunMemberIds?: (sessionId: string | null) => readonly string[];
  tabScope?: SessionTabScope;
  closeSessionTab?: (sessionId: string) => void;
  activateSessionTabByIndex?: (index: number) => void;
  registerCloseTabTarget?: (close: () => void) => () => void;
  toggleSessionRead?: (sessionId: string, isUnread: boolean) => void;
  openSessionInSidePanel?: (sessionId: string, directory: string, title: string) => void;
  draftText?: (draftId: string) => string;
  currentDirectory?: string | null;
  tabShortcut?: (tabNumber: number) => string | undefined;
  closeTabShortcut?: string;
  newChatShortcut?: string;
  vscodeRuntime?: boolean;
  testID?: string;
};

type TabItemProps = {
  tab: SessionTab;
  tabNumber: number;
  isActive: boolean;
  isPreview: boolean;
  suppressControls: boolean;
  separator: boolean;
  dragOffset: number | undefined;
  strip: SessionTabsStripProps;
  activeFill: () => string;
  closeTabShortcut: string | undefined;
  onSelect: (tab: SessionTab) => void;
  onPin: (id: string) => void;
  onClose: (id: string) => void;
  closeOtherTabs: (id: string) => void;
  onHover: (id: string, hovered: boolean) => void;
  onBox: (id: string, x: number, width: number) => void;
  onDragMove: (id: string, offset: number) => void;
  onDragEnd: (id: string, commit: boolean) => void;
  children?: JSX.Element;
  testID?: string;
};

const touch = platform.idiom === "phone" || platform.idiom === "pad";
const TITLE_CLASS = "max-w-full text-start text-[13px] font-medium leading-[16px]";
const TITLE_BOX = "-my-[3.25px] py-[3.25px]";
const RTL_TEXT = /[֐-ࣿיִ-﷿ﹰ-﻿]/;
const LTR_TEXT = /[A-Za-zÀ-ɏͰ-ϿЀ-ӿ]/;

const titleMask = (title: string) => {
  const rtl = RTL_TEXT.exec(title);
  const ltr = LTR_TEXT.exec(title);
  const toLeft = rtl !== null && (ltr === null || rtl.index < ltr.index);
  return `linear-gradient(${toLeft ? "to left" : "to right"}, black calc(100% - 14px), transparent)`;
};

const part = (testID: string | undefined, suffix: string) => (testID ? `${testID}-${suffix}` : undefined);

function useActiveTabFill(): () => string {
  const theme = useHook(() => useOptionalThemeSystem()?.currentTheme);
  return () => {
    const current = theme();
    if (!current || !themes.includes(current)) return "bg-interactive-selection";
    return current.metadata.variant === "light" ? "bg-foreground/7" : "bg-foreground/13";
  };
}

function SessionTabItem(props: TabItemProps) {
  const menuOpen = signal(false);
  const id = () => props.tab.id;
  const title = () => props.tab.session.title?.trim() || t("sessions.sidebar.session.untitled");
  const directory = () => resolveGlobalSessionDirectory(props.tab.session);
  const wiring = useSessionTabWiring(() => props.tab.session);
  const isAiRenaming = () => props.strip.isAiRenamePending ? props.strip.isAiRenamePending(id(), directory()) : wiring.aiRenaming();
  const turnActivity = () => props.strip.sessionTurnActivity ? props.strip.sessionTurnActivity(id()) : wiring.activity();
  const isStreaming = () => turnActivity() !== null;
  const isFailed = () => !isStreaming() && props.tab.session.outcome === "failed";
  const pendingRequest = () => props.strip.pendingRequest ? props.strip.pendingRequest(id()) : wiring.pendingRequest();
  const isUnread = () => props.strip.isSessionUnread ? props.strip.isSessionUnread(id()) : wiring.unread();
  const markedUnread = () => props.strip.isSessionMarkedUnread ? props.strip.isSessionMarkedUnread(id()) : wiring.markedUnread();
  const showUnread = () => isUnread() && (!props.isActive || markedUnread()) && !isStreaming();
  const showDot = () => isStreaming() || isFailed() || showUnread();
  const projectMark = () => props.strip.sessionProjectMark
    ? props.strip.sessionProjectMark(directory(), props.tab.session.projectID || null)
    : wiring.projectMark();
  const picture = computed(() => (props.strip.sessionProjectMark ? null : wiring.project()));
  const leadAvatar = computed(() => getLeadAvatar(props.tab.session));
  const tabShortcut = () => props.strip.tabShortcut?.(props.tabNumber);
  const hovered = signal(false);
  const closeFocused = createShownFocus();
  const showControls = () => !props.suppressControls && (hovered() || closeFocused.shown());

  const menuArgs = (): SessionTabMenuArgs => ({
    session: props.tab.session,
    open: menuOpen(),
    isActive: props.isActive,
    select: () => props.onSelect(props.tab),
    closeOtherTabs: () => props.closeOtherTabs(id()),
    components: contextSessionMenuSlots,
  });

  let downAt = 0;
  let touchMoved = false;
  let dragged = false;
  const pan = PanResponder.create({
    onMoveShouldSetPanResponder: (_event, gesture) => {
      const distance = Math.hypot(gesture.dx, gesture.dy);
      if (!touch) return distance >= 8;
      if (Date.now() - downAt < 200 && distance > 6) touchMoved = true;
      return !touchMoved && Date.now() - downAt >= 200 && distance > 0;
    },
    onPanResponderGrant: (_event, gesture) => {
      dragged = true;
      props.onDragMove(id(), gesture.dx);
    },
    onPanResponderMove: (_event, gesture) => props.onDragMove(id(), gesture.dx),
    onPanResponderRelease: () => props.onDragEnd(id(), true),
    onPanResponderTerminate: () => props.onDragEnd(id(), false),
  });

  const press = (event: { modifiers: { alt: boolean; shift: boolean }; clickCount: number }) => {
    if (dragged) {
      dragged = false;
      return;
    }
    if (event.clickCount === 2 && props.isPreview) {
      props.onPin(id());
      return;
    }
    if (event.modifiers.alt) {
      (props.strip.toggleSessionRead ?? toggleTabRead)(id(), isUnread());
      return;
    }
    const dir = directory();
    if (event.modifiers.shift && dir && props.strip.vscodeRuntime !== true) {
      (props.strip.openSessionInSidePanel ?? openTabInSidePanel)(id(), dir, title());
      return;
    }
    if (!props.isActive) props.onSelect(props.tab);
  };

  return (
    <View
      testID={props.testID}
      desktop={{ windowDrag: false }}
      class={`relative flex h-7 w-44 shrink-0 ${props.dragOffset !== undefined ? "z-10 opacity-60" : ""}`}
      style={{ transform: props.dragOffset === undefined ? undefined : [{ translateX: props.dragOffset }] }}
      onLayout={({ bounds }) => props.onBox(id(), bounds.origin.x, bounds.size.width)}
      onMouseEnter={() => {
        hovered.set(true);
        props.onHover(id(), true);
      }}
      onMouseLeave={() => {
        hovered.set(false);
        props.onHover(id(), false);
      }}
      onMouseUp={(event) => {
        if (event.button === "middle") props.onClose(id());
      }}
      onTouchStart={() => {
        downAt = Date.now();
        touchMoved = false;
        dragged = false;
      }}
      {...pan.panHandlers}
    >
      {props.separator ? (
        <View
          accessibilityElementsHidden
          class="pointer-events-none absolute top-2 -start-[2.75px] h-3 w-[1.5px] rounded-full bg-border"
        />
      ) : null}
      <ContextMenu
        open={menuOpen()}
        onOpenChange={(open) => {
          menuOpen.set(open);
          props.strip.onMenuOpenChangeComplete?.(open);
        }}
        triggerClass="flex h-7 w-full min-w-0"
        popupClass="min-w-[190px]"
        trigger={
          <Tooltip
            side="bottom"
            sideOffset={6}
            triggerClass="flex h-7 w-full min-w-0"
            content={<TooltipLabelWithShortcut label={title()} shortcut={tabShortcut()} />}
          >
            <TooltipPressable
              testID={part(props.testID, "tab")}
              role="tab"
              accessibilityLabel={title()}
              accessibilityState={{ selected: props.isActive }}
              focusable={!props.isActive}
              onPress={press}
              class={`relative flex h-7 w-full min-w-0 items-center rounded-md px-2 ${
                props.isActive
                  ? `${props.activeFill()} text-interactive-selection-foreground`
                  : "text-muted-foreground hover:bg-interactive-hover hover:text-foreground"
              }`}
            >
              <View class="flex min-w-0 flex-1 items-center">
                <View class="relative me-1.5 size-3.5 shrink-0 items-center justify-center">
                  <View class="size-3.5 items-center justify-center" style={{ opacity: showControls() ? 0 : 1 }}>
                    {() => {
                      const owner = picture();
                      return owner?.iconImage ? (
                        <View class="size-3.5 items-center justify-center overflow-hidden rounded-[3px]" style={{ backgroundColor: owner.iconBackground ?? undefined }}>
                          <ProjectPicture project={owner} fallback={<SessionProjectIcon mark={projectMark()} />} />
                        </View>
                      ) : <SessionProjectIcon mark={projectMark()} />;
                    }}
                  </View>
                  {!props.suppressControls ? (
                    <Tooltip
                      side="bottom"
                      sideOffset={6}
                      triggerClass="absolute inset-0"
                      content={
                        <TooltipLabelWithShortcut
                          label={t("header.sessionTabs.closeTab")}
                          shortcut={props.isActive ? props.closeTabShortcut : undefined}
                        />
                      }
                    >
                      <TooltipPressable
                        testID={part(props.testID, "close")}
                        role="button"
                        accessibilityLabel={t("header.sessionTabs.closeTab")}
                        onPress={() => props.onClose(id())}
                        onFocus={() => closeFocused.set(true)}
                        onBlur={() => closeFocused.set(false)}
                        class="absolute inset-0 items-center justify-center rounded text-muted-foreground hover:text-foreground"
                        style={{ opacity: showControls() ? 1 : 0 }}
                      >
                        <Icon name="close" class="size-3.5" />
                      </TooltipPressable>
                    </Tooltip>
                  ) : null}
                </View>
                {() => {
                  const avatar = leadAvatar();
                  return avatar ? (
                    <LeadAvatarIcon
                      sessionId={id()}
                      avatar={avatar}
                      class="me-1 size-3 shrink-0"
                      role="img"
                      aria-hidden={false}
                      aria-label={t("sessions.sidebar.session.leadMark")}
                    />
                  ) : null;
                }}
                <View
                  testID={part(props.testID, "title")}
                  class={`min-w-0 flex-1 overflow-hidden whitespace-nowrap ${props.suppressControls ? "" : `${TITLE_BOX} ${props.isPreview ? "italic" : ""}`}`}
                  style={props.suppressControls ? undefined : { maskImage: titleMask(title()) }}
                >
                  {props.isActive ? (
                    props.children
                  ) : (
                    <View class="flex min-w-0 flex-col justify-center">
                      <Text class={`${TITLE_CLASS} ${props.isPreview && !props.suppressControls ? "italic" : ""}`}>{title()}</Text>
                    </View>
                  )}
                </View>
                {isAiRenaming() ? (
                  <View testID={part(props.testID, "renaming")} role="image" accessibilityLabel={t("sessions.aiRename.generating")} class="ms-1.5 size-3 shrink-0">
                    <Icon name="loader-4" class="size-3 animate-spin text-primary" />
                  </View>
                ) : pendingRequest() ? (
                  <View
                    testID={part(props.testID, "pending")}
                    accessibilityLabel={t(
                      pendingRequest() === "permission"
                        ? "sessions.sidebar.session.status.permissionRequired"
                        : "sessions.sidebar.session.status.questionPending",
                    )}
                    class="ms-1.5 shrink-0 items-center text-status-warning"
                  >
                    <Icon name={pendingRequest() === "permission" ? "shield" : "question"} class="size-3" />
                  </View>
                ) : showDot() ? (
                  <SessionActivityIndicator state={turnActivity() ?? (isFailed() ? "failed" : "unread")} className="ms-1.5 shrink-0" />
                ) : null}
              </View>
            </TooltipPressable>
          </Tooltip>
        }
      >
        {props.strip.renderMenu(menuArgs())}
      </ContextMenu>
    </View>
  );
}

export function SessionTabsStrip(props: SessionTabsStripProps) {
  const activeFill = useActiveTabFill();
  const wiring = useSessionTabsWiring();
  const closeTab = (id: string) => (props.closeSessionTab ?? closeSessionTab)(id);
  const tabIds = select(useSessionTabsStore, (state) => state.tabIds);
  const previewTabId = select(useSessionTabsStore, (state) => state.previewTabId);
  const currentSessionId = select(useSessionUIStore, (state) => state.currentSessionId);
  const activeSessions = select(useGlobalSessionsStore, (state) => state.activeSessions);
  const perWorkspace = select(useUIStore, (state) => state.sessionTabsPerWorkspace);
  const sessionsLoaded = select(useGlobalSessionsStore, (state) => state.hasLoaded);
  const currentSessionDirectory = select(useSessionUIStore, (state) => state.currentSessionDirectory);
  const draftOpen = select(useSessionUIStore, (state) => state.newSessionDraft.open);
  const workDraftId = select(useSessionUIStore, (state) => state.newSessionDraft.workDraftId ?? null);
  const draftIsChat = select(useSessionUIStore, (state) => state.newSessionDraft.target === "chat");
  const draftDirectory = select(useSessionUIStore, (state) => state.newSessionDraft.directoryOverride);
  const draftProjectId = select(useSessionUIStore, (state) => state.newSessionDraft.selectedProjectId ?? null);
  const draftProjectPath = select(useProjectsStore, (state) => {
    const projectId = draftProjectId() ?? state.activeProjectId;
    return state.projects.find((project) => project.id === projectId)?.path ?? null;
  });

  effect(() => {
    const tabsStore = snapshot(useSessionTabsStore);
    const sessionId = currentSessionId();
    const members = props.multiRunMemberIds ? props.multiRunMemberIds(sessionId) : wiring.runMembers();
    if (!perWorkspace()) {
      tabsStore.enterScope(GLOBAL_SESSION_TAB_SCOPE, () => []);
    } else {
      if (!sessionsLoaded()) return;
      const runtimeKey = getRuntimeKey();
      const chatDraft = !sessionId && draftOpen() && draftIsChat();
      const dir = sessionId ? currentSessionDirectory() : draftOpen() && !draftIsChat() ? draftDirectory() ?? draftProjectPath() : null;
      const scopes = props.tabScope ?? sessionTabScope;
      const scope = chatDraft ? scopes.chats(runtimeKey) : scopes.forDirectory(runtimeKey, dir ?? null);
      if (!scope) return;
      tabsStore.enterScope(scope, () =>
        scopes.seed(
          dir ?? null,
          snapshot(useGlobalSessionsStore).activeSessions,
          snapshot(useProjectsStore).projects.map((project) => project.path),
        ),
      );
    }
    if (sessionId) tabsStore.ensureTab(sessionId, members);
  });

  const tabs = computed<SessionTab[]>(() => {
    const byId = new Map<string, Session>();
    for (const session of activeSessions()) byId.set(session.id, session);
    const list: SessionTab[] = [];
    for (const id of tabIds()) {
      const session = byId.get(id);
      if (session) list.push({ id, session });
    }
    return list;
  });

  const handleSelect = (tab: SessionTab) => {
    snapshot(useSessionUIStore).setCurrentSession(tab.id, resolveGlobalSessionDirectory(tab.session));
  };

  const handleClose = (id: string) => {
    closeTab(id);
  };

  const showDraftTab = () => !currentSessionId() && draftOpen();
  const draftFirstLine = () => {
    const draftId = workDraftId();
    if (!showDraftTab() || !draftId) return "";
    const text = props.draftText ? props.draftText(draftId) : wiring.draftText(draftId);
    return text.split(/\r?\n/).find((line) => line.trim())?.trim() ?? "";
  };

  const openNewSessionHere = () => {
    const { currentSessionId: openId, newSessionDraft, openNewSessionDraft } = snapshot(useSessionUIStore);
    const dir = openId ? props.currentDirectory ?? wiring.currentDirectory() : newSessionDraft.directoryOverride;
    openNewSessionDraft(dir ? { directoryOverride: dir } : undefined);
  };

  const hasClosableTab = computed(() => tabs().some((tab) => tab.id === currentSessionId()) || (showDraftTab() && tabs().length > 0));
  effect(() => {
    if (!hasClosableTab()) return;
    return (props.registerCloseTabTarget ?? registerTabCloseTarget)(() => {
      const id = snapshot(useSessionUIStore).currentSessionId;
      if (id) closeTab(id);
      else (props.activateSessionTabByIndex ?? activateSessionTab)(-1);
    });
  });

  const handleCloseOthers = (id: string) => {
    snapshot(useSessionTabsStore).closeOtherTabs(id);
    const current = currentSessionId();
    if (current && current !== id) {
      const kept = tabs().find((tab) => tab.id === id);
      if (kept) handleSelect(kept);
    }
  };

  const boxes = signal(new Map<string, { x: number; width: number }>());
  const drag = signal<{ id: string; offset: number } | null>(null);
  const hoveredId = signal<string | null>(null);

  const finishDrag = (id: string, commit: boolean) => {
    const moved = drag();
    drag.set(null);
    if (!commit || !moved || moved.id !== id) return;
    const measured = boxes();
    const source = measured.get(id);
    if (!source) return;
    const center = source.x + source.width / 2 + moved.offset;
    let closest = id;
    let distance = Math.abs(moved.offset);
    for (const tab of tabs()) {
      const box = measured.get(tab.id);
      if (!box) continue;
      const next = Math.abs(center - box.x - box.width / 2);
      if (next < distance) {
        distance = next;
        closest = tab.id;
      }
    }
    if (closest !== id) snapshot(useSessionTabsStore).reorderTabs(id, closest);
  };

  let scroller: ScrollRef | undefined;
  const viewport = signal(0);
  const content = signal(0);
  const offset = signal(0);
  const maxOffset = () => Math.max(0, content() - viewport());
  const edges = computed(() => {
    const max = maxOffset();
    const fromLeft = offset();
    return { left: fromLeft > 2, right: fromLeft < max - 2 };
  });

  const activeBox = computed(() => {
    const id = currentSessionId();
    if (showDraftTab()) return boxes().get("draft");
    return id ? boxes().get(id) : undefined;
  });
  effect(() => {
    const box = activeBox();
    const width = viewport();
    if (!box || !width) return;
    queueMicrotask(() => {
      const at = offset();
      const delta = sessionTabRevealDelta({ left: 0, right: width }, { left: box.x - at, right: box.x - at + box.width });
      if (delta === 0) return;
      const next = Math.max(0, Math.min(at + delta, maxOffset()));
      scroller?.scrollTo({ x: next, animated: false });
    });
  });

  const maskImage = () => {
    const { left, right } = edges();
    if (left && right) {
      return `linear-gradient(to right, transparent, black ${SESSION_TAB_EDGE_FADE_PX}px, black calc(100% - ${SESSION_TAB_EDGE_FADE_PX}px), transparent)`;
    }
    if (left) return `linear-gradient(to right, transparent, black ${SESSION_TAB_EDGE_FADE_PX}px)`;
    if (right) return `linear-gradient(to right, black calc(100% - ${SESSION_TAB_EDGE_FADE_PX}px), transparent)`;
    return undefined;
  };

  const showPendingTab = () => Boolean(currentSessionId()) && !tabs().some((tab) => tab.id === currentSessionId());

  const tabIndex = (id: string) => tabs().findIndex((tab) => tab.id === id);

  const separatorBefore = (index: number) => {
    const list = tabs();
    const tab = list[index];
    const previous = list[index - 1];
    if (!tab || !previous) return false;
    const current = currentSessionId();
    if (tab.id === current || previous.id === current) return false;
    const hovered = hoveredId();
    return hovered !== tab.id && hovered !== previous.id;
  };

  return (
    <View
      testID={props.testID}
      role="tablist"
      accessibilityLabel={t("header.sessionTabs.stripAria")}
      class="flex h-full min-w-0 flex-1 items-center"
    >
      <View
        class="min-w-0 shrink"
        onLayout={({ bounds }) => viewport.set(bounds.size.width)}
        style={maskImage() ? { maskImage: maskImage() } : undefined}
      >
        <Scroll
          testID={part(props.testID, "scroll")}
          horizontal
          scrollbar={false}
          ref={(node) => {
            scroller = node;
          }}
          scrollEventThrottle={0}
          onScroll={({ offset: point }) => offset.set(point.x)}
          class="min-w-0"
        >
          <View
            class="flex h-full flex-none items-center gap-1.5"
            onLayout={({ bounds }) => content.set(bounds.size.width)}
          >
            <Each of={tabs()} key={(tab) => tab.id}>{(tab) => (
              <SessionTabItem
                testID={part(props.testID, `tab-${tab().id}`)}
                tab={tab()}
                tabNumber={tabIndex(tab().id) + 1}
                isActive={tab().id === currentSessionId()}
                isPreview={tab().id === previewTabId()}
                suppressControls={tab().id === currentSessionId() && props.suppressActiveTabControls === true}
                separator={separatorBefore(tabIndex(tab().id))}
                dragOffset={drag()?.id === tab().id ? drag()?.offset : undefined}
                strip={props}
                activeFill={activeFill}
                closeTabShortcut={props.closeTabShortcut ?? wiring.closeShortcut()}
                onSelect={handleSelect}
                onPin={(id) => snapshot(useSessionTabsStore).pinTab(id)}
                onClose={handleClose}
                closeOtherTabs={handleCloseOthers}
                onHover={(id, hovered) => {
                  if (hovered) hoveredId.set(id);
                  else if (hoveredId() === id) hoveredId.set(null);
                }}
                onBox={(id, x, width) => {
                  const current = boxes().get(id);
                  if (current?.x !== x || current.width !== width) boxes.set(new Map(boxes()).set(id, { x, width }));
                }}
                onDragMove={(id, dragOffset) => drag.set({ id, offset: dragOffset })}
                onDragEnd={finishDrag}
              >
                {tab().id === currentSessionId() ? props.children : undefined}
              </SessionTabItem>
            )}</Each>
            {showDraftTab() ? (
              <View
                testID={part(props.testID, "draft")}
                role="tab"
                desktop={{ windowDrag: false }}
                accessibilityState={{ selected: true }}
                class={`relative flex h-7 w-44 shrink-0 items-center rounded-md px-2 text-interactive-selection-foreground ${activeFill()}`}
                onLayout={({ bounds }) => boxes.set(new Map(boxes()).set("draft", { x: bounds.origin.x, width: bounds.size.width }))}
              >
                <Icon name="edit" class="me-1.5 size-3.5 shrink-0" />
                <View
                  class={`min-w-0 flex-1 overflow-hidden whitespace-nowrap italic ${TITLE_BOX}`}
                  style={{ maskImage: titleMask(draftFirstLine() || t("sessions.switcher.draftTitle")) }}
                >
                  <Text class={`${TITLE_CLASS} italic`}>{draftFirstLine() || t("sessions.switcher.draftTitle")}</Text>
                </View>
              </View>
            ) : null}
            {showPendingTab() ? (
              <View
                testID={part(props.testID, "pending-tab")}
                role="tab"
                desktop={{ windowDrag: false }}
                accessibilityState={{ selected: true }}
                class={`relative flex h-7 w-44 shrink-0 items-center rounded-md px-2 ${activeFill()}`}
              >
                <View class="min-w-0 flex-1 overflow-hidden whitespace-nowrap">{props.children}</View>
              </View>
            ) : null}
          </View>
        </Scroll>
      </View>
      <Tooltip
        side="bottom"
        sideOffset={6}
        content={<TooltipLabelWithShortcut label={t("sessions.sidebar.header.actions.newSession")} shortcut={props.newChatShortcut ?? wiring.newChatShortcut()} />}
      >
        <TooltipPressable
          testID={part(props.testID, "new")}
          role="button"
          accessibilityLabel={t("sessions.sidebar.header.actions.newSession")}
          onPress={openNewSessionHere}
          class="ms-1 size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Icon name="add" class="size-4" />
        </TooltipPressable>
      </Tooltip>
    </View>
  );
}
