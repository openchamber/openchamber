import { untracked } from "nsh";
import type { JSX } from "nsh";
import { currentWindow, Window } from "nsh/desktop";

import { ComposerHost } from "../composer/ComposerHost";
import type { ChatComposerInput } from "../chat/ChatColumn";
import { MiniChatView } from "./MiniChatView";
import type { MiniChatWindowActions } from "./MiniChatView";
import { createNativeMiniChatData } from "./native-mini-chat-data";

export type MiniChatProps = {
  sessionId: string;
  directory: string | null;
  renderComposer?: (input: ChatComposerInput) => JSX.Element;
  macosMajor?: number;
  testID?: string;
};

const defaultComposer = (input: ChatComposerInput) => (
  <ComposerHost sessionId={input.sessionId()} directory={input.directory() ?? ""} draft={false}
    scrollToBottomOnSend={input.scrollToBottomOnSend} onFloatingPanelClearance={input.onFloatingPanelClearance} revertRow={input.revertRow} requests={input.requests} />
);

export function MiniChat(props: MiniChatProps) {
  const data = createNativeMiniChatData();
  const win = currentWindow();
  untracked(() => win.set({ level: "floating" }));

  const actions: MiniChatWindowActions = {
    setPinned: (pinned) => {
      win.set({ level: pinned ? "floating" : "normal" });
      return Promise.resolve();
    },
    focusMain: (request) => {
      const main = Window.get("main");
      if (!main || main.id === win.id) return Promise.resolve(false);
      if ("sessionId" in request && data.opened().session !== request.sessionId) data.openSession(request.sessionId);
      main.focus();
      return Promise.resolve(true);
    },
    closeCurrentWindow: () => win.close(),
  };

  return (
    <MiniChatView
      data={data}
      sessionId={props.sessionId}
      directory={props.directory}
      renderComposer={props.renderComposer ?? defaultComposer}
      windowActions={actions}
      macosMajor={props.macosMajor}
      testID={props.testID}
    />
  );
}
