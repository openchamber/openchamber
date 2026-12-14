import { cleanup, effect, signal, View } from "nsh";
import type { Accessor } from "nsh";
import type { LocalServer, Status } from "openchamber-native";

import { windowDragEnabled } from "../../host/title-bar";
import { ChooserScreen } from "../../ui/chooser-screen";
import { DesktopConnectionRecovery } from "../../ui/desktop-connection-recovery";

export type OnboardingConnection = {
  status: Accessor<Status>;
  discoverLocal: () => Promise<LocalServer>;
  connect: (server?: string | null, project?: string | null, token?: string | null) => void;
  pinnedBinary: Accessor<string | null>;
  reloadConfig: () => Promise<void>;
  retry: () => void;
  useLocal: () => void;
  redact: (url: string) => string;
};

export type OnboardingHostProps = {
  onConnected: () => void;
  connection: OnboardingConnection;
  testID?: string;
};

const part = (id: string | undefined, name: string) => (id ? `${id}-${name}` : undefined);

export const connectionFailed = (status: Status) => status.state === "down";

export const hasConnection = (status: Status) => !(status.state === "idle" && status.server === "") && !connectionFailed(status);

export function OnboardingHost(props: OnboardingHostProps) {
  const connection = props.connection;
  const initial = connection.status();
  const phase = signal<"looking" | "chooser" | "connected" | "recovery">(
    connectionFailed(initial) ? "recovery" : hasConnection(initial) ? "connected" : "looking",
  );
  let disposed = false;
  let announced = false;
  cleanup(() => {
    disposed = true;
  });

  const announce = () => {
    if (disposed || announced) return;
    announced = true;
    phase.set("connected");
    props.onConnected();
  };

  const connectLocal = async (): Promise<boolean> => {
    if (hasConnection(connection.status())) return true;
    if (connectionFailed(connection.status())) return false;
    let found: LocalServer;
    try {
      found = await connection.discoverLocal();
    } catch {
      return false;
    }
    if (disposed) return false;
    if (connectionFailed(connection.status())) return false;
    if (!hasConnection(connection.status())) connection.connect(found.server, null, found.token || null);
    return true;
  };

  effect(() => {
    const current = connection.status();
    if (hasConnection(current)) announce();
    else if (connectionFailed(current) && !announced && !disposed) phase.set("recovery");
  });

  if (phase() === "looking") {
    void connectLocal().then((connected) => {
      if (connected) announce();
      else if (!disposed && !announced && phase() === "looking") phase.set("chooser");
    });
  }

  return () => {
    const current = phase();
    if (current === "chooser") {
      return (
        <View testID={props.testID} desktop={{ windowDrag: windowDragEnabled() }} class="flex-1 bg-background text-foreground">
          <ChooserScreen
            testID={part(props.testID, "chooser")}
            localAvailable
            onCliAvailable={announce}
            checkCliAvailability={connectLocal}
            reloadConfig={connection.reloadConfig}
            pinnedBinary={connection.pinnedBinary()}
          />
        </View>
      );
    }
    if (current === "recovery") {
      const server = connection.status().server;
      const redacted = connection.redact(server);
      return (
        <View testID={props.testID} desktop={{ windowDrag: windowDragEnabled() }} class="flex-1 bg-background text-foreground">
          <DesktopConnectionRecovery
            testID={part(props.testID, "recovery")}
            variant="remote-unreachable"
            hostUrl={server}
            descriptionHost={redacted}
            redactedHostUrl={redacted}
            onRetry={() => connection.retry()}
            onUseLocal={() => connection.useLocal()}
          />
        </View>
      );
    }
    return <View testID={part(props.testID, current)} desktop={{ windowDrag: windowDragEnabled() }} class="flex-1 bg-background" />;
  };
}
