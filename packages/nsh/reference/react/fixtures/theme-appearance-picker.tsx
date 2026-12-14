import { useLayoutEffect, useState } from "react";
import { Toaster } from "sonner";

import { ThemeAppearancePicker } from "@/components/sections/openchamber/ThemeAppearancePicker";
import { useThemeVariantTabStore } from "@/components/sections/openchamber/themeVariantTab";
import { RuntimeAPIProvider } from "@/contexts/RuntimeAPIProvider";
import { ThemeSystemContext } from "@/contexts/theme-system-context";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { I18nContext } from "@/lib/i18n/react-context";
import { createWebAPIs } from "../../../../web/src/api";

import { themeAppearancePickerStates, themeContext, type ThemeAppearancePickerState } from "../../../src/ui/theme-appearance-picker.states";
import { Tagger } from "./tag";

function Frame({ state }: { state: ThemeAppearancePickerState }) {
  const base = themeContext(state);
  const [available, setAvailable] = useState(state.available);
  const [mode, setMode] = useState(state.mode);
  const [light, setLight] = useState(base.lightThemeId);
  const [dark, setDark] = useState(base.darkThemeId);
  const i18n = useI18n();
  return (
    <div className="@container" dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
      <div data-testid={state.id} style={{ display: "flex", flexDirection: "column" }}>
        <ThemeSystemContext.Provider value={{
          ...base,
          themeMode: mode,
          availableThemes: available,
          lightThemeId: light,
          darkThemeId: dark,
          setThemeMode: setMode,
          setLightThemePreference: setLight,
          setDarkThemePreference: setDark,
          deleteImportedTheme: async (id) => {
            if (state.imported === "deleting") await new Promise<void>(() => undefined);
            if (state.imported === "error") throw new Error("Delete failed");
            setAvailable((current) => current.filter((theme) => theme.metadata.id !== id));
          },
        }}>
          <I18nContext.Provider value={{ ...i18n, direction: state.direction }}>
            <ThemeAppearancePicker />
          </I18nContext.Provider>
        </ThemeSystemContext.Provider>
      </div>
    </div>
  );
}

function tag(root: HTMLElement) {
  for (const { id } of themeAppearancePickerStates) {
    const frame = root.querySelector(`[data-testid="${id}"]`);
    const radios = frame?.querySelector('[role="radiogroup"]');
    radios?.setAttribute("data-testid", `${id}-modes`);
    for (const [index, mode] of ["system", "light", "dark"].entries()) {
      radios?.children[index]?.setAttribute("data-testid", `${id}-mode-${mode}`);
    }
    const search = frame?.querySelector('input:not([type="file"])');
    search?.parentElement?.setAttribute("data-testid", `${id}-search`);
    search?.setAttribute("data-testid", `${id}-search-input`);
    for (const variant of ["light", "dark"]) {
      frame?.querySelector(`[data-settings-item="appearance.${variant}-theme"]`)?.setAttribute("data-testid", `${id}-tab-${variant}`);
    }
    frame?.querySelector('input[type="file"]')?.previousElementSibling?.setAttribute("data-testid", `${id}-import`);
    const list = frame?.querySelector('[role="listbox"]');
    list?.parentElement?.setAttribute("data-testid", `${id}-list`);
    list?.parentElement?.querySelector('[role="status"]')?.setAttribute("data-testid", `${id}-list-empty`);
    list?.setAttribute("data-testid", `${id}-list-listbox`);
    for (const option of list?.querySelectorAll<HTMLElement>("[data-theme-id]") ?? []) {
      const themeId = option.dataset.themeId;
      option.setAttribute("data-testid", `${id}-list-option-${themeId}`);
      const [download, remove] = option.querySelectorAll("button");
      download?.setAttribute("data-testid", `${id}-list-export-${themeId}`);
      remove?.setAttribute("data-testid", `${id}-list-delete-${themeId}`);
    }
  }
}

export function ThemeAppearancePickerFixture() {
  const [apis] = useState(() => createWebAPIs());
  const translated = new URLSearchParams(location.search).get("locale") === "ar";
  const [ready, setReady] = useState(!translated);
  useLayoutEffect(() => {
    useThemeVariantTabStore.setState({ variant: null });
    if (translated) void useI18nStore.getState().setLocale("ar").then(() => setReady(true));
  }, [translated]);
  return (
    <I18nProvider>
      <RuntimeAPIProvider apis={apis}>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {ready && themeAppearancePickerStates.map((state) => <Frame key={state.id} state={state} />)}
        </div>
        <Tagger apply={tag} />
        <Toaster />
      </RuntimeAPIProvider>
    </I18nProvider>
  );
}
