import type { OpenInApp } from "@/lib/openInApps";

export type RenderFileOpenInAppsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  selectedPath: string | null;
  appIds: readonly string[];
  stale: boolean;
};

export const renderFileOpenInAppsStates: readonly RenderFileOpenInAppsState[] = [
  { id: "render-file-open-in-apps-full", width: 320, direction: "ltr", selectedPath: "/work/openchamber/README.md", appIds: ["finder", "vscode", "cursor", "iterm2"], stale: true },
  { id: "render-file-open-in-apps-default-only", width: 320, direction: "ltr", selectedPath: "/work/openchamber/README.md", appIds: [], stale: false },
  { id: "render-file-open-in-apps-no-file", width: 320, direction: "ltr", selectedPath: null, appIds: ["vscode"], stale: false },
  { id: "render-file-open-in-apps-refresh-only", width: 320, direction: "ltr", selectedPath: "/work/openchamber/README.md", appIds: [], stale: true },
  { id: "render-file-open-in-apps-rtl", width: 320, direction: "rtl", selectedPath: "/work/openchamber/README.md", appIds: ["finder", "zed"], stale: true },
];

const FIXTURE_APPS: readonly OpenInApp[] = [
  { id: "finder", label: "Finder", appName: "Finder", icon: "finder" },
  { id: "iterm2", label: "iTerm2", appName: "iTerm", icon: "app-iterm2" },
  { id: "vscode", label: "VS Code", appName: "Visual Studio Code", icon: "app-vscode" },
  { id: "cursor", label: "Cursor", appName: "Cursor", icon: "app-cursor" },
  { id: "zed", label: "Zed", appName: "Zed", icon: "app-zed" },
];

export const appsOf = (state: RenderFileOpenInAppsState): OpenInApp[] =>
  state.appIds.flatMap((id) => FIXTURE_APPS.filter((app) => app.id === id));

export const menuItemIds = (state: RenderFileOpenInAppsState): string[] => [
  `${state.id}-default`,
  ...appsOf(state).map((app) => `${state.id}-app-${app.id}`),
  ...(state.stale ? [`${state.id}-refresh`] : []),
];
