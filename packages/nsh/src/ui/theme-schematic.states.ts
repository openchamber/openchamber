import { requireTheme } from "@/lib/theme/definition";
import type { ThemeDefinition } from "@/lib/theme/definition";
import type { Theme } from "@/types/theme";

import type { ThemeSchematicLayout } from "./theme-schematic";

function fixtureTheme(variant: "light" | "dark"): Theme {
  const dark = variant === "dark";
  const background = dark ? "#181724" : "#fffaf1";
  const foreground = dark ? "#f5edf9" : "#30231d";
  const accent = dark ? "#c4a2ff" : "#a94020";
  const mutedForeground = dark ? "#af9db8" : "#6c5f57";
  const colors: ThemeDefinition["colors"] = {
    primary: { base: accent },
    surface: {
      background, foreground, mutedForeground,
      muted: dark ? "#212030" : "#f0e7d9",
      elevated: dark ? "#2d2b40" : "#f4ebe2",
    },
    interactive: { border: dark ? "#5e5570" : "#c1b6a8", selection: dark ? "#a48bff66" : "#b9613840" },
    status: { error: "#c75151", warning: "#b27720", success: "#458658", info: "#4675b5" },
    syntax: {
      base: {
        comment: mutedForeground, keyword: accent, string: dark ? "#83c694" : "#356b45",
        number: foreground, function: foreground, variable: foreground, type: accent, operator: foreground,
      },
      tokens: { className: "#836186" },
    },
  };
  if (dark) {
    colors.chat = { userMessageBackground: "#49354e", divider: "#5e5570" };
    colors.markdown = { bold: "#ffc6dd", inlineCode: "#9be0d2", inlineCodeBackground: "#352836" };
    colors.pr = { open: "#6dc387", merged: "#b696ff" };
  }
  const theme = requireTheme({
    metadata: { id: `schematic-${variant}`, name: `Schematic ${variant}`, variant },
    colors,
  });
  return dark ? theme : { ...theme, colors: { ...theme.colors, pr: undefined } };
}

const light = fixtureTheme("light");
const dark = fixtureTheme("dark");
const className = "w-full rounded-lg";

type ThemeSchematicState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    layout: ThemeSchematicLayout;
    theme: Theme;
    splitWith?: Theme;
    className: string;
  };
};

export const themeSchematicRows: ReadonlyArray<readonly ThemeSchematicState[]> = [
  [
    { id: "theme-schematic-base", width: 240, direction: "ltr", props: { layout: "desktop", theme: light, className } },
    { id: "theme-schematic-dark", width: 240, direction: "ltr", props: { layout: "desktop", theme: dark, className } },
    { id: "theme-schematic-split", width: 240, direction: "ltr", props: { layout: "desktop", theme: dark, splitWith: light, className } },
  ],
  [
    { id: "theme-schematic-layout-phone", width: 100, direction: "ltr", props: { layout: "phone", theme: light, className } },
    { id: "theme-schematic-phone-dark", width: 100, direction: "ltr", props: { layout: "phone", theme: dark, className } },
    { id: "theme-schematic-phone-split", width: 100, direction: "ltr", props: { layout: "phone", theme: dark, splitWith: light, className } },
  ],
  [
    { id: "theme-schematic-narrow", width: 96, direction: "ltr", props: { layout: "desktop", theme: dark, splitWith: light, className } },
    { id: "theme-schematic-rtl", width: 240, direction: "rtl", props: { layout: "desktop", theme: dark, splitWith: light, className } },
    { id: "theme-schematic-reversed-split", width: 240, direction: "ltr", props: { layout: "desktop", theme: light, splitWith: dark, className } },
  ],
];

export const themeSchematicStates = themeSchematicRows.flat();
