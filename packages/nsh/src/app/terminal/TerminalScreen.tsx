import { Workspace } from "openchamber-native";

import { getRegisteredRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";

import { TerminalScreenHost } from "./terminal-host";
import type { TerminalScreenProps, TerminalServerSessions } from "./terminal-host";

export type { TerminalScreenProps } from "./terminal-host";

const serverSessions: TerminalServerSessions = {
  revision: await Workspace.terminalRevision(),
  list: () => Workspace.terminalSessions(),
};

export function TerminalScreen(props: TerminalScreenProps) {
  return (
    <TerminalScreenHost
      directory={props.directory}
      visible={props.visible}
      mobile={props.mobile}
      onLastTabClosed={props.onLastTabClosed}
      testID={props.testID}
      terminalPreview={props.terminalPreview}
      registerCloseTabTarget={props.registerCloseTabTarget}
      attachTerminalSelection={props.attachTerminalSelection}
      terminal={() => getRegisteredRuntimeAPIs()?.terminal ?? null}
      serverSessions={serverSessions}
    />
  );
}
