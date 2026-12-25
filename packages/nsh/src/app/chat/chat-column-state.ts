import { effect, platform, signal, untracked, type ViewRef } from "nsh";

import { resolveChatPromptReadOnly } from "@/components/chat/chatPromptReadOnly";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useSnippetsStore } from "@/stores/useSnippetsStore";
import { useUIStore } from "@/stores/useUIStore";
import { applySessionActivityTimingMutations } from "@/sync/session-activity-timing";

import { createMessageContexts } from "../../chat/message-contexts";
import type { TranscriptView } from "../../chat/Transcript";
import { memo, select } from "../../state/bind";
import { setStreamingSession } from "../../state/sync-bridge";
import { createTranscriptStore } from "../../stores/transcript";
import { resolveParentSession, resolvePromptSession, type ChatData } from "./chat-data";
import type { ChatColumnProps } from "./ChatColumn";
import { createEntryPosition } from "./entry-position";
import { followLeadChat } from "./lead-history";
import { selectSpaceStopped } from "./saved-history";
import { createTurnState } from "./turn-state";

export function createChatColumn(props: ChatColumnProps & { data: ChatData }) {
  const data = props.data;
  const transcript = createTranscriptStore(data.source);
  const part = (name: string) => props.testID ? `${props.testID}-${name}` : undefined;
  const active = () => props.active ?? true;
  const hasSession = memo(() => props.sessionId !== null && props.sessionId !== "");
  const searchEnabled = select(useUIStore, (state) => state.messageSearchEnabled);
  const shortcutOverrides = select(useUIStore, (state) => state.shortcutOverrides);
  const timelineOpen = select(useUIStore, (state) => state.isTimelineDialogOpen);
  // React's isDesktopExpandedInput (ChatContainer): the expanded composer fills the column and
  // the transcript steps aside. Phones expand inside the composer instead.
  const expandedInput = select(useUIStore, (state) => state.isExpandedInput && platform.idiom !== "phone");
  const allowPromptingSubagents = select(useUIStore, (state) => state.allowPromptingSubagentSessions);
  const focused = signal(false);
  const pressedInside = signal(false);
  const atEnd = signal(true);
  const scrolledOffTop = signal(false);
  const timeFormat = select(useUIStore, (state) => state.timeFormatPreference);
  const snippets = select(useSnippetsStore, (state) => state.snippets);
  const timelineHasLayout = signal(false);
  const search = signal<{ sessionId: string; request: number } | null>(null);
  let request = 0;
  let shown: string | null = null;

  const opened = memo(() => data.opened().session);
  const loaded = memo(() => data.opened().loaded && data.opened().session === props.sessionId);
  const spaceStopped = selectSpaceStopped(() => props.directory);
  const holdsOtherChat = memo(() => spaceStopped() && opened() !== props.sessionId);
  const hasOlder = memo(() => loaded() && data.opened().hasOlder === true);
  const loadingOlder = memo(() => loaded() && data.opened().loadingOlder === true);
  const empty = memo(() => transcript.rows().length === 0);
  // A turn is in flight when the last conversation message is an assistant one without `completed`.
  // The engine's own busy change does not always reach the web transcript, while the streamed parts
  // always do, so this is the signal the transcript can be trusted for.
  const openTurnInFlight = memo(() => {
    if (holdsOtherChat()) return false;
    void transcript.rows();
    const last = transcript.lastConversationMessage();
    return last?.role === "assistant" && last.completed == null && !transcript.idleOnServer();
  });
  const working = memo(() => !holdsOtherChat() && (transcript.running() || openTurnInFlight()));
  // Publish it as the session status so the composer's Stop, the status row and the sidebar's
  // active-turn mark follow (the native session list can keep the row idle for a running turn).
  effect(() => {
    const sessionId = props.sessionId ?? null;
    const streaming = working() || openTurnInFlight();
    untracked(() => {
      setStreamingSession(sessionId, streaming);
      // The sidebar row's elapsed time reads React's activity-timing store, which React feeds from
      // its event layer; the transcript's own turn boundaries feed it here, so the active-turn
      // duration appears for a turn this client did not start.
      if (sessionId) applySessionActivityTimingMutations([{ type: "observe", sessionId, phase: streaming ? "active" : "settled" }]);
    });
    return () => {
      if (sessionId) untracked(() => setStreamingSession(sessionId, false));
    };
  });
  const contextsOf = createMessageContexts({
    sessionId: () => (loaded() ? props.sessionId : null),
    directory: () => props.directory,
    prompts: transcript.prompts,
    load: data.contexts,
  });
  const record = select(useGlobalSessionsStore, (state) => (props.sessionId ? state.entityById.get(props.sessionId) : undefined));
  const turn = createTurnState({
    data, transcript, loaded, working, record, sessionId: () => props.sessionId, directory: () => props.directory,
  });
  const parentSession = memo(
    () => resolveParentSession(data.sessions(), props.sessionId, props.directory, record()),
    (a, b) => a?.id === b?.id && a?.directory === b?.directory && a?.title === b?.title,
  );
  const promptSession = memo(
    () => resolvePromptSession(data.sessions(), props.sessionId, record()),
    (a, b) => a?.metadata === b?.metadata && a?.parentID === b?.parentID,
  );
  const initError = memo(() => {
    const message = data.connectionError();
    return message === null ? undefined : { type: "init" as const, message };
  });
  const promptReadOnly = memo(() => resolveChatPromptReadOnly(promptSession(), allowPromptingSubagents(), false));

  let view: TranscriptView | null = null;
  let composer: ViewRef | null = null;
  const entry = createEntryPosition({
    data, transcript, hasOlder, loaded,
    sessionId: () => props.sessionId,
    directory: () => props.directory,
    view: () => view,
    hasLayout: timelineHasLayout,
  });

  const { showsWork } = followLeadChat({ transcript, working, active, hasOlder, loadingOlder, sessionId: () => (loaded() ? props.sessionId : null), loadOlder: entry.loadOlder });

  return {
    entry, data, hasOlder, loadingOlder, part, transcript, contextsOf, promptSession, promptReadOnly, atEnd, scrolledOffTop, turn,
    working, opened, loaded, spaceStopped, hasSession, search, focused, pressedInside, active, searchEnabled, shortcutOverrides, empty,
    expandedInput, holdsOtherChat, timelineHasLayout, showsWork, record, timeFormat, parentSession, snippets, timelineOpen, initError,
    get view() { return view; },
    set view(value: typeof view) { view = value; },
    get composer() { return composer; },
    set composer(value: typeof composer) { composer = value; },
    get shown() { return shown; },
    set shown(value: typeof shown) { shown = value; },
    get request() { return request; },
    set request(value: typeof request) { request = value; },
  };
}

export type ChatColumnState = ReturnType<typeof createChatColumn>;
