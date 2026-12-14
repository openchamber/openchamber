import { host, platform, signal, View } from "nsh";

import { createWebAPIs } from "@web/api";
import { CompatibleApp } from "../../src/ui/app";
import { appFixtureState, appStates } from "../../src/ui/app.states";
import { Button } from "../../src/ui/button";
import { requestsFixture, requestsSnapshotOf, streamCounters, streamSnapshotOf } from "../../src/ui/memory-debug/memory-debug.states";
import { probe } from "../probe";

const web = createWebAPIs();
const noVersion = async () => null;

export function CompatibleAppFixture() {
  const { id, props, width, height, direction } = appStates.find(({ id }) => id === host.params.case) ?? appFixtureState();
  const apis = props.vscode ? { ...web, runtime: { ...web.runtime, isVSCode: true } } : web;
  const exhausted = signal(props.initRetryExhausted);
  const about = signal(Boolean(props.about));
  const memory = signal(Boolean(props.memory));
  const retry = async () => {
    probe(`${id}:retry`)();
    exhausted.set(false);
    await new Promise<void>((resolve) => setTimeout(resolve, 200));
    exhausted.set(true);
  };
  const { incompatible, initializationRecovery } = props;
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start bg-background text-foreground" style={{ width, height, direction }}>
      {props.about ? <Button testID={`${id}-about-trigger`} size="xs" variant="ghost" label="Open About" onPress={() => about.set(true)} /> : null}
      {props.memory ? <Button testID={`${id}-memory-trigger`} size="xs" variant="ghost" label="Toggle memory debug" onPress={() => memory.set(!memory())} /> : null}
      <View class="min-h-0 flex-1">
        <CompatibleApp
          {...props}
          testID={id}
          apis={apis}
          bootView={props.bootView}
          initRetryExhausted={exhausted()}
          initializationRecovery={initializationRecovery}
          retryInitialization={retry}
          dismissDesktopBoot={probe(`${id}:boot-dismiss`)}
          mountApp={() => { probe(`${id}:mounted`)(); }}
          compatibilityProps={{
            testID: `${id}-compatibility`,
            host: {
              takeCompatibilityCheck: async () => incompatible ?? null,
              runCompatibilityCheck: async () => incompatible ?? null,
              recoverOpenCode: async () => {
                probe(`${id}:compatibility-recheck`)();
                if (incompatible) return { state: "incompatible", compatibility: incompatible };
                return { state: "recovered" };
              },
              reload: probe(`${id}:reload`),
            },
          }}
          aboutProps={props.about ? {
            open: about(), onOpenChange: about.set,
            serverVersion: noVersion, desktopVersion: noVersion, openCodeVersion: noVersion,
            strings: {
              chamberVersion: (version: string) => `OpenChamber version ${version}`, codeVersion: (version: string) => `OpenCode version ${version}`,
              unknown: "unknown", copy: "Copy diagnostics", copied: "Diagnostics copied", preparing: "Preparing diagnostics...",
              description: "Includes OpenChamber state, OpenCode health, directories, and projects.", footer: "Made with love for the community", logo: "OpenChamber logo",
            },
          } : undefined}
          memoryDebugProps={memory() ? {
            onClose: () => memory.set(false), currentSessionId: null, sessions: [], messages: {}, sessionMemoryState: {},
            totalGitHubRequests: 0, streamSnapshot: streamSnapshotOf(streamCounters), vscodeStreamSnapshot: streamSnapshotOf(streamCounters),
            requestsSnapshot: requestsSnapshotOf(requestsFixture),
          } : undefined}
        />
      </View>
    </View>
  );
}
