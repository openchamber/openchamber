import "../../src/host/install";

import { host, mount, signal, Text, View } from "nsh";

import { opencodeClient } from "@/lib/opencode/client";
import { applyBackgroundShellEvents } from "@/sync/background-shells";

import { ChatScreen } from "../../src/chat/ChatScreen";
import { initializeLocale } from "../../src/lib/i18n";
import { fixtureSource } from "../../src/sources/transcript-source";
import { Button } from "../../src/ui/button";
import { Toaster } from "../../src/ui/sonner";

void initializeLocale();

const calls = signal<string[]>([]);
const note = (call: string) => calls.set([...calls(), call]);
let fail: (() => void) | undefined;

opencodeClient.getActiveSessionStatuses = async () => ({ ses_shells: { type: "busy" } });
opencodeClient.readShellOutput = async (id, _directory, cursor) => ({ output: cursor ? "" : `${id} prints`, cursor: 1, skipped: false });
opencodeClient.backgroundSessionWork = async (sessionID, directory) => { note(`move ${sessionID} ${directory}`); };
opencodeClient.stopBackgroundShells = ({ sessionID, sessionDirectory, shells }) => {
  note(`stop ${sessionID} ${sessionDirectory} ${shells.map((shell) => `${shell.shellID} ${shell.shellDirectory} ${shell.command}`).join()}`);
  return new Promise((_, reject) => { fail = () => reject(new Error("refused")); });
};
for (const name of ["waited", "moved", "own"]) {
  applyBackgroundShellEvents("/project/inner", [{
    type: "shell.started",
    properties: { shell: { id: `shell_${name}`, sessionID: "ses_shells", command: `watch ${name}`, file: "", startedAt: 1796858578000 } },
  }]);
}
const settle = () => applyBackgroundShellEvents("/project/inner", [{
  type: "message.tool.transition",
  properties: {
    sessionID: "ses_shells", messageID: "msg_02", partID: "sh_waited",
    transition: { kind: "success", time: 1796858579000, output: "", metadata: { status: "running", shellID: "shell_waited" } },
  },
}]);

mount(() => (
  <View class="flex-1 bg-background">
    <Button testID="settle" label="Move it" onPress={settle} />
    <Button testID="fail" label="Fail the stop" onPress={() => fail?.()} />
    <Text testID="calls">{calls().join(", ")}</Text>
    <ChatScreen source={fixtureSource({ dir: String(host.params.fixtures) })} />
    <Toaster />
  </View>
));
