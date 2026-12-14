import type { PluginRuntimeInfo } from "@/lib/opencode/plugins";
import type { PluginEntry, PluginFile, RegistryResult } from "@/stores/usePluginsStore";

const CONFIG = "/config/opencode.jsonc";
export const pluginEntry = (id: string, overrides: Partial<PluginEntry> = {}): PluginEntry => ({
  id, spec: id, sourcePath: CONFIG, kind: "config", scope: "user", parsedKind: "npm",
  policyResource: `plugin:${id}`, switchState: "on", ...overrides,
});
const memory = (id: string, source: string, owner: string) => pluginEntry(id, {
  spec: source, parsedKind: "path", resolvedPath: "/config/plugins/memory", options: { owner }, policyResource: "plugin:/config/plugins/memory",
});
const file = (id: string, fileName: string, absolutePath: string, kind: PluginFile["kind"] = "package", resolvedPath?: string): PluginFile => ({
  id, fileName, absolutePath, kind, scope: "project", resolvedPath, policyResource: `plugin:${absolutePath}`, switchState: "on",
});
const active: PluginRuntimeInfo["state"] = { kind: "active" };
const packageInfo = (target: string, outdated = false, updating = false): PluginRuntimeInfo => ({
  source: { kind: "package", target, version: "1.0.0", outdated, updating }, state: active,
});

type GridState = {
  id: string;
  width: number;
  direction?: "rtl";
  entries?: PluginEntry[];
  files?: PluginFile[];
  registry?: Record<string, RegistryResult>;
  runtime?: PluginRuntimeInfo[];
  state?: "idle" | "failed";
  policy?: "allow" | "deny" | "error";
  refreshing?: boolean;
};

export const pluginsGridStates: readonly GridState[] = [
  { id: "empty", width: 520 },
  {
    id: "base", width: 840,
    entries: [
      memory("memory-config", "./plugins/memory", "user"),
      pluginEntry("disabled", { switchState: "off" }),
      pluginEntry("unavailable", { switchState: "unavailable" }),
      pluginEntry("unreadable", { switchState: "unreadable" }),
      pluginEntry("no-resource", { policyResource: undefined }),
      pluginEntry("control", { spec: "-@fixture/plugin", parsedKind: "control" }),
      pluginEntry("registry-update"), pluginEntry("runtime-update"), pluginEntry("updating"),
      pluginEntry("git", { spec: "https://example.invalid/organisation/дуже-довга-назва", parsedKind: "git", scope: "project" }),
    ],
    files: [file("memory-package", "memory", "/config/plugins/memory"), file("memory-file", "memory.ts", "/config/plugins/memory.ts", "file")],
    registry: { "registry-update": { kind: "npm-ok", spec: "registry-update", name: "registry-update", currentVersion: "1.0.0", latestVersion: "2.0.0", versions: ["2.0.0"], hasUpdate: true } },
    runtime: [
      { source: { kind: "local", path: "/config/plugins/memory/index.js" }, state: active },
      packageInfo("runtime-update", true), packageInfo("updating", true, true),
      { source: { kind: "package", target: "disabled", version: null, outdated: false, updating: false }, state: { kind: "failed", error: "Unloaded", ref: null } },
    ],
  },
  {
    id: "separate-declarations", width: 600,
    entries: [memory("user", "./plugins/memory", "user"), { ...memory("project", "/config/plugins/memory", "project"), scope: "project" }],
    files: [
      file("alias", "alias-package", "/config/plugin/alias", "package", "/config/plugins/memory"),
      file("different", "memory", "/elsewhere/plugins/memory"),
      file("nested", "nested", "/config/plugins/memory/nested"),
    ],
  },
  {
    id: "separate-registry", width: 600,
    entries: [
      pluginEntry("user", { spec: "../plugins/shared", parsedKind: "path", resolvedPath: "/config/plugins/shared" }),
      pluginEntry("project", { spec: "../plugins/shared", parsedKind: "path", resolvedPath: "/project/.opencode/plugins/shared", scope: "project" }),
    ],
    registry: {
      "/config/plugins/shared": { kind: "path-ok", spec: "/config/plugins/shared", absolutePath: "/config/plugins/shared" },
      "/project/.opencode/plugins/shared": { kind: "path-missing", spec: "/project/.opencode/plugins/shared", absolutePath: "/project/.opencode/plugins/shared" },
    },
  },
  { id: "linked", width: 560, files: [
    file("real", "real-package", "/project/plugins/real-package", "package", "/project/plugins/real-package"),
    file("alias", "alias-package", "/project/plugin/alias-package", "package", "/project/plugins/real-package"),
  ] },
  { id: "declared-file", width: 550, entries: [pluginEntry("file-config", { spec: "./plugins/memory.ts", parsedKind: "path", resolvedPath: "/config/plugins/memory.ts" })], files: [file("memory-file", "memory.ts", "/config/plugins/memory.ts", "file")] },
  { id: "parallel", width: 580, entries: [pluginEntry("first"), pluginEntry("second")] },
  { id: "allow", width: 580, policy: "allow", entries: [pluginEntry("stored-off", { switchState: "off" }), pluginEntry("server-said", { switchState: "overridden" })] },
  { id: "deny", width: 580, policy: "deny", entries: ["file-layer", "env-layer", "users-rule", "users-wildcard"].map((id) => pluginEntry(id)) },
  { id: "error", width: 540, state: "failed", policy: "error", entries: [memory("memory-config", "./plugins/memory", "user")] },
  { id: "loading", width: 520, state: "idle", refreshing: true, entries: [pluginEntry("checking")] },
  { id: "narrow", width: 300, entries: [pluginEntry("on"), pluginEntry("off", { switchState: "off" })] },
  { id: "rtl", width: 490, direction: "rtl", entries: [pluginEntry("workspace", { scope: "project" })] },
];

export const pluginsID = (id: string) => `plugins-grid-${id}`;
export const pluginRegistryKey = (entry: PluginEntry) => entry.parsedKind === "path" && entry.resolvedPath ? entry.resolvedPath : entry.spec;
