import type { ThemeContextValue } from "@/contexts/theme-system-context";
import { getDefaultTheme, getThemeById, themes } from "@/lib/theme/themes";
import type { Theme, ThemeMode } from "@/types/theme";

const light = getDefaultTheme(false);
const dark = getDefaultTheme(true);
const alternative = getThemeById("flexoki-light") ?? light;
export const importedTheme: Theme = {
  ...alternative,
  metadata: {
    ...alternative.metadata,
    id: "fixture-import",
    name: "An imported theme with a long name that truncates in the picker Light",
  },
};

export type ThemeAppearancePickerState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  mode: ThemeMode;
  available: Theme[];
  imported?: "ready" | "deleting" | "error";
  importLoading?: boolean;
};

const standard = [light, dark, alternative];
const state = (name: string, overrides: Partial<Omit<ThemeAppearancePickerState, "id">> = {}): ThemeAppearancePickerState => ({
  id: `theme-appearance-picker-${name}`,
  width: 520,
  direction: "ltr",
  mode: "system",
  available: standard,
  ...overrides,
});

export const themeAppearancePickerStates: readonly ThemeAppearancePickerState[] = [
  state("system"),
  state("light", { mode: "light" }),
  state("dark", { mode: "dark" }),
  state("without-schematics", { available: [light] }),
  state("empty", { available: [] }),
  state("overflow", { available: themes }),
  state("imported", { available: [...standard, importedTheme], imported: "ready" }),
  state("deleting", { available: [...standard, importedTheme], imported: "deleting" }),
  state("delete-error", { available: [...standard, importedTheme], imported: "error" }),
  state("import-loading", { importLoading: true }),
  state("narrow", { width: 235, available: [...standard, importedTheme] }),
  state("rtl", { direction: "rtl", available: [...standard, importedTheme] }),
];

export function themeContext(state: ThemeAppearancePickerState): ThemeContextValue {
  const currentTheme = state.mode === "dark" ? dark : light;
  return {
    currentTheme,
    availableThemes: state.available,
    customThemeIds: state.available.includes(importedTheme) ? [importedTheme.metadata.id] : [],
    setTheme: () => undefined,
    customThemesLoading: state.importLoading === true,
    reloadCustomThemes: async () => undefined,
    importTheme: async () => importedTheme,
    deleteImportedTheme: async () => undefined,
    isSystemPreference: state.mode === "system",
    setSystemPreference: () => undefined,
    themeMode: state.mode,
    setThemeMode: () => undefined,
    lightThemeId: light.metadata.id,
    darkThemeId: dark.metadata.id,
    setLightThemePreference: () => undefined,
    setDarkThemePreference: () => undefined,
  };
}
