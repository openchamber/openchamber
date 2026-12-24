import { chatRootsForHome, confirmChatRoots } from "@/lib/chatDirectoryRoots";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { useSpaceArchivesStore } from "@/lib/spaces/space-archives";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { cleanup, host, platform, signal, View } from "nsh";

import { applyLocale, loadLocale, locale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { ChatView } from "../../src/ui/chat-view";
import {
  chatViewColumnStates,
  chatViewCurrentSession,
  chatViewDirectory,
  chatViewErrorState,
  chatViewRecoveredID,
  chatViewSwitchID,
  chatViewSwitchLabel,
  recoveredChatViewPin,
} from "../../src/ui/chat-view.states";
import { probe } from "../probe";

const lateHome = "/late-home";
const lateFolders = {
  chats: {
    directory: `${lateHome}/.config/openchamber/chats/one`,
    arrive: () => confirmChatRoots(getRuntimeKey(), chatRootsForHome({ home: lateHome })),
  },
  archive: {
    directory: "/late-archive",
    arrive: () => useSpaceArchivesStore.setState({
      byDirectory: new Map([["/late-archive", { spaceId: "late", name: "Late", directory: "/late-archive" }]]),
    }),
  },
};

function LateFolderChat(props: { folder: keyof typeof lateFolders }) {
  const { directory, arrive } = lateFolders[props.folder];
  return (
    <View class="items-start gap-3 bg-background text-foreground">
      <Button testID="chat-view-folder-arrives" label="Folder arrives" onPress={arrive} />
      <View style={{ width: 480, height: 192 }}>
        <ChatView pinnedSession={{ sessionId: "ses_chat_view_late", directory }} />
      </View>
    </View>
  );
}

export function ChatViewFixture() {
  const late = host.params.lateFolder;
  if (late === "chats" || late === "archive") return <LateFolderChat folder={late} />;
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const { currentSessionId, currentSessionDirectory, newSessionDraft } = useSessionUIStore.getState();
  useSessionUIStore.setState({
    currentSessionId: chatViewCurrentSession,
    currentSessionDirectory: chatViewDirectory,
    newSessionDraft: { ...newSessionDraft, open: false },
  });
  const previousLocale = locale();
  const ready = signal(false);
  let mounted = true;
  void loadLocale("ar").then(() => {
    if (!mounted) return;
    applyLocale("ar");
    ready.set(true);
  });
  cleanup(() => {
    mounted = false;
    useSessionUIStore.setState({ currentSessionId, currentSessionDirectory, newSessionDraft });
    applyLocale(previousLocale);
  });

  const switched = signal(false);
  const reportSwitch = probe(chatViewSwitchID);
  const error = chatViewErrorState;

  return (
    <View testID="fixture" class="self-start flex-row items-start gap-3 bg-background p-4 text-foreground antialiased" style={{ direction: "ltr" }}>
      {ready() ? <>
        <View class="items-start gap-3">
          <Button
            testID={chatViewSwitchID}
            variant="ghost"
            size="sm"
            label={t(chatViewSwitchLabel)}
            disabled={switched()}
            onPress={() => {
              reportSwitch();
              switched.set(true);
            }}
          />
          <View testID={switched() ? chatViewRecoveredID : error.id}
            style={{ width: error.width, height: error.height, direction: error.direction }}>
            <ChatView pinnedSession={switched() ? recoveredChatViewPin : error.props.pinnedSession} />
          </View>
        </View>
        <View class="items-start gap-3">
          {chatViewColumnStates.map(({ id, width, height, direction, props }) => (
            <View testID={id} style={{ width, height, direction }}>
              <ChatView {...props} registerParentSessionBack={props.readOnly ? (handler: (() => void) | null) => {
                probe(`${id}:parent:${handler ? "available" : "unavailable"}`)();
              } : undefined} />
            </View>
          ))}
        </View>
      </> : null}
    </View>
  );
}
