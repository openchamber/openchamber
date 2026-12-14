import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { useThemePackageInstaller } from "@/components/sections/openchamber/useThemePackageInstaller";
import { Button } from "@/components/ui/button";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { Toaster } from "@/components/ui/sonner";
import { ThemeSystemContext, type ThemeContextValue } from "@/contexts/theme-system-context";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { switchRuntimeEndpoint } from "@/lib/runtime-switch";
import { ThemeImportError } from "@/lib/theme/importErrors";
import { useThemeInstallRequestStore } from "@/lib/theme/themeInstallRequest";
import { getDefaultTheme } from "@/lib/theme/themes";

import { installerFixtureData, installerFixtureIDs as ids, installerInspectionError, installerPreview, installerStateFor } from "../../../src/ui/use-theme-package-installer.states";
import { Tagger } from "./tag";

const params = new URLSearchParams(location.search);

function Scenario({ state }: { state: ReturnType<typeof installerStateFor> }) {
  const installer = useThemePackageInstaller();
  const { t } = useI18n();
  const { install } = installer;
  const started = useRef(false);
  const start = () => void install(new Blob(["theme"]));

  useEffect(() => {
    if (state.start !== "install" || started.current) return;
    started.current = true;
    void install(new Blob(["theme"]));
  }, [install, state.start]);

  const tag = (root: HTMLElement) => {
    const set = (element: Element | null | undefined, id: string) => element?.setAttribute("data-testid", id);
    for (const popup of root.querySelectorAll('[data-slot="dialog-content"]')) {
      const header = popup.querySelector('[data-slot="dialog-header"]');
      const title = popup.querySelector('[data-slot="dialog-title"]');
      const message = popup.querySelector('[data-slot="dialog-description"]');
      const footer = popup.querySelector('[data-slot="dialog-footer"]');
      const [decline, action] = footer?.querySelectorAll("button") ?? [];
      const link = action?.textContent === t("settings.themePackage.link.action");
      const prefix = link ? "use-theme-package-installer-link" : "use-theme-package-installer-replace";
      set(popup, `${prefix}-popup`);
      set(header, `${prefix}-header`);
      set(title, `${prefix}-title`);
      set(message, `${prefix}-message`);
      set(footer, `${prefix}-footer`);
      set(decline, `${prefix}-decline`);
      set(action, `${prefix}-action`);
      if (link) set(popup.parentElement?.parentElement?.querySelector('[data-slot="dialog-overlay"]'), ids.backdrop);
    }
    const toast = root.querySelector("[data-sonner-toast]");
    set(toast, ids.toast);
    set(toast?.querySelector("[data-icon]"), `${ids.toast}-icon`);
    set(toast?.querySelector("[data-title]"), `${ids.toast}-title`);
    set(toast?.querySelector("[data-close-button]"), `${ids.toast}-close`);
  };

  return (
    <>
      <Tagger apply={tag} />
      <div data-testid={`${state.id}-frame`} style={{ display: "flex", flex: 1, padding: 16, alignItems: "flex-start" }}>
        <Button
          data-testid={ids.start}
          size="sm"
          variant="outline"
          disabled={installer.busy}
          onClick={start}
        >
          {t(installer.busy ? "settings.themeImport.busy" : "settings.themeImport.action")}
        </Button>
      </div>
      {installer.dialog}
      <Toaster />
    </>
  );
}

export function ThemePackageInstallerFixture() {
  const state = installerStateFor(params.get("state") || location.hash.slice(1) || params.get("unit") || "");
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [ready, setReady] = useState(false);
  const currentTheme = getDefaultTheme(params.get("scheme") === "dark");
  const theme: ThemeContextValue = {
    currentTheme,
    availableThemes: [currentTheme],
    customThemeIds: [],
    customThemesLoading: false,
    setTheme: () => {},
    reloadCustomThemes: async () => {},
    importTheme: async () => {
      if (state.mode === "changed" || state.mode === "unsupported") throw new ThemeImportError(state.mode);
      return { ...currentTheme, metadata: { ...currentTheme.metadata, name: installerFixtureData.name } };
    },
    deleteImportedTheme: async () => {},
    isSystemPreference: false,
    setSystemPreference: () => {},
    themeMode: currentTheme.metadata.variant,
    setThemeMode: () => {},
    lightThemeId: getDefaultTheme(false).metadata.id,
    darkThemeId: getDefaultTheme(true).metadata.id,
    setLightThemePreference: () => {},
    setDarkThemePreference: () => {},
  };

  useLayoutEffect(() => {
    const original = window.fetch;
    const store = useThemeInstallRequestStore;
    const urls = state.start === "link" ? [state.url, ...(state.nextURL ? [state.nextURL] : [])] : [];
    store.setState({ requests: urls.map((url) => ({ url, isCurrent: () => !state.staleLink })) });
    window.fetch = (input, init) => {
      const path = new URL(input instanceof Request ? input.url : input, location.href).pathname;
      if (path !== "/api/config/themes/package" && path !== "/api/config/themes/package/from-url") return original(input, init);
      const error = installerInspectionError(state.mode);
      if (error) return Promise.resolve(Response.json({ error }, { status: 400 }));
      if (state.mode === "busy") return new Promise(() => {});
      if (state.mode === "connection") switchRuntimeEndpoint({ apiBaseUrl: "https://next.example.test" });
      return Promise.resolve(Response.json(installerPreview(state.mode, getDefaultTheme(false))));
    };
    const locale = useI18nStore.getState();
    if (locale.locale === state.locale) setReady(true);
    else void locale.setLocale(state.locale).then(setReady);
    return () => {
      window.fetch = original;
      store.setState({ requests: [] });
    };
  }, [state]);

  return (
    <div
      ref={setFrame}
      dir={state.locale === "ar" ? "rtl" : "ltr"}
      style={{ display: "flex", flexDirection: "column", width: state.width, height: state.height }}
    >
      {ready && frame ? (
        <I18nProvider>
          <ThemeSystemContext.Provider value={theme}>
            <OverlayContainerContext.Provider value={frame}>
              <Scenario state={state} />
            </OverlayContainerContext.Provider>
          </ThemeSystemContext.Provider>
        </I18nProvider>
      ) : null}
    </div>
  );
}
