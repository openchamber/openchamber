import "../../src/host/install";

import { mount, signal, Text, View } from "nsh";

import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useGitStore } from "@/stores/useGitStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { useRailChangedFiles } from "../../src/app/shell/rail-changed-files";
import { bridgePackagesUi } from "../../src/state/app-bridges";
import { useHook } from "../../src/state/hooks/use-hook";
import { Button } from "../../src/ui/button";

const DRAFT_FOLDER = "/chats/draft";
const CHAT_FOLDER = "/elsewhere";
const reads = signal<readonly string[]>([]);

useGitStore.setState({
  fetchStatus: async (directory) => {
    reads.update((list) => [...list, directory]);
    return false;
  },
});
useUIStore.setState({ workStatusPanelVisible: true, contextRailHiddenSurfaces: [] });
useSessionUIStore.setState((state) => ({
  currentSessionId: null,
  newSessionDraft: { ...state.newSessionDraft, open: true, target: "chat", directoryOverride: null, preparedChatDirectory: DRAFT_FOLDER },
}));

function openChat(cardFits: boolean) {
  const closed = useSessionUIStore.getState().newSessionDraft;
  // SAFETY: the effective directory reads only id and directory of a session.
  useGlobalSessionsStore.setState({ activeSessions: [{ id: "ses_1", title: "Chat", directory: CHAT_FOLDER, time: { created: 1, updated: 1 } }] as never });
  useSessionUIStore.setState({ currentSessionId: "ses_1", currentSessionDirectory: CHAT_FOLDER, newSessionDraft: { ...closed, open: false, preparedChatDirectory: null } });
  useUIStore.setState({ workStatusPanelVisible: false });
  if (cardFits) useUIStore.setState({ workStatusPanelVisible: true });
}

mount(() => {
  bridgePackagesUi();
  const count = useHook(() => useRailChangedFiles());
  return (
    <View class="flex-col bg-background">
      <Button testID="fits" label="Open a chat with room for the card" onPress={() => openChat(true)} />
      <Button testID="narrow" label="Open a chat without room for the card" onPress={() => openChat(false)} />
      <Text testID="reads">{`${count()} changed; read: ${[...new Set(reads())].join(", ") || "nothing"}`}</Text>
    </View>
  );
});
