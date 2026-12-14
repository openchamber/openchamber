import React from "react";

import { ThemeSystemContext } from "@/contexts/theme-system-context";
import { getDefaultTheme } from "@/lib/theme/themes";
import type { Theme } from "@/types/theme";

export const themeOrDefault = (themes: readonly Theme[], id: string, dark: boolean): Theme =>
  themes.find((theme) => theme.metadata.id === id) ?? getDefaultTheme(dark);

export function useFileThemes() {
  const context = React.useContext(ThemeSystemContext);
  if (!context) {
    throw new Error("useThemeSystem must be used within a ThemeSystemProvider");
  }
  const { currentTheme, availableThemes, lightThemeId, darkThemeId } = context;
  const lightTheme = React.useMemo(
    () => themeOrDefault(availableThemes, lightThemeId, false),
    [availableThemes, lightThemeId],
  );
  const darkTheme = React.useMemo(
    () => themeOrDefault(availableThemes, darkThemeId, true),
    [availableThemes, darkThemeId],
  );

  return { currentTheme, lightTheme, darkTheme };
}
