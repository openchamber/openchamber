import { useLayoutEffect, useState } from "react";

import { ChatColumnSessionContext } from "@/components/chat/chatColumnSession";
import { MobileAgentButton } from "@/components/chat/MobileAgentButton";
import { ThemeSystemContext } from "@/contexts/theme-system-context";
import type { ThemeContextValue } from "@/contexts/theme-system-context";
import { formatMessage, I18nProvider, useI18n } from "@/lib/i18n";
import { dict as arabic } from "@/lib/i18n/messages/ar";
import { I18nContext } from "@/lib/i18n/react-context";
import { getDefaultTheme } from "@/lib/theme/themes";
import { createEmptyDirectoryScopedConfig } from "@/stores/config/directorySnapshots";
import { useConfigStore } from "@/stores/useConfigStore";
import { useSelectionStore } from "@/sync/selection-store";

import {
  mobileAgentButtonAuto,
  mobileAgentButtonEmpty,
  mobileAgentButtonRoster,
  mobileAgentButtonStates,
  type MobileAgentButtonState,
} from "../../../src/ui/mobile-agent-button.states";
import { usePhoneStyles } from "./phone";
import { Tag, Tagger } from "./tag";

const dark = new URLSearchParams(location.search).get("scheme") === "dark";
const lightTheme = getDefaultTheme(false);
const darkTheme = getDefaultTheme(true);
const currentTheme = dark ? darkTheme : lightTheme;
const theme: ThemeContextValue = {
  currentTheme,
  availableThemes: [lightTheme, darkTheme],
  customThemeIds: [],
  setTheme: () => {},
  customThemesLoading: false,
  reloadCustomThemes: async () => {},
  importTheme: async () => currentTheme,
  deleteImportedTheme: async () => {},
  isSystemPreference: false,
  setSystemPreference: () => {},
  themeMode: dark ? "dark" : "light",
  setThemeMode: () => {},
  lightThemeId: lightTheme.metadata.id,
  darkThemeId: darkTheme.metadata.id,
  setLightThemePreference: () => {},
  setDarkThemePreference: () => {},
};

function tagWarning(root: HTMLElement) {
  for (const { id } of mobileAgentButtonStates) {
    root.querySelector(`[data-testid="${id}-frame"] button svg`)?.setAttribute("data-testid", `${id}-warning`);
  }
}

function AgentButtons({
  states,
  mode,
}: {
  states: readonly MobileAgentButtonState[];
  mode: "manual" | "empty" | "auto";
}) {
  usePhoneStyles();
  const i18n = useI18n();
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const config = useConfigStore.getState();
    const selection = useSelectionStore.getState();
    const agents = mode === "empty" ? [] : mobileAgentButtonRoster;
    const catalog = { ...createEmptyDirectoryScopedConfig([], agents), providersLoaded: true, agentsLoaded: true };
    useConfigStore.setState({
      agents,
      agentsLoaded: true,
      activeDirectoryKey: "/ready",
      directoryScoped: { "/ready": catalog, "/": catalog },
      currentAgentName: undefined,
      currentProviderId: mode === "auto" ? "openchamber" : "",
      currentModelId: mode === "auto" ? "auto" : "",
    });
    const selections = new Map<string, string>();
    for (const { id, sessionAgentName } of states) {
      if (sessionAgentName) selections.set(id, sessionAgentName);
    }
    useSelectionStore.setState({ sessionAgentSelections: selections });
    setReady(true);
    return () => { useConfigStore.setState(config); useSelectionStore.setState(selection); };
  }, [mode, states]);

  if (!ready) return null;
  return (
    <div className="flex flex-col items-start gap-3 p-4">
      {states.map(({ id, width, direction, catalog, noSession }) => (
        <I18nContext.Provider
          key={id}
          value={mode === "manual" ? {
            ...i18n,
            locale: "ar",
            direction,
            t: (key, params) => formatMessage(arabic, key, params),
          } : i18n}
        >
          <ChatColumnSessionContext.Provider value={{ sessionId: noSession ? null : id, directory: catalog === "pending" ? "/pending" : "/ready" }}>
            <div className="flex items-center" dir={direction} data-testid={`${id}-frame`} style={{ width }}>
              <Tag id={id}>
                <MobileAgentButton
                  className="px-0"
                  onCycleAgent={() => useSelectionStore.getState().saveSessionAgentSelection(id, "build")}
                  onOpenAgentPanel={() => {}}
                />
              </Tag>
            </div>
          </ChatColumnSessionContext.Provider>
        </I18nContext.Provider>
      ))}
      <Tagger apply={tagWarning} />
    </div>
  );
}

const emptyStates = [mobileAgentButtonEmpty];
const autoStates = [mobileAgentButtonAuto];

function ReferenceFixture({ states, mode }: Parameters<typeof AgentButtons>[0]) {
  return (
    <ThemeSystemContext.Provider value={theme}>
      <I18nProvider>
        <AgentButtons states={states} mode={mode} />
      </I18nProvider>
    </ThemeSystemContext.Provider>
  );
}

export function MobileAgentButtonFixture() {
  return <ReferenceFixture states={mobileAgentButtonStates} mode="manual" />;
}

export function MobileAgentButtonEmptyFixture() {
  return <ReferenceFixture states={emptyStates} mode="empty" />;
}

export function MobileAgentButtonAutoFixture() {
  return <ReferenceFixture states={autoStates} mode="auto" />;
}
