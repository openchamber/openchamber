import { effect, signal, untracked, View } from "nsh";
import type { JSX } from "nsh";

import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { useSessionWorktreeStore } from "@/sync/session-worktree-store";

import { memo, track } from "../../state/bind";
import { MiniChatLayout } from "../../ui/mini-chat-layout";
import type { MiniChatLayoutProps } from "../../ui/mini-chat-layout";
import { ChatColumn } from "../chat/ChatColumn";
import { TakesAppInput } from "../composer/composer-focus";
import { sessionSwitcherSources, switcherNative } from "../session-switcher";
import type { SwitcherNative } from "../session-switcher";
import type { ChatComposerInput } from "../chat/ChatColumn";
import { followViewedChat } from "../viewed-chats";
import { ChildOpensHere } from "../surfaces/open-child";
import { findSession, isChatContext, resolveSessionPlace, samePlace, UNAVAILABLE_AFTER_MS } from "./mini-chat-data";
import type { MiniChatData } from "./mini-chat-data";

export type MiniChatWindowActions = Pick<MiniChatLayoutProps, "readPinned" | "setPinned" | "focusMain" | "closeCurrentWindow">;

export type MiniChatViewProps = {
  sessionId: string;
  directory: string | null;
  renderComposer?: (input: ChatComposerInput) => JSX.Element;
  windowActions?: MiniChatWindowActions;
  switcherNative?: SwitcherNative;
  macosMajor?: number;
  testID?: string;
};

const part = (root: string | undefined, name: string) => (root ? `${root}-${name}` : undefined);

export function MiniChatView(props: MiniChatViewProps & { data: MiniChatData }) {
  const data = props.data;
  const sessionId = signal(untracked(() => props.sessionId));
  effect(() => {
    const next = props.sessionId;
    untracked(() => sessionId.set(next));
  });
  const row = memo(() => findSession(data.sessions(), sessionId()));
  const sessionDirectory = memo(() => row()?.directory ?? null);
  const directory = () => sessionDirectory() ?? props.directory;
  const session = memo(
    () => {
      const current = row();
      return current ? { title: current.title, directory: current.directory ?? null } : null;
    },
    (a, b) => a === b || (!!a && !!b && a.title === b.title && a.directory === b.directory),
  );
  const viewed = memo(() => {
    const shown = directory();
    return shown ? { sessionId: sessionId(), directory: shown } : null;
  }, (a, b) => a?.sessionId === b?.sessionId && a?.directory === b?.directory);
  followViewedChat(viewed, () => true);
  const chatContext = memo(() => isChatContext(sessionDirectory(), data.home()));
  const place = memo(
    () => resolveSessionPlace({
      sessionId: sessionId(),
      sessionDirectory: sessionDirectory(),
      fallbackDirectory: props.directory ?? "",
      chatContext: chatContext(),
      ui: track(useSessionUIStore),
      attachment: track(useSessionWorktreeStore).getAttachment(sessionId()),
      projects: track(useProjectsStore),
      branches: data.branches(),
      home: data.home(),
    }),
    samePlace,
  );

  const renderable = memo(() => row() !== undefined || (data.opened().session === sessionId() && data.opened().loaded));
  const timedOut = signal(false);
  effect(() => {
    if (renderable()) {
      timedOut.set(false);
      return;
    }
    const timer = setTimeout(() => timedOut.set(true), UNAVAILABLE_AFTER_MS);
    return () => clearTimeout(timer);
  });
  const unavailable = () => timedOut() && !renderable();

  const switcherOpen = signal(false);
  const switcherSources = sessionSwitcherSources({
    enabled: switcherOpen,
    native: switcherNative(untracked(() => props.switcherNative)),
    currentSessionId: sessionId,
  });

  const actions = props.windowActions;
  return (
    <View testID={props.testID} class="relative h-full min-h-0 flex-col bg-background">
      <MiniChatLayout
        testID={part(props.testID, "layout")}
        mode="session"
        macosMajor={props.macosMajor}
        unavailable={unavailable()}
        unavailableTestID={part(props.testID, "unavailable")}
        session={session()}
        currentSessionId={sessionId()}
        currentDirectory={props.directory}
        draftOpen={false}
        draftProjectId={null}
        isChatContext={chatContext()}
        sessionPlace={place()}
        readPinned={actions?.readPinned}
        setPinned={actions?.setPinned}
        focusMain={actions?.focusMain}
        closeCurrentWindow={actions?.closeCurrentWindow}
        sessionSwitcher={{
          sources: switcherSources(),
          open: switcherOpen(),
          onOpenChange: (open) => switcherOpen.set(open),
          currentSessionId: sessionId(),
          onSelectSession: (id) => sessionId.set(id),
        }}
        body={(
          <TakesAppInput.Provider value={false}>
            <ChildOpensHere.Provider value={(id) => sessionId.set(id)}>
              <ChatColumn
                standalone
                data={data}
                testID={part(props.testID, "chat")}
                sessionId={sessionId()}
                directory={directory()}
                openSession={(id) => sessionId.set(id)}
                renderComposer={props.renderComposer}
              />
            </ChildOpensHere.Provider>
          </TakesAppInput.Provider>
        )}
      />
    </View>
  );
}
