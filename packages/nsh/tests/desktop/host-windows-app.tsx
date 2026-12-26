import "../../src/host/install";

import { host, mount, signal, Text, untracked, View } from "nsh";
import { Window } from "nsh/desktop";
import { DesktopHosts } from "openchamber-native";

import { startDesktopShell, type DesktopArgs } from "../../src/desktop";
import { shellCommands } from "../../src/desktop/bridge";
import { OtherWindows } from "../../src/desktop/other-windows";
import { takeMessage, type TakeMessage } from "../../src/desktop/window-messages";

const lines = signal<string[]>([]);
const say = (line: string) => lines.set([...untracked(lines), line]);
for (const id of ["a", "b"]) DesktopHosts.saveHost(JSON.stringify({ id, label: id, url: `http://${id}.test`, clientToken: `token-${id}` }));

let started = 0;
let take: TakeMessage = () => undefined;
const shell = startDesktopShell({
  openHostWindow: (target) => others.openOnHost(target),
  openMiniChat: (target) => others.openMiniChat(target),
  dispatch: (windowId, event, detail) => say(`${windowId} ${event} ${JSON.stringify(detail)}`),
});
if (!shell) throw new Error("No desktop shell");
const others: OtherWindows = shell.otherWindows(() => new OtherWindows(shell, {
  start: (request) => {
    say(`start ${request}`);
    return ++started;
  },
  stop: () => undefined,
}, (heard) => { take = heard; }));

const steps: { window: string; command: string; args: DesktopArgs }[] = JSON.parse(String(host.params.steps));

async function run(): Promise<void> {
  let order = 1000;
  for (const { window, command, args } of steps) {
    if (command === "closes") {
      takeMessage(++order, Number(window.split("-").at(-1)), "", take);
      continue;
    }
    const answer = await shellCommands(shell, window).get(command)?.(args);
    if (answer !== null) say(`answer ${JSON.stringify(answer)}`);
  }
  say("done");
}

mount(() => (
  <Window id="main" title="OpenChamber">
    {() => <View testID="desktop-main"><Text>{lines().join("\n")}</Text></View>}
  </Window>
));
void run().catch((error: Error) => say(`failed:${error.message}`));
