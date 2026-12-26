import { cleanup, effect, signal, untracked } from "nsh";
import { ServerSwitch, type ServerConnection } from "openchamber-native";

import { serverConnection } from "../../sources/native-signals";
import { switchRuntimeEndpoint } from "../../state/runtime-switch";

export { serverConnection };

const LOCAL_HOST_ID = "local";

export const onAnotherServer = (): boolean => untracked(() => !["", LOCAL_HOST_ID].includes(serverConnection().host));

const shown = signal<number | null>(untracked(serverConnection).number);
export const shownConnection = () => shown();

export function followServerConnection(): void {
  let applied = untracked(serverConnection).number;
  const apply = ({ number, key, server, files, ssh, leaving }: ServerConnection) => {
    if (leaving) {
      shown.set(null);
      const timer = setTimeout(() => ServerSwitch.left(), 0);
      cleanup(() => clearTimeout(timer));
      return;
    }
    if (number !== applied) {
      applied = number;
      switchRuntimeEndpoint({ apiBaseUrl: server, filesBaseUrl: files, runtimeKey: key, sshForwarded: ssh, instance: number });
    }
    shown.set(number);
  };
  effect(() => {
    const next = serverConnection();
    untracked(() => apply(next));
  });
}
