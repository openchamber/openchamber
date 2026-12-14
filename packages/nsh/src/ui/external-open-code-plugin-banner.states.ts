import type { ExternalOpenCodePluginBannerProps, ExternalOpenCodePluginStatus } from "./external-open-code-plugin-banner";

export type ExternalOpenCodePluginBannerState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: ExternalOpenCodePluginBannerProps;
};

export const BANNER_UNIT = "external-open-code-plugin-banner";
export const BANNER_FIXTURE_WIDTH = 1196;
export const GLOBAL_CONFIG_PATH = "/home/ada/.config/opencode/opencode.json";
export const PLUGIN_PATH = "/opt/openchamber/plugin";

const local = (status: Partial<ExternalOpenCodePluginStatus> = {}): ExternalOpenCodePluginStatus => ({
  delivery: "none",
  pluginPath: PLUGIN_PATH,
  globalConfigPath: GLOBAL_CONFIG_PATH,
  inGlobalConfig: false,
  bridgeActive: true,
  ...status,
});

const state = (
  suffix: string,
  props: ExternalOpenCodePluginBannerProps,
  width = 576,
  direction: "ltr" | "rtl" = "ltr",
): ExternalOpenCodePluginBannerState => ({ id: `${BANNER_UNIT}-${suffix}`, width, direction, props });

export const externalOpenCodePluginBannerStates = [
  state("base", { status: local() }),
  state("registered", { status: local({ inGlobalConfig: true, loadedInDirectory: true }) }),
  state("registered-unknown", { status: local({ inGlobalConfig: true, loadedInDirectory: null }) }),
  state("not-loaded", { status: local({ inGlobalConfig: true, loadedInDirectory: false }) }),
  state("added", { status: local({ inGlobalConfig: true, loadedInDirectory: false }), justAddedPath: GLOBAL_CONFIG_PATH }),
  state("busy-add", { status: local(), busy: true }),
  state("busy-remove", { status: local({ inGlobalConfig: true }), busy: true }),
  state("remote", { status: local({ delivery: "remote" }) }),
  state("narrow", { status: local({ pluginPath: null, loadedInDirectory: false }) }, 360),
  state("rtl", {
    status: local({
      inGlobalConfig: true,
      globalConfigPath: "/home/ada/.config/opencode/profiles/local-development/team-workspace/opencode.json",
    }),
  }, 576, "rtl"),
  state("unavailable", { status: null }),
  state("managed", { status: local({ delivery: "file" }) }),
  state("restart", { status: local({ delivery: "restart" }) }),
  state("project-only", { status: local({ loadedInDirectory: true }) }),
] as const;
