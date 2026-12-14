import type { ThemeExtension } from "@/lib/theme/vscode/catalog";

export type ThemeCatalogDialogFixtureState = {
  id: string;
  frame: { width: number; height: number };
  direction: "ltr" | "rtl";
  search: "ready" | "empty" | "error" | "pending";
  package: "ready" | "pending" | "error" | "unreadable";
  importOutcome: "ok" | "fail";
  mobile?: boolean;
  fileBusy?: boolean;
};

export type ThemePackageItem = { path: string; name: string; text: string; error: boolean };

const FRAME = { width: 800, height: 760 };

export const themeCatalogResults: ThemeExtension[] = [
  { namespace: "catppuccin", name: "catppuccin-vsc", version: "3.17.0", label: "Catppuccin for VSCode", icon: null },
  { namespace: "dracula-theme", name: "theme-dracula", version: "2.25.1", label: "Dracula Theme Official", icon: null },
  { namespace: "an-extension-publisher", name: "a-theme-pack", version: "1.0.0", label: "A theme pack whose label runs long enough to truncate in the result row", icon: null },
];

const theme = (type: "dark" | "light", background: string, foreground: string) =>
  JSON.stringify({ type, colors: { "editor.background": background, "editor.foreground": foreground }, tokenColors: [] });

export const themePackageItems: ThemePackageItem[] = [
  { path: "themes/mocha.json", name: "Catppuccin Mocha", text: theme("dark", "#1e1e2e", "#cdd6f4"), error: false },
  { path: "themes/latte.json", name: "Catppuccin Latte", text: theme("light", "#eff1f5", "#4c4f69"), error: false },
  { path: "themes/frappe.json", name: "Catppuccin Frappé", text: theme("dark", "#303446", "#c6d0f5"), error: false },
  { path: "themes/broken.json", name: "Catppuccin Broken", text: "", error: true },
];

export const unreadablePackageItems: ThemePackageItem[] = [
  { path: "themes/broken.json", name: "Catppuccin Broken", text: "", error: true },
];

export const themeCatalogDialogStates: readonly ThemeCatalogDialogFixtureState[] = [
  { id: "theme-catalog-dialog", frame: FRAME, direction: "ltr", search: "ready", package: "ready", importOutcome: "ok" },
  { id: "theme-catalog-dialog-loading", frame: FRAME, direction: "ltr", search: "pending", package: "ready", importOutcome: "ok" },
  { id: "theme-catalog-dialog-empty", frame: FRAME, direction: "ltr", search: "empty", package: "ready", importOutcome: "ok" },
  { id: "theme-catalog-dialog-error", frame: FRAME, direction: "ltr", search: "error", package: "ready", importOutcome: "ok" },
  { id: "theme-catalog-dialog-package-pending", frame: FRAME, direction: "ltr", search: "ready", package: "pending", importOutcome: "ok" },
  { id: "theme-catalog-dialog-package-error", frame: FRAME, direction: "ltr", search: "ready", package: "error", importOutcome: "ok" },
  { id: "theme-catalog-dialog-unreadable", frame: FRAME, direction: "ltr", search: "ready", package: "unreadable", importOutcome: "ok" },
  { id: "theme-catalog-dialog-import-fail", frame: FRAME, direction: "ltr", search: "ready", package: "ready", importOutcome: "fail" },
  { id: "theme-catalog-dialog-file-busy", frame: FRAME, direction: "ltr", search: "ready", package: "ready", importOutcome: "ok", fileBusy: true },
  { id: "theme-catalog-dialog-mobile", frame: { width: 390, height: 760 }, direction: "ltr", search: "ready", package: "ready", importOutcome: "ok", mobile: true },
  { id: "theme-catalog-dialog-narrow", frame: { width: 420, height: 760 }, direction: "ltr", search: "ready", package: "ready", importOutcome: "ok" },
  { id: "theme-catalog-dialog-rtl", frame: FRAME, direction: "rtl", search: "ready", package: "ready", importOutcome: "ok" },
];

export function themeCatalogDialogState(unit: string | undefined) {
  return themeCatalogDialogStates.find(({ id }) => id === unit) ?? themeCatalogDialogStates[0];
}

export function themePackageItemsOf(state: ThemeCatalogDialogFixtureState) {
  return state.package === "unreadable" ? unreadablePackageItems : themePackageItems;
}
