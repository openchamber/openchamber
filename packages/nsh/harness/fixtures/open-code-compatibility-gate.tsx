import { cleanup, host, signal, Text, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { getRuntimeApiBaseUrl, getRuntimeKey, switchRuntimeEndpoint } from "../../src/state/runtime-switch";
import { Button } from "../../src/ui/button";
import { OpenCodeCompatibilityGate } from "../../src/ui/open-code-compatibility-gate";
import type { CompatibilityGateHost } from "../../src/ui/open-code-compatibility-gate";
import { compatibilityGate, gateStates, GATE_ID, REMOTE_V1, UPDATED_V1, V2 } from "../../src/ui/open-code-compatibility-gate.states";
import type { CompatibilityFixtureState } from "../../src/ui/open-code-compatibility-gate.states";
import { probe } from "../probe";

function Application() {
  probe("app-mounted")();
  return <Text testID={`${GATE_ID}-app`}>Application mounted</Text>;
}

function Scenario(props: { state: CompatibilityFixtureState }) {
  const state = props.state;
  const enabled = signal(state.enabled ?? true);
  const verdict = compatibilityGate<typeof V2>();
  const recovery = compatibilityGate<Awaited<ReturnType<CompatibilityGateHost["recoverOpenCode"]>>>();
  const listeners = new Set<() => void>();
  const initial = state.initial;
  let first = true;
  let next = initial;
  let switched = false;
  let operation = state.recovery;
  const initialRead = async () => {
    if (state.desktop) probe("native-readiness")();
    if (state.desktop === "ready") return null;
    if (state.desktop === "pending") return verdict.promise;
    if (state.prefetch !== "ready") probe("compatibility-http")();
    if (state.prefetch === "failed") probe("prefetch-http-401")();
    if (state.prefetch === "ready") probe("prefetched-http-consumed")();
    if (state.pending) return verdict.promise;
    if (state.readFails) throw new Error("Connection unavailable");
    if (state.unavailable) return { ...initial, state: "unavailable" as const, version: null };
    return initial;
  };
  const runtime: CompatibilityGateHost = {
    takeCompatibilityCheck: async () => {
      if (!first) {
        probe("compatibility-http")();
        return next;
      }
      first = false;
      return initialRead();
    },
    runCompatibilityCheck: async () => {
      probe("compatibility-http")();
      return next;
    },
    recoverOpenCode: async (action) => {
      probe(`recovery:${action}`)();
      if (operation === "fail" || operation === "unavailable") throw new Error("Recovery failed");
      if (operation === "restart") probe("restart-requested")();
      if (operation === "install" || operation === "hold" || operation === "restart") return recovery.promise;
      return { state: "incompatible", compatibility: UPDATED_V1 };
    },
    reload: probe("reload"),
    dismissInitialLoading: probe("dismiss-loading"),
  };
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  };
  const reconnect = (value: typeof V2) => {
    next = value;
    for (const recheck of listeners) recheck();
  };
  const switchEndpoint = () => {
    if (switched) return;
    switched = true;
    next = REMOTE_V1;
    switchRuntimeEndpoint({ apiBaseUrl: "https://remote.example.test", runtimeKey: "compatibility-fixture-remote" });
  };

  return (
    <View class="gap-2">
      <View class="flex-row flex-wrap gap-1">
        <Button testID={`${GATE_ID}-enable`} label="Enable" size="xs" onPress={() => enabled.set(true)} />
        <Button testID={`${GATE_ID}-disable`} label="Disable" size="xs" onPress={() => enabled.set(false)} />
        <Button testID={`${GATE_ID}-complete-check`} label="Complete check" size="xs" onPress={() => verdict.finish(V2)} />
        <Button testID={`${GATE_ID}-connect-v1`} label="Connect to v1" size="xs" onPress={() => reconnect(REMOTE_V1)} />
        <Button testID={`${GATE_ID}-connect-v2`} label="Connect to v2" size="xs" onPress={() => reconnect(V2)} />
        <Button testID={`${GATE_ID}-switch-runtime`} label="Switch runtime" size="xs" onPress={switchEndpoint} />
        <Button testID={`${GATE_ID}-complete-recovery`} label="Complete recovery" size="xs" onPress={() => recovery.finish({ state: "recovered" })} />
        <Button testID={`${GATE_ID}-complete-stale-recovery`} label="Complete stale recovery" size="xs" onPress={() => recovery.finish({ state: "incompatible", compatibility: UPDATED_V1 })} />
        <Button testID={`${GATE_ID}-retry-ready`} label="Allow retry" size="xs" onPress={() => { operation = undefined; }} />
      </View>
      <View testID={`${GATE_ID}-frame`} style={{ width: state.width ?? 490, height: 540, direction: state.rtl ? "rtl" : "ltr" }}>
        <OpenCodeCompatibilityGate testID={GATE_ID} enabled={enabled()} host={runtime} subscribeForRecheck={subscribe} showDesktopSwitcher={Boolean(state.desktop)}>
          {() => <Application />}
        </OpenCodeCompatibilityGate>
      </View>
    </View>
  );
}

export function OpenCodeCompatibilityGateFixture() {
  const state = signal(gateStates.find((entry) => entry.id === host.params.state) ?? gateStates[0]);
  const apiBaseUrl = getRuntimeApiBaseUrl();
  const runtimeKey = getRuntimeKey();
  cleanup(() => {
    if (getRuntimeKey() !== runtimeKey) switchRuntimeEndpoint({ apiBaseUrl, runtimeKey });
  });
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      <View class="flex-row flex-wrap gap-1">
        {gateStates.map((entry) => <Button testID={`${GATE_ID}-state-${entry.id}`} label={entry.id} size="xs" onPress={() => state.set(entry)} />)}
        <Button testID={`${GATE_ID}-arabic`} label="العربية" size="xs" onPress={() => void showLocale("ar")} />
      </View>
      {() => {
        const current = state();
        return <Scenario state={current} />;
      }}
    </View>
  );
}
