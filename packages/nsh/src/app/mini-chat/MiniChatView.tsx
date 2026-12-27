import { computed, effect, signal, untracked, View } from "nsh";
import type { JSX } from "nsh";

import { useDraftHeading } from "@/components/chat/useDraftHeading";
import { CHAT_DRAFT_PROJECT_ID } from "@/lib/chatDirectories";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useInputStore } from "@/sync/input-store";
import { useSessionUIStore } from "@/sync/session-ui-store";
import type { NewSessionDraftState } from "@/sync/session-ui-store";
import { useSessionWorktreeStore } from "@/sync/session-worktree-store";

import type { MiniChatRequest } from "../../desktop/window-request";
import { titleBarChrome, windowControlsSide } from "../../host/title-bar";
import { memo, select, track } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { subscribeRuntimeEndpointChanged } from "../../state/runtime-switch";
import { DraftWelcome } from "../../ui/draft-welcome";
import { MiniChatLayout } from "../../ui/mini-chat-layout";
import type { MiniChatLayoutProps } from "../../ui/mini-chat-layout";
import { ChatColumn } from "../chat/ChatColumn";
import type { ChatComposerInput } from "../chat/ChatColumn";
import { workStatusContextUsage } from "../chat/work-status-card";
import { createDraftExit, selectShownDraft, trackDraftColumn } from "../draft/draft-exit";
import { sessionSwitcherSources, switcherNative } from "../session-switcher";
import type { SwitcherNative } from "../session-switcher";
import { ChildOpensHere } from "../surfaces/open-child";
import { followViewedChat, tellViewedMiniChat } from "../viewed-chats";
import { findSession, isChatContext, resolveSessionPlace, samePlace, UNAVAILABLE_AFTER_MS } from "./mini-chat-data";
import type { MiniChatData } from "./mini-chat-data";

export type MiniChatWindowActions = Pick<MiniChatLayoutProps, "readPinned" | "setPinned" | "focusMain" | "closeCurrentWindow">;

export type MiniChatViewProps = {
  request: Pick<MiniChatRequest, "sessionId" | "directory" | "projectId">;
  data: MiniChatData;
  renderComposer: (input: ChatComposerInput) => JSX.Element;
  renderDraftComposer: () => JSX.Element;
  onChatShown?: () => void;
  windowActions?: MiniChatWindowActions;
  switcherNative?: SwitcherNative;
  macosMajor?: number;
  testID?: string;
};

const part = (root: string | undefined, name: string) => (root ? `${root}-${name}` : undefined);
const draftDirectoryOf = (draft: NewSessionDraftState) => draft.bootstrapPendingDirectory ?? draft.directoryOverride ?? null;

const openSession = (id: string, directory: string | null) => void useSessionUIStore.getState().setCurrentSession(id, directory);

function openRequest({ sessionId, directory, projectId }: MiniChatViewProps["request"]): void {
  const { currentSessionId, newSessionDraft, openNewSessionDraft } = useSessionUIStore.getState();
  if (currentSessionId || newSessionDraft.open) return;
  if (sessionId) {
    openSession(sessionId, directory);
    return;
  }
  const inProject = Boolean(projectId || directory);
  openNewSessionDraft({
    target: inProject ? "project" : "chat",
    selectedProjectId: inProject ? projectId : CHAT_DRAFT_PROJECT_ID,
    directoryOverride: directory,
    preserveDirectoryOverride: Boolean(directory),
  });
}

function MiniChatDraft(props: { exiting: boolean; children: JSX.Element; testID?: string }) {
  const heading = useHook(() => useDraftHeading(null));
  return (
    <View ref={trackDraftColumn} testID={props.testID} class="h-full min-h-0 flex-col">
      <DraftWelcome
        testID={part(props.testID, "welcome")}
        exiting={props.exiting}
        draftHeading={heading()}
        requestPresetSubmit={(text, type) => useInputStore.getState().requestPresetSubmit(text, type)}
      />
      {props.children}
    </View>
  );
}

