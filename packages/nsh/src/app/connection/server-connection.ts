import { cleanup, effect, signal, untracked } from "nsh";
import { ServerSwitch, type ServerConnection } from "openchamber-native";

import { switchRuntimeEndpoint } from "../../state/runtime-switch";

export const serverConnection = await ServerSwitch.connection();

const LOCAL_HOST_ID = "local";

export const onAnotherServer = (): boolean => untracked(() => !["", LOCAL_HOST_ID].includes(serverConnection().host));

const shown = signal<number | null>(untracked(serverConnection).number);
export const shownConnection = () => shown();

export function followServerConnection(): void {
  let applied = untracked(serverConnection).number;
  const apply = ({ number, key, server, ssh, leaving }: ServerConnection) => {
    if (leaving) {
      shown.set(null);
      const timer = setTimeout(() => ServerSwitch.left(), 0);
      cleanup(() => clearTimeout(timer));
      return;
    }
    if (number !== applied) {
      applied = number;
      switchRuntimeEndpoint({ apiBaseUrl: server, runtimeKey: key, sshForwarded: ssh, instance: number });
    }
    shown.set(number);
  };
  effect(() => {
    const next = serverConnection();
    untracked(() => apply(next));
  });
}
