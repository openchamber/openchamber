import { cleanup, host, keymap, signal, View } from "nsh";

import { useConfigStore } from "@/stores/useConfigStore";
import { useUIStore } from "@/stores/useUIStore";

import { showLocale } from "../../src/lib/i18n";
import { bridgeRuntimeAPIs } from "../../src/state/runtime-apis-bridge";
import { Button } from "../../src/ui/button";
import { MobileApp } from "../../src/ui/mobile-app";
import type { MobileAppHost } from "../../src/ui/mobile-app";
import { MOBILE_APP_ID, MOBILE_FIXTURE_MACHINE, mobileAppStates } from "../../src/ui/mobile-app.states";
import type { MobileFixture } from "../../src/ui/mobile-app.states";
import { probe } from "../probe";

const ID = MOBILE_APP_ID;

function Scene({ state }: { state: MobileFixture }) {
  const previous = useConfigStore.getState();
  const oldUI = useUIStore.getState();
  const api = bridgeRuntimeAPIs();
  useConfigStore.setState({
    isConnected: Boolean(state.connected),
    isInitialized: Boolean(state.connected || state.reconnecting),
    connectionPhase: state.reconnecting ? "reconnecting" : state.connected ? "connected" : "connecting",
  });
  useUIStore.setState({ isolatedSpacesEnabled: Boolean(state.spaces), overviewFeatureAvailable: true });
  cleanup(() => { useConfigStore.setState(previous); useUIStore.setState(oldUI); });
  type Navigation = Parameters<NonNullable<MobileAppHost["connectNavigation"]>>[0];
  let navigation: Navigation | null = null;
  const endpoint = signal(Boolean(state.endpoint));
  const runtime: MobileAppHost = {
    connectNavigation: (next) => { navigation = next; return () => { navigation = null; }; },
    onCancelConnection: () => { probe("cancel")(); endpoint.set(false); },
    onConnected: probe("connected"),
    onPanelVisibilityChange: (side, open) => probe(`panel:${side}:${open}`)(),
    setChatInsets: ({ left, right }) => probe(`insets:${left}:${right}`)(),
  };
  keymap.bind("f6", () => navigation?.back(), { when: "always" });
  return <View testID={`${ID}-frame`} style={{ width: state.width, height: state.height, direction: state.rtl ? "rtl" : "ltr" }}>
    {state.connected || state.reconnecting ? <View class="flex-row gap-1">
      <Button testID={`${ID}-sessions`} label="Open sessions" size="xs" onPress={() => navigation?.openSessions()} />
      <Button testID={`${ID}-open-workspace`} label="Open workspace" size="xs" onPress={() => navigation?.openWorkspace()} />
      <Button testID={`${ID}-settings`} label="Open settings" size="xs" onPress={() => navigation?.openSettings("nav")} />
    </View> : null}
    <View class="min-h-0 flex-1"><MobileApp testID={ID} apis={api} layout={state.layout} host={runtime}
      connection={{
        native: Boolean(state.native), hasRuntimeEndpoint: endpoint(), fontsReady: state.fontsReady !== false,
        showRecovery: state.recovery, autoConnectDone: !state.waiting, restoringSession: state.restore,
        autoConnectLabel: state.machine ? MOBILE_FIXTURE_MACHINE : null,
        notice: state.machine && !state.waiting ? { kind: "unreachable", label: MOBILE_FIXTURE_MACHINE } : null,
      }}
      configUpdating={state.updating} /></View>
  </View>;
}

export function MobileAppFixture() {
  const chosen = signal(mobileAppStates.find((state) => state.name === host.params.state) ?? mobileAppStates[0]);
  return <View testID="fixture" class="self-start items-start gap-2 bg-background">
    <View class="flex-row flex-wrap gap-1">
      {mobileAppStates.map((state) => <Button testID={`${ID}-state-${state.name}`} size="xs" label={state.name} onPress={() => chosen.set(state)} />)}
      <Button testID={`${ID}-arabic`} size="xs" label="العربية" onPress={() => void showLocale("ar")} />
    </View>
    {() => { const state = chosen(); return <Scene state={state} />; }}
  </View>;
}
