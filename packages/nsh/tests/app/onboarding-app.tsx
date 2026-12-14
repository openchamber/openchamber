import "../../src/host/install";

import { host, mount, signal, Storage, View } from "nsh";
import type { LocalServer, Status } from "openchamber-native";
import { z } from "zod";

import { OnboardingHost } from "../../src/app/onboarding/onboarding-host";
import type { OnboardingConnection } from "../../src/app/onboarding/onboarding-host";

const params = z
  .object({
    connected: z.enum(["true", "false"]).catch("false"),
    down: z.enum(["true", "false"]).catch("false"),
    pinned: z.enum(["true", "false"]).catch("false"),
    failures: z.coerce.number().int().min(0).catch(0),
  })
  .parse(host.params);

const calls: string[] = [];
const record = (entry: string) => {
  calls.push(entry);
  void Storage.setItem("calls", JSON.stringify(calls));
};

const idle: Status = { state: "idle", server: "", project: "", error: "" };
const status = signal<Status>(
  params.down === "true"
    ? { state: "down", server: "http://10.0.0.9:3000/?token=secret", project: "", error: "connection refused" }
    : params.connected === "true"
      ? { state: "open", server: "http://127.0.0.1:4000", project: "", error: "" }
      : idle,
);
let failuresLeft = params.failures;

const connection: OnboardingConnection = {
  status,
  discoverLocal: async (): Promise<LocalServer> => {
    record("discover");
    if (failuresLeft > 0) {
      failuresLeft -= 1;
      throw new Error("no OpenChamber server answers");
    }
    return { server: "http://127.0.0.1:57123", token: "oc_client_test" };
  },
  connect: (server, project, token) => {
    record(`connect:${server ?? ""}:${project ?? ""}:${token ?? ""}`);
    status.set({ state: "connecting", server: server ?? "", project: project ?? "", error: "" });
  },
  pinnedBinary: () => (params.pinned === "true" ? "/opt/opencode/bin/opencode" : null),
  reloadConfig: async () => record("reload"),
  retry: () => record("retry"),
  useLocal: () => record("use-local"),
  redact: (url) => url.replace(/\?.*$/, "?token=***"),
};

mount(() => (
  <View class="flex-1">
    <OnboardingHost testID="onboarding" connection={connection} onConnected={() => record("connected")} />
    <View
      testID="external-connect"
      role="button"
      accessibilityLabel="Connect elsewhere"
      onPress={() => status.set({ state: "connecting", server: "http://10.0.0.2:3000", project: "", error: "" })}
      class="h-4 w-4"
    />
    <View
      testID="external-fail"
      role="button"
      accessibilityLabel="Fail the connection"
      onPress={() => status.set({ state: "down", server: "http://10.0.0.2:3000", project: "", error: "connection refused" })}
      class="h-4 w-4"
    />
  </View>
));
