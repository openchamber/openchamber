import "../../src/host/install";

import { host, mount, signal, Text, View } from "nsh";

import { opencodeClient } from "@/lib/opencode/client";
import { useGlobalSessionStatusStore } from "@/sync/global-session-status";

import { ChatScreen } from "../../src/chat/ChatScreen";
import { initializeLocale } from "../../src/lib/i18n";
import { fixtureSource } from "../../src/sources/transcript-source";
import { track } from "../../src/state/bind";
import { Button } from "../../src/ui/button";
import { Toaster } from "../../src/ui/sonner";

void initializeLocale();

const calls = signal<string[]>([]);
let fail: (() => void) | undefined;
opencodeClient.getActiveSessionStatuses = async () => host.params.active === "unknown"
  ? null : { ses_running: { type: "busy" }, ses_elsewhere: { type: "busy" } };
opencodeClient.stopSubagent = ({ sessionID, childSessionID, description }) => {
  calls.set([...calls(), `${sessionID} ${childSessionID} ${description}`]);
  return new Promise((_, reject) => { fail = () => reject(new Error("refused")); });
};

mount(() => (
  <View class="flex-1 bg-background">
    <Button testID="fail" label="Fail the stop" onPress={() => fail?.()} />
    <Text testID="calls">{calls().join(", ")}</Text>
    <Text testID="active">{[...track(useGlobalSessionStatusStore).activeSessionIds].join(", ")}</Text>
    <ChatScreen source={fixtureSource({ dir: String(host.params.fixtures) })} />
    <Toaster />
  </View>
));
