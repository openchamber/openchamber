import "../../src/host/install";

import { Storage, Text, View, mount, signal } from "nsh";
import { useEffect, useState } from "react";
import { App as CapacitorApp } from "@capacitor/app";
import { SecureStore } from "openchamber-native";

import { nativeSecure } from "@/apps/mobileSecureStorage";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { subscribeWorktreeTopologyRevalidation } from "@/hooks/worktreeTopologyRevalidation";
import { phoneAccountsOn, setPhoneAccountSwitch } from "@/lib/account/phoneAccountSwitch";
import { useDeviceInfo, useTabletLayout } from "@/lib/device";
import { isCapacitorApp } from "@/lib/platform";
import { onSurfaceAttentionChange } from "@/lib/surfaceAttention";
import { type FocusedField, clearFocusedIfHeldBy, setFocused } from "../../src/host/focus";
import { CapacitorException } from "../../src/host/capacitor/core";
import { useHook } from "../../src/state/hooks/use-hook";
import { restoreNativeErrors } from "../support/native-error";
import { RUNS_KEY } from "./seam-keys";

restoreNativeErrors(SecureStore);

const runs: Record<string, number> = {};
const log: string[] = [];

function ran(name: string) {
  runs[name] = (runs[name] ?? 0) + 1;
  void Storage.setItem(RUNS_KEY, JSON.stringify({ runs, log }));
}

function note(entry: string) {
  log.push(entry);
  void Storage.setItem(RUNS_KEY, JSON.stringify({ runs, log }));
}

const typed = signal("a");

function useAttention(): string {
  const [attended, setAttended] = useState(() => document.hasFocus());
  useEffect(() => onSurfaceAttentionChange(setAttended), []);
  return attended ? "attended" : "away";
}

function useReturnRefreshes(): number {
  const [count, setCount] = useState(0);
  useEffect(() => subscribeWorktreeTopologyRevalidation(() => setCount((value) => value + 1), "local", {
    subscribeEvents: () => () => undefined,
    getRuntimeKey: () => "local",
    now: () => Date.now(),
  }), []);
  return count;
}

let unsubscribeApp: (() => void) | undefined;
void CapacitorApp.addListener("appStateChange", (state) => note(`state:${state.isActive}`)).then((handle) => {
  unsubscribeApp = () => void handle.remove();
});
void CapacitorApp.addListener("appUrlOpen", (open) => note(`url:${open.url}`));
addEventListener("popstate", () => note(`popstate:${location.pathname}`));
void unsubscribeApp;

function Button(props: { id: string; onPress: () => void }) {
  return (
    <View testID={props.id} role="button" accessibilityLabel={props.id} onPress={props.onPress}>
      <Text>{props.id}</Text>
    </View>
  );
}

function Hosts() {
  const device = useHook(() => {
    ran("device");
    const info = useDeviceInfo();
    return `${info.deviceType}:${info.screenWidth}:${info.hasTouchInput ? "touch" : "pointer"}`;
  });
  const tablet = useHook(() => {
    ran("tablet");
    return useTabletLayout().enabled ? "tablet" : "no-tablet";
  });
  const debounced = useHook(() => {
    ran("debounce");
    return useDebouncedValue(typed(), 200);
  });
  const attention = useHook(() => {
    ran("attention");
    return useAttention();
  });
  const refreshes = useHook(() => {
    ran("returns");
    return String(useReturnRefreshes());
  });
  return (
    <View>
      <Text testID="device">{device()}</Text>
      <Text testID="tablet">{tablet()}</Text>
      <Text testID="debounced">{debounced()}</Text>
      <Text testID="attention">{attention()}</Text>
      <Text testID="refreshes">{refreshes()}</Text>
      <Text testID="capacitor">{String(isCapacitorApp())}</Text>
      <Text testID="origin">{location.origin}</Text>
    </View>
  );
}

const draft: FocusedField = {
  kind: "textarea",
  value: "hello",
  selectionStart: 2,
  selectionEnd: 4,
  blur: () => {
    note("blur:draft");
    clearFocusedIfHeldBy(draft);
  },
};
const search: FocusedField = { kind: "input", value: "", selectionStart: 0, selectionEnd: 0, blur: () => clearFocusedIfHeldBy(search) };
let seenActive: typeof document.activeElement = null;

function probeActive() {
  const active = document.activeElement;
  if (active) {
    active.selectionStart = 0;
    active.setSelectionRange(0, 0);
    if (active.closest(".oc-mobile-app-shell") !== null || !active.contains(active)) note("tree:wrong");
  }
  note(active ? `active:${active.tagName}:${active.value}:${active.selectionStart}-${active.selectionEnd}:${active === seenActive ? "same" : "new"}` : "active:none");
  seenActive = active;
}

async function probePhoneAccount() {
  setPhoneAccountSwitch(null);
  const before = phoneAccountsOn();
  setPhoneAccountSwitch("https://test.openchamber.dev");
  note(`accounts:${before}:${phoneAccountsOn()}`);
  try {
    await nativeSecure.internalGetItem({ prefixedKey: "fixture", sync: false });
    note("keychain:unexpected-success");
  } catch (error) {
    note(`keychain:${error instanceof CapacitorException ? error.code : "unexpected-error"}`);
  }
}

mount(() => (
  <View>
    <Hosts />
    <Button id="type" onPress={() => typed.set(`${typed()}b`)} />
    <Button id="navigate" onPress={() => location.assign("/session/42")} />
    <Button id="external" onPress={() => location.assign("https://example.com/docs")} />
    <Button id="back" onPress={() => history.back()} />
    <Button id="focus-draft" onPress={() => setFocused(draft)} />
    <Button id="focus-search" onPress={() => setFocused(search)} />
    <Button id="stale-clear-draft" onPress={() => clearFocusedIfHeldBy(draft)} />
    <Button id="blur-active" onPress={() => document.activeElement?.blur()} />
    <Button id="probe-active" onPress={probeActive} />
    <Button id="probe-phone-account" onPress={() => void probePhoneAccount()} />
  </View>
));
