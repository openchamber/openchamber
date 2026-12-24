import "../../src/host/install";

import { host, mount, View } from "nsh";
import { Transcript, type MessageShell } from "openchamber-native";

import { SideMessages } from "../../src/app/btw/LiveBtwBody";
import { initializeLocale } from "../../src/lib/i18n";
import { fixtureSource } from "../../src/sources/transcript-source";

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
  subscribeSide: recorded.subscribe,
});

mount(() => (
  <View class="flex-1 justify-end bg-background">
    <SideMessages testID="btw" sessionId={shell.id} directory="/work/app" boundaryMessageID={null} working={false} fill={host.params.fill === "yes"} />
  </View>
));
