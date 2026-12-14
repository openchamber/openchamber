import { useLayoutEffect } from "react";
import type { RefObject } from "react";

import type { getResolvedShikiTheme } from "@/lib/shiki/appThemeRegistry";

type ResolvedShikiTheme = ReturnType<typeof getResolvedShikiTheme>;
type DiffPalette = {
  foreground: string;
  background: string;
  addition?: string;
  deletion?: string;
  modified?: string;
};
type ThemeTarget = {
  setDiffPalette: (value: { light: DiffPalette; dark: DiffPalette; current: "light" | "dark" }) => void;
};

const palette = (theme: ResolvedShikiTheme): DiffPalette => ({
  foreground: theme.fg,
  background: theme.bg,
  addition: theme.colors?.["terminal.ansiGreen"],
  deletion: theme.colors?.["terminal.ansiRed"],
  modified: theme.colors?.["terminal.ansiBlue"],
});

export function useDiffThemeVars(
  diffRootRef: RefObject<ThemeTarget | null>,
  isDark: boolean,
  lightResolvedTheme: ResolvedShikiTheme,
  darkResolvedTheme: ResolvedShikiTheme,
  diffThemeKey: string,
): void {
  useLayoutEffect(() => {
    diffRootRef.current?.setDiffPalette({
      light: palette(lightResolvedTheme),
      dark: palette(darkResolvedTheme),
      current: isDark ? "dark" : "light",
    });
  }, [darkResolvedTheme, diffRootRef, diffThemeKey, isDark, lightResolvedTheme]);
}