export function MiniChatView(props: MiniChatViewProps) {
  const data = props.data;
  const request = untracked(() => props.request);
  untracked(() => openRequest(request));
  effect(() => subscribeRuntimeEndpointChanged(() => queueMicrotask(() => openRequest(request))));

  const sessionId = select(useSessionUIStore, (state) => state.currentSessionId);
  const routeDirectory = select(useSessionUIStore, (state) => state.currentSessionDirectory);
  const currentDirectory = select(useDirectoryStore, (state) => state.currentDirectory || null);
  const draft = select(useSessionUIStore, (state) => state.newSessionDraft);
  const draftOpen = memo(() => draft().open);
  effect(() => {
    const id = sessionId();
    if (id && untracked(data.opened).session !== id) untracked(() => data.openSession(id));
  });
  effect(() => {
    const directory = draftOpen() ? draftDirectoryOf(draft()) : null;
    if (directory && directory !== untracked(currentDirectory)) untracked(() => useDirectoryStore.getState().setDirectory(directory, { showOverlay: false }));
  });

  const row = memo(() => { const id = sessionId(); return id ? findSession(data.sessions(), id) : undefined; });
  const sessionDirectory = memo(() => row()?.directory ?? null);
  const directory = memo(() => sessionDirectory() ?? routeDirectory() ?? request.directory);
  const session = memo(
    () => {
      const current = row();
      return current ? { title: current.title, directory: current.directory ?? null } : null;
    },
    (a, b) => a === b || (!!a && !!b && a.title === b.title && a.directory === b.directory),
  );
  const viewed = memo(() => {
    const shown = directory();
    const id = sessionId();
    return shown && id ? { sessionId: id, directory: shown } : null;
  }, (a, b) => a?.sessionId === b?.sessionId && a?.directory === b?.directory);
  followViewedChat(viewed, () => true);
  tellViewedMiniChat(viewed);
  const chatContext = memo(() => (draftOpen() ? draft().target === "chat" : isChatContext(sessionDirectory(), data.home())));
  const place = memo(
    () => {
      const id = sessionId() ?? "";
      return resolveSessionPlace({
        sessionId: id,
        sessionDirectory: sessionDirectory(),
        fallbackDirectory: (draftOpen() ? draftDirectoryOf(draft()) : null) ?? directory() ?? currentDirectory() ?? "",
        chatContext: chatContext(),
        ui: track(useSessionUIStore),
        attachment: track(useSessionWorktreeStore).getAttachment(id),
        projects: track(useProjectsStore),
        branches: data.branches(),
        home: data.home(),
      });
    },
    samePlace,
  );

  const renderable = memo(() => draftOpen() || row() !== undefined || (data.opened().session === sessionId() && data.opened().loaded));
  const timedOut = signal(false);
  effect(() => {
    if (renderable()) {
      timedOut.set(false);
      return;
    }
    const timer = setTimeout(() => timedOut.set(true), UNAVAILABLE_AFTER_MS);
    return () => clearTimeout(timer);
  });
  const contextUsage = memo(() => {
    const usage = workStatusContextUsage();
    const fill = usage?.reading?.fill;
    if (!usage || !fill || usage.reading?.sessionId !== sessionId()) return null;
    const limits = { contextLimit: usage.contextLimit, thresholdLimit: usage.reading.limit };
    if (fill.state === "compacted") return { state: fill.state, ...limits };
    return { ...fill, ...limits, percentage: usage.contextLimit > 0 ? Math.round((fill.totalTokens / usage.contextLimit) * 100) : 0 };
  });

  const switcherOpen = signal(false);
  const switcherSources = sessionSwitcherSources({
    enabled: switcherOpen,
    native: switcherNative(untracked(() => props.switcherNative)),
  });

  const exit = createDraftExit({ openedSession: () => data.opened().session || null, glides: () => false });
  const shownDraft = selectShownDraft();
  const draftKey = memo(() => shownDraft().draftId);
  const showsDraft = computed(() => draftOpen() || exit.exiting() || !sessionId());
  effect(() => {
    if (showsDraft()) untracked(() => props.onChatShown?.());
  });
  const body = () => showsDraft() ? (
    <MiniChatDraft testID={part(props.testID, "draft")} exiting={exit.exiting()}>
      {() => {
        void draftKey();
        return untracked(() => props.renderDraftComposer());
      }}
    </MiniChatDraft>
  ) : untracked(() => (
    <ChildOpensHere.Provider value={(id) => openSession(id, null)}>
      <ChatColumn
        data={data}
        testID={part(props.testID, "chat")}
        sessionId={sessionId()}
        directory={directory()}
        openSession={openSession}
        onFirstTranscriptFrame={props.onChatShown}
        renderComposer={props.renderComposer}
      />
    </ChildOpensHere.Provider>
  ));

  const actions = props.windowActions;
  return (
    <View testID={props.testID} class="relative h-full min-h-0 flex-col bg-background">
      <MiniChatLayout
        testID={part(props.testID, "layout")}
        mode={request.sessionId ? "session" : "draft"}
        macosMajor={props.macosMajor}
        windowControlsLayout={{ usesFramelessChrome: titleBarChrome() === "frameless", side: windowControlsSide() }}
        unavailable={timedOut() && !renderable()}
        unavailableTestID={part(props.testID, "unavailable")}
        session={session()}
        currentSessionId={sessionId()}
        currentDirectory={directory() ?? currentDirectory()}
        draftOpen={draftOpen()}
        draftProjectId={draft().selectedProjectId ?? null}
        isChatContext={chatContext()}
        sessionPlace={place()}
        contextUsage={contextUsage()}
        readPinned={actions?.readPinned}
        setPinned={actions?.setPinned}
        focusMain={actions?.focusMain}
        closeCurrentWindow={actions?.closeCurrentWindow}
        sessionSwitcher={{
          sources: switcherSources(),
          open: switcherOpen(),
          onOpenChange: (open) => switcherOpen.set(open),
        }}
        body={<>{body()}</>}
      />
    </View>
  );
}
