import type { OpenCodePluginBannerProps } from "./open-code-plugin-banner";

type BannerInput = Pick<OpenCodePluginBannerProps, "guest" | "busy"> & {
  notice: OpenCodePluginBannerProps["notice"] | null;
};

export type OpenCodePluginBannerState = {
  id: string;
  width: number;
  direction?: "rtl";
  response?: "invalid-config" | "failed" | "pending";
  props: BannerInput;
};

export const pluginBannerLocale = "uk";
export const pluginConfigPath = "/home/me/.config/opencode/opencode.json";
export const pluginConfigError = "opencode.json contains invalid JSONC";

const guest: BannerInput["guest"] = {
  id: "teapot-tools",
  name: "Teapot Tools",
  icon: "cup",
  enabled: true,
  opencodePlugin: true,
  capabilities: { requested: ["opencodePlugin"], granted: ["opencodePlugin"] },
};

const external = { kind: "offer", delivery: "none" } as const;
const ownConfig = { kind: "offer", delivery: "restart" } as const;

export const openCodePluginBannerColumns: readonly (readonly OpenCodePluginBannerState[])[] = [
  [
    { id: "open-code-plugin-banner-base", width: 620, props: { guest, busy: false, notice: external } },
    {
      id: "open-code-plugin-banner-restart", width: 620, response: "invalid-config",
      props: { guest: { ...guest, id: "own-config" }, busy: false, notice: ownConfig },
    },
    { id: "open-code-plugin-banner-busy", width: 620, props: { guest, busy: true, notice: external } },
    {
      id: "open-code-plugin-banner-rtl", width: 620, direction: "rtl", response: "failed",
      props: { guest: { ...guest, id: "rtl" }, busy: false, notice: external },
    },
  ],
  [
    {
      id: "open-code-plugin-banner-narrow", width: 288, response: "pending",
      props: { guest: { ...guest, id: "pending" }, busy: false, notice: external },
    },
    {
      id: "open-code-plugin-banner-added", width: 460,
      props: {
        guest, busy: false,
        notice: { kind: "added", path: "/home/me/workspaces/customer-integration/.config/opencode/custom-settings/opencode.json" },
      },
    },
    {
      id: "open-code-plugin-banner-in-global-config", width: 460,
      props: { guest: { ...guest, enabled: false }, busy: false, notice: { kind: "inGlobalConfig", path: pluginConfigPath } },
    },
    { id: "open-code-plugin-banner-remote", width: 460, props: { guest, busy: false, notice: { kind: "remote" } } },
    { id: "open-code-plugin-banner-managed", width: 460, props: { guest, busy: false, notice: null } },
    {
      id: "open-code-plugin-banner-inactive", width: 460,
      props: { guest: { ...guest, enabled: false }, busy: false, notice: null },
    },
  ],
];

export const openCodePluginBannerStates = openCodePluginBannerColumns.flat();
