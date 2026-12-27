import { cleanup } from "nsh";
import { Data } from "openchamber-native";

import { isOpencodeNotFound, opencodeClient } from "@/lib/opencode/client";

import type { TranscriptView } from "../../chat/Transcript";
import type { TranscriptStore } from "../../stores/transcript";
import { createChatSearch } from "../chat/chat-search";
import { createMessageLoad, loadOlderUntil } from "../chat/load-until";
import { createSearchScrollNode } from "../chat/search-scroll-node";

const sideHistory = await Data.sideHistory(true);

export function createSideSearch(store: TranscriptStore, sessionId: string, directory: string, testID?: string) {
  let view: TranscriptView | null = null;
  const load = createMessageLoad();
  cleanup(load.forget);
  const followed = () => sideHistory().session === sessionId;
  const hasOlder = () => followed() && sideHistory().hasOlder;
  const loading = () => followed() && sideHistory().loadingOlder;
  const history = {
    sessionId: () => sessionId,
    waiting: () => followed() && (!sideHistory().loaded || sideHistory().loadingOlder),
    hasOlder,
    loadOlder: (id: string) => Data.loadOlderSide(true, id),
    firstMessageId: store.firstMessageId,
  };
  const search = createChatSearch({
    sessionId: () => sessionId,
    besideSession: sessionId,
    active: () => true,
    scrollNode: createSearchScrollNode({
      transcript: store,
      sessionId: () => sessionId,
      view: () => view,
      loadUntilMessage: (messageId, on) => load.start(async (isCurrent) => {
        const missing = await opencodeClient.getSessionMessage(sessionId, messageId, directory).then(() => false, isOpencodeNotFound);
        return !missing && loadOlderUntil(history, () => store.rowOfMessage(messageId) >= 0, Infinity, () => isCurrent() && followed());
      }, on),
    }),
    onTakeViewport: load.interrupt,
    testID: testID ? `${testID}-search` : undefined,
  });
  return {
    ...search,
    onUserScroll: load.interrupt,
    onView: (next: TranscriptView | null) => {
      view = next;
    },
    history: {
      hasOlder,
      loading,
      loadOlder: () => {
        if (!hasOlder() || loading()) return;
        load.interrupt();
        void Data.loadOlderSide(true, sessionId).catch((error) => console.warn("[history] Could not load older messages:", error));
      },
      testID: testID ? `${testID}-load-older` : undefined,
    },
  };
}
