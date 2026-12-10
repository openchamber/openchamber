import { OpenChamberLogo } from "@/components/ui/OpenChamberLogo";
import { ThemeSystemContext, type ThemeContextValue } from "@/contexts/theme-system-context";
import { I18nProvider } from "@/lib/i18n";
import { getDefaultTheme } from "@/lib/theme/themes";

import { logoStates } from "../../../src/ui/openchamber-logo/openchamber-logo.art";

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

export function LogoProviders({ children }: { children: React.ReactNode }) {
  return (
    <I18nProvider>
      <ThemeSystemContext.Provider value={theme}>
        {children}
      </ThemeSystemContext.Provider>
    </I18nProvider>
  );
}

export function OpenChamberLogoFixture() {
  return (
    <LogoProviders>
        <div style={{ display: "flex", flexDirection: "row", alignItems: "flex-start", gap: 16, padding: 16 }}>
          {logoStates.map((state) => (
            <div key={state.id} data-testid={state.id} style={{ display: "flex" }}>
              <OpenChamberLogo width={state.size} height={state.size} variant={state.variant} />
            </div>
          ))}
        </div>
    </LogoProviders>
  );
}
