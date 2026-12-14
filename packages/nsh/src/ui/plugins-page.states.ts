import type { PluginDraft, PluginEntry, PluginFile } from "@/stores/usePluginsStore";

export const pluginPageStates = ["grid", "entry", "project-entry", "file", "file-loading", "file-error", "stale", "blocked", "rtl"] as const;
export type PluginPageState = typeof pluginPageStates[number];
export const fixturePluginDirectory = "/fixture/plugins";
export const fixturePluginEntry: PluginEntry = { id: "fixture-package", spec: "fixture-plugin@1.0.0", scope: "user", kind: "config", parsedKind: "npm", options: { status: "ready" } };
export const fixtureProjectEntry: PluginEntry = { ...fixturePluginEntry, id: "project-package", scope: "project", spec: "project-plugin@2.0.0" };
export const fixturePluginFile: PluginFile = { id: "fixture-file", fileName: "ui-extension.ts", scope: "project", kind: "file", absolutePath: `${fixturePluginDirectory}/ui-extension.ts` };
export const fixtureUserFile: PluginFile = { ...fixturePluginFile, id: "fixture-user-file", scope: "user", fileName: "переклад-для-дуже-вузького-екрана.ts" };
export const fixtureContent = "export const fixture = true;";
export const pluginFileState = (state: PluginPageState) => state === "rtl" ? fixtureUserFile : fixturePluginFile;
export const pluginEntryState = (state: PluginPageState) => state === "project-entry" ? fixtureProjectEntry : fixturePluginEntry;
export const pluginFileDraft = (file: PluginFile): PluginDraft => ({ mode: "file", scope: file.scope, content: fixtureContent, spec: "", optionsJson: "", fileName: file.fileName });
export const pluginEntryDraft = (entry: PluginEntry): PluginDraft => ({ mode: "entry", scope: entry.scope, spec: entry.spec, optionsJson: JSON.stringify(entry.options, null, 2), fileName: "", content: "" });
