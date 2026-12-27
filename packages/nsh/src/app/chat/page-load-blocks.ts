import { effect, untracked, type Accessor } from "nsh";
import { Transcript, type MessageShell } from "openchamber-native";

import { transcript } from "../../sources/desktop-data";
import { loadReplyUiBlockRenderer } from "../../ui/reply-ui-block-renderer";

type FirstHistory = {
  opened: Accessor<{ session: string; loaded: boolean }>;
  messages: () => Pick<MessageShell, "parts">[];
};

const live: FirstHistory = {
  opened: transcript,
  messages: () => {
    Transcript.openLive();
    return Transcript.messages();
  },
};

export function loadBlocksOfFirstHistory(id: string, history = live): void {
  let read = false;
  effect(() => {
    const { session, loaded } = history.opened();
    if (read || session !== id || !loaded) return;
    read = true;
    untracked(() => {
      if (history.messages().some((message) => message.parts.some((part) => part.hasUiBlock))) loadReplyUiBlockRenderer();
    });
  });
}
