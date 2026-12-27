import "../../src/host/install";

import { host, mount, View } from "nsh";
import { Transcript, type MessageShell } from "openchamber-native";

import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";

import { SideMessages } from "../../src/app/btw/LiveBtwBody";
import { ChatSurface } from "../../src/app/context-panel/chat-surface";
import { initializeLocale } from "../../src/lib/i18n";
import { fixtureSource } from "../../src/sources/transcript-source";
import { installComposerContextProviders } from "./composer-context-providers";
import { installComposerSync } from "./composer-sync";

void initializeLocale();

const recorded = fixtureSource({ dir: String(host.params.fixtures) });
const shell = recorded.open();
const messages = recorded.messages();
const [, prompt, next] = messages.filter((message) => message.role === "user");
const notice: MessageShell = {
  id: "msg_notice", role: "notice", created: prompt.created, parts: [],
  notice: JSON.stringify({ role: "synthetic", text: "Details", description: "Plugin notice", created: prompt.created }),
};
Object.assign(Transcript, {
  openSide: () => shell,
  // `upTo: "notice"` ends the chat with the turn the notice starts, before the long one with tool work.
  sideMessages: () => (host.params.upTo === "notice" ? messages.slice(0, messages.indexOf(next)) : messages)
    .map((message) => message === prompt ? notice : message),
  subscribeSide: (_inPanel: boolean, listener: Parameters<typeof recorded.subscribe>[0]) => recorded.subscribe(listener),
});

// `side`: the same chat in the context panel, as an ordinary chat or as another session's child.
const side = host.params.side;
if (side !== "no") {
  installComposerContextProviders();
  installComposerSync("/work/app");
}
if (side === "child") {
  const session = { id: shell.id, title: "Child", projectID: "project", parentID: "ses_parent", directory: "/work/app", time: { created: 1, updated: 1 } };
  useGlobalSessionsStore.setState({ entityById: new Map([[shell.id, session]]) });
}

mount(() => (
  <View class="flex-1 justify-end bg-background">
    {side === "no"
      ? <SideMessages testID="btw" sessionId={shell.id} directory="/work/app" boundaryMessageID={null} working={false} />
      : <ChatSurface testID="side" sessionId={shell.id} directory="/work/app" panelDirectory={() => "/work/app"} />}
  </View>
));
