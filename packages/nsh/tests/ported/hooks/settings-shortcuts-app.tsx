import { mount, signal, Storage, Text, View } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { SettingsShortcutHostContext, useSettingsKeyboardShortcuts } from "../../../src/ported/hooks/useSettingsKeyboardShortcuts";
import type { SettingsShortcutHost } from "../../../src/ported/hooks/useSettingsKeyboardShortcuts";
import { provide, useHook } from "../../../src/state/hooks/use-hook";

function SettingsShortcutsApp() {
  useUIStore.getState().setSettingsDialogOpen(true);
  const binding = signal("mod+comma");
  const prefix = signal(false);
  let settingsAction: Parameters<SettingsShortcutHost["bindSettingsAction"]>[0] | undefined;
  let escapeAction: Parameters<SettingsShortcutHost["bindEscape"]>[0] | undefined;
  const host: SettingsShortcutHost = {
    isVSCode: true,
    effectiveSettingsBinding: binding,
    bindSettingsAction(action) {
      settingsAction = action;
      return () => { settingsAction = undefined; };
    },
    bindEscape(action) {
      escapeAction = action;
      return () => { escapeAction = undefined; };
    },
    clearPrefix: () => {
      const pending = prefix();
      prefix.set(false);
      return pending;
    },
  };
  const open = useHook(() => {
    useSettingsKeyboardShortcuts();
    return useUIStore((state) => state.isSettingsDialogOpen);
  }, [provide(SettingsShortcutHostContext, () => host)]);
  const record = (handled: boolean | void) => { void Storage.setItem("handled", String(handled !== false)); };
  const actions = [
    { id: "settings", press: () => record(settingsAction ? settingsAction() : false) },
    { id: "customize", press: () => binding.set("mod+k s") },
    { id: "prefix", press: () => prefix.set(true) },
    { id: "ime-escape", press: () => record(escapeAction?.({ composing: true }) ?? false) },
    { id: "menu-escape", press: () => record(escapeAction?.({ dropdownOpen: true }) ?? false) },
    { id: "consumed-escape", press: () => record(escapeAction?.({ defaultPrevented: true }) ?? false) },
    { id: "escape", press: () => record(escapeAction?.({}) ?? false) },
  ];
  return (
    <View>
      <Text>{open() ? "Settings open" : "Settings closed"}</Text>
      {actions.map(({ id, press }) => <View testID={id} role="button" onPress={press}><Text>{id}</Text></View>)}
    </View>
  );
}

mount(SettingsShortcutsApp);
