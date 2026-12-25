import "../../src/host/install";

import { mount, signal, Text, View } from "nsh";

import { dispatchToolViewEvent } from "@/lib/openchamberEvents";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { followFileRequests } from "../../src/app/mobile-shell/file-requests";
import { bridgeI18n } from "../../src/state/i18n-bridge";
import { MobileToaster } from "../../src/ui/mobile-toaster";

globalThis.fetch = async () => new Response("{}", { status: 503, headers: { "Content-Type": "application/json" } });

const session = (id: string, title: string, parentID?: string) => ({ id, title, parentID, directory: "/work/alpha", time: { created: 1, updated: 1 } });
const ask = (sessionId: string) => () => dispatchToolViewEvent({
  type: "openchamber:file-open-request",
  properties: { path: "/work/alpha/notes.md", directory: "/work/alpha", sessionId },
});

function App() {
  bridgeI18n();
  // SAFETY: a file request reads only id, title and parent of a session.
  useGlobalSessionsStore.getState().applySnapshot([session("ses_open", "Open chat"), session("ses_child", "Helper", "ses_open"), session("ses_other", "Other chat")] as never, []);
  useSessionUIStore.setState({
    currentSessionId: "ses_open",
    setCurrentSession: async (id: string | null) => { useSessionUIStore.setState({ currentSessionId: id }); },
  });
  const files = signal(0);
  const chats = signal(0);
  followFileRequests({ openFiles: () => files.update((count) => count + 1), showChat: () => chats.update((count) => count + 1) });
  return (
    <View class="h-[700px] w-[390px]">
      <View testID="child" class="h-6 w-20" onPress={ask("ses_child")} />
      <View testID="other" class="h-6 w-20" onPress={ask("ses_other")} />
      <Text>{`files:${files()} chats:${chats()}`}</Text>
      <MobileToaster />
    </View>
  );
}

mount(App);
