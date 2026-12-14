import React from "react";

import { useUIStore } from "@/stores/useUIStore";

type EscapeFocus = {
  composing?: boolean;
  dropdownOpen?: boolean;
  suspended?: boolean;
  vimEditor?: boolean;
  inDialog?: boolean;
  defaultPrevented?: boolean;
};

export type SettingsShortcutHost = {
  isVSCode?: boolean;
  effectiveSettingsBinding: () => string;
  bindSettingsAction: (action: () => boolean | void) => () => void;
  bindEscape: (action: (focus: EscapeFocus) => boolean) => () => void;
  clearPrefix: () => boolean;
};

export const SettingsShortcutHostContext = React.createContext<SettingsShortcutHost | null>(null);

export function handleSettingsShortcut(options?: { isVSCode?: boolean; effectiveBinding: string }): boolean | void {
  if (options?.isVSCode && options.effectiveBinding === "mod+comma") return false;
  const state = useUIStore.getState();
  state.setSettingsDialogOpen(!state.isSettingsDialogOpen);
}

export function useSettingsKeyboardShortcuts(): void {
  const host = React.useContext(SettingsShortcutHostContext);
  React.useEffect(() => {
    if (!host) return;
    const removeSettings = host.bindSettingsAction(() => handleSettingsShortcut({
      isVSCode: host.isVSCode,
      effectiveBinding: host.effectiveSettingsBinding(),
    }));
    const removeEscape = host.bindEscape((focus) => {
      if (focus.composing || focus.dropdownOpen || focus.suspended || focus.vimEditor || focus.inDialog || focus.defaultPrevented) return false;
      if (!host.clearPrefix()) useUIStore.getState().setSettingsDialogOpen(false);
      return true;
    });
    return () => {
      removeEscape();
      removeSettings();
    };
  }, [host]);
}
