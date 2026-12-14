import type { PluginContextPanelMode } from "@/lib/surfaces/modes";

export type WorkspaceTabPreset = {
  id: string;
  locale: "en" | "ar";
  order: string[];
  hidden: string[];
  extensions: { mode: PluginContextPanelMode; name?: string }[];
};

const builtIns = ["status", "changes", "files", "terminal", "preview", "notes"];

const base: WorkspaceTabPreset = {
  id: "mobile-workspace-tabs-settings-base",
  locale: "en",
  order: ["status", "plugin:field-notes", ...builtIns.slice(1), "plugin:untitled", "plugin:missing"],
  hidden: [...builtIns, "plugin:untitled"],
  extensions: [
    { mode: "plugin:field-notes", name: "Field Notes and Observations from the Workspace" },
    { mode: "plugin:untitled" },
  ],
};

export const initialWorkspaceTabPreset = base;

export const workspaceTabPresets: readonly WorkspaceTabPreset[] = [
  {
    id: "mobile-workspace-tabs-settings-defaults",
    locale: "en",
    order: [],
    hidden: [],
    extensions: [],
  },
  {
    id: "mobile-workspace-tabs-settings-recovered",
    locale: "en",
    order: ["notes", "unknown", "notes", "mcp", "files"],
    hidden: builtIns,
    extensions: [],
  },
  { ...base, id: "mobile-workspace-tabs-settings-translated", locale: "ar" },
];

export function workspaceTabFrames(preset: WorkspaceTabPreset) {
  return [
    { id: preset.id, width: 320, direction: preset.locale === "ar" ? "rtl" : "ltr" },
    { id: "mobile-workspace-tabs-settings-narrow", width: 160, direction: "ltr" },
    { id: "mobile-workspace-tabs-settings-rtl", width: 320, direction: "rtl" },
  ] as const;
}
