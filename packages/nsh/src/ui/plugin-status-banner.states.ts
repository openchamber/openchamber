import type { PluginRuntimeTarget } from "@/components/sections/plugins/pluginLoadState";
import type { PluginRuntimeInfo, PluginRuntimeState } from "@/lib/opencode/plugins";
import type { PluginPackageUpdate } from "@/stores/usePluginsStore";

export const BANNER_LOCALE = "de";
export const BANNER_NAME = "opencode-example";
export const UPDATE_ERROR = "npm registry returned HTTP 503";
const PACKAGE = { kind: "package", target: BANNER_NAME } satisfies PluginRuntimeTarget;
const LOCAL = { kind: "local", path: "/config/plugins/example" } satisfies PluginRuntimeTarget;
const ACTIVE = { kind: "active" } satisfies PluginRuntimeState;

type ReadyRuntime = { kind: "ready"; plugins: PluginRuntimeInfo[] };
type FixtureRuntime = { kind: "idle" } | { kind: "failed" } | ReadyRuntime;

export type PluginStatusBannerState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  target: PluginRuntimeTarget | null;
  runtime: FixtureRuntime;
  packageUpdate?: PluginPackageUpdate;
  updateResult?: "failed" | "pending";
};

function npm(options: Partial<Extract<PluginRuntimeInfo["source"], { kind: "package" }>> = {}, state: PluginRuntimeState = ACTIVE): PluginRuntimeInfo {
  return { source: { ...PACKAGE, version: "2.4.0", outdated: false, updating: false, ...options }, state };
}

function ready(...plugins: PluginRuntimeInfo[]): ReadyRuntime {
  return { kind: "ready", plugins };
}

function state(name: string, runtime: FixtureRuntime, overrides: Partial<PluginStatusBannerState> = {}): PluginStatusBannerState {
  return { id: `plugin-status-banner-${name}`, width: 570, direction: "ltr", target: PACKAGE, runtime, ...overrides };
}

export const RETRIED_RUNTIME = ready(npm());

export const pluginStatusBannerColumns = [
  [
    state("idle", { kind: "idle" }),
    state("unknown", { kind: "failed" }),
    state("no-target", ready(), { target: null }),
    state("loaded-version", ready(npm())),
    state("loaded-local", ready({ source: { kind: "local", path: `${LOCAL.path}/index.js` }, state: ACTIVE }), { target: LOCAL }),
    state("not-reported", ready()),
    state("narrow", ready(npm({}, { kind: "failed", error: "Module not found", ref: null })), { width: 270 }),
    state("rtl", ready(npm({}, {
      kind: "failed",
      error: "Cannot resolve /config/plugins/example/transform.js\n  Imported from /config/plugins/example/index.js",
      ref: "plugin-1924",
    })), { direction: "rtl" }),
  ],
  [
    state("available", ready(npm({ outdated: true }))),
    state("available-load-failed", ready(npm({ outdated: true }, { kind: "failed", error: "Plugin entry not found", ref: null })), {
      updateResult: "failed",
    }),
    state("runtime-updating", ready(npm({ updating: true }))),
    state("request-running", ready(npm()), { packageUpdate: { kind: "running" } }),
    state("update-failed", ready(npm()), { packageUpdate: { kind: "failed", error: UPDATE_ERROR } }),
    state("available-pending", ready(npm({ outdated: true })), { updateResult: "pending" }),
  ],
] as const;

export const pluginStatusBannerStates = pluginStatusBannerColumns.flat();
