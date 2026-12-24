import { cleanup, View } from "nsh";

import type { RuntimeAPIs } from "@/lib/api/types";

import { OpenCodeCompatibilityGate } from "./open-code-compatibility-gate";
import type { CompatibilityGateHost } from "./open-code-compatibility-gate";
import { ServerUnavailableScreen } from "./server-unavailable-screen";
import type { ServerUnavailableScreenProps } from "./server-unavailable-screen";
import { SessionAuthGate } from "./session-auth-gate";
import type { SessionAuthHost } from "./session-auth-gate";
import { VSCodeApp } from "./vs-code-app";

export type VSCodeEntryHost = {
  installPenDragRelay?: () => void | (() => void);
  initializePreferences?: (options: { logLabel: string }) => void;
  preloadMarkdownRenderer?: () => void;
  watchConnectionRecovery?: () => () => void;
  subscribeConnectionChange?: (recheck: () => void) => () => void;
};

export type VSCodeEntryOptions = {
  host?: VSCodeEntryHost;
  auth?: SessionAuthHost;
  compatibility?: CompatibilityGateHost;
  outage?: Omit<ServerUnavailableScreenProps, "apis" | "vsCode" | "testID">;
  app?: Omit<Parameters<typeof VSCodeApp>[0], "apis">;
  testID?: string;
};

const WEBVIEW_AUTH: SessionAuthHost = {
  skipAuth: true,
  checkStatus: async () => ({ kind: "error" }),
  submitPassword: async () => ({ kind: "error" }),
};

function VSCodeRoot(props: VSCodeEntryOptions & { apis: RuntimeAPIs }) {
  const stopPenRelay = props.host?.installPenDragRelay?.();
  if (stopPenRelay) cleanup(stopPenRelay);
  props.host?.initializePreferences?.({ logLabel: "[vscode-main]" });
  props.host?.preloadMarkdownRenderer?.();
  const stopRecovery = props.host?.watchConnectionRecovery?.();
  if (stopRecovery) cleanup(stopRecovery);
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  return (
    <View testID={props.testID} class="relative h-full min-h-0 w-full bg-background">
      <SessionAuthGate auth={props.auth ?? (props.apis.runtime.isVSCode ? WEBVIEW_AUTH : undefined)} testID={id("auth")}>
        <OpenCodeCompatibilityGate host={props.compatibility} subscribeForRecheck={props.host?.subscribeConnectionChange} showDesktopSwitcher={false} testID={id("compatibility")}>
          <VSCodeApp {...props.app} apis={props.apis} />
        </OpenCodeCompatibilityGate>
      </SessionAuthGate>
      <ServerUnavailableScreen {...props.outage} apis={props.apis} vsCode testID={id("outage")} />
    </View>
  );
}

export function renderVSCodeApp(apis: RuntimeAPIs, options?: VSCodeEntryOptions) {
  return <VSCodeRoot {...options} apis={apis} />;
}
